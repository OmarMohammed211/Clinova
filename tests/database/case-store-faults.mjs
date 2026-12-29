// Failure injection for case_store (design 13.7, 13.9), through the real client in src/db/postgres.js.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPostgresDatabase } from '../../src/db/postgres.js';
import { readDatabaseConfig } from '../../src/db/config.js';
import { applyBase, applyCaseStore, applyRoles } from '../../db/case-store/apply.mjs';
import { A, DB, admin, asActor, commitLosesReply, connect, counts, denied, full, gone, one, openLogins, password, port, sleep, startServer, stopServer } from './case-store-harness.mjs';
import { caseCommand, claim, createCase } from './case-store-flow.mjs';

const open = [];
let id, update = 100;
const database = (options = {}, overrides = {}) => {
  const config = readDatabaseConfig({ CLINOVA_DB_HOST: '127.0.0.1', CLINOVA_DB_PORT: String(port), CLINOVA_DB_NAME: DB, CLINOVA_DB_USER: 'clinova_runtime', CLINOVA_DB_PASSWORD: password, CLINOVA_DB_SSL_MODE: 'disable' });
  const db = createPostgresDatabase({ ...config, password, ...overrides }, options);
  open.push(db); return db;
};
const stage = (q, extra = {}) => caseCommand(q, { actor: A, update: ++update, command: 'stage', id, revision: 0, kind: 'observation', message: '1', text: 'synthetic', ...extra });
const pidOf = q => q('select pg_backend_pid() as pid').then(r => r.rows[0].pid);
// Runs a doomed operation and proves that it left nothing behind.
async function leavesNothing(attempt, check) {
  const start = [await counts(), await full(id)];
  await assert.rejects(attempt(), check);
  assert.deepEqual([await counts(), await full(id)], start);
}

before(startServer);
after(async () => { await Promise.allSettled(open.map(db => db.close())); await stopServer(); });

test('S2-T-P11: the existing readiness check fails on each unsafe role change and recovers', async () => {
  await applyBase(admin);
  await admin.query(`alter role clinova_runtime password '${password}'`);
  await admin.query('create role g3_other nologin');
  const ready = () => database().checkReadiness();
  assert.equal(await ready(), true);
  for (const [bad, good] of [
    ['alter role clinova_runtime superuser', 'alter role clinova_runtime nosuperuser'], ['alter role clinova_runtime bypassrls', 'alter role clinova_runtime nobypassrls'],
    ['grant g3_other to clinova_runtime', 'revoke g3_other from clinova_runtime'], ['grant create on schema public to clinova_runtime', 'revoke create on schema public from clinova_runtime'],
    ['create schema g3_owned authorization clinova_runtime', 'drop schema g3_owned'], ["alter role clinova_runtime set clinova.actor = '1'", 'alter role clinova_runtime reset clinova.actor'],
  ]) {
    await admin.query(bad);
    assert.equal(await ready(), false, bad);
    await admin.query(good);
    assert.equal(await ready(), true, good);
  }
  await admin.query('drop role g3_other');
  await applyRoles(admin); await applyCaseStore(admin);
  assert.equal(await ready(), false, 'the Stage 1 check refuses the case tables until G6 replaces it');
  await admin.query('alter role clinova_runtime password null');
  await openLogins();
  id = (await asActor(A, q => createCase(q, { actor: A, update: ++update }))).case_id;
});

test('S2-T-F01: a connection killed before COMMIT leaves nothing', async () => {
  await leavesNothing(() => database().withActor(A, async ({ query }) => {
    await stage(query);
    await admin.query('select pg_terminate_backend($1)', [await pidOf(query)]);
    await sleep(50);
    await query('select 1');
  }));
});

test('S2-T-F02: when the reply to COMMIT is lost, the same request recovers the recorded answer', async () => {
  const proxy = await commitLosesReply(), event = { actor: A, update: ++update };
  try {
    const db = database({}, { port: proxy.port });
    const start = await counts();
    let sent;
    await assert.rejects(db.withActor(A, async ({ query }) => { sent = await createCase(query, event); }));
    assert.ok(proxy.fired());
    assert.equal((await counts()).cases, start.cases + 1, 'the case was saved although the caller saw a failure');
    assert.deepEqual(await database().withActor(A, ({ query }) => createCase(query, event)), sent);
    assert.equal((await counts()).cases, start.cases + 1);
  } finally { await proxy.close(); }
});

test('S2-T-F03: lock and statement limits stop the work and leave nothing', async () => {
  const holder = await connect('postgres');
  await holder.query('begin');
  await holder.query('select 1 from case_store.cases where case_id = $1 for update', [id]);
  try { await leavesNothing(() => database({}, { lockTimeoutMs: 200 }).withActor(A, ({ query }) => stage(query)), { code: '55P03' }); }
  finally { await holder.query('rollback'); }
  await leavesNothing(() => database({}, { statementTimeoutMs: 300 }).withActor(A, async ({ query }) => { await stage(query); await query('select pg_sleep(5)'); }));
});

test('S2-T-F03: a connection that hit a time limit is thrown away', { todo: 'G5: src/db/postgres.js returns it to the pool after 55P03 and 57014; design 7.7 requires it destroyed' }, async () => {
  const db = database({}, { poolMax: 1, lockTimeoutMs: 200 }), holder = await connect('postgres');
  let first;
  await holder.query('begin');
  await holder.query('select 1 from case_store.cases where case_id = $1 for update', [id]);
  try { await denied(db.withActor(A, async ({ query }) => { first = await pidOf(query); await stage(query); }), '55P03'); }
  finally { await holder.query('rollback'); }
  assert.notEqual(await db.withActor(A, ({ query }) => pidOf(query)), first);
});

test('S2-T-F04: a permission removed mid-request is an error, never a success', async () => {
  try {
    await leavesNothing(() => database().withActor(A, async ({ query }) => {
      await pidOf(query);
      await admin.query('revoke insert on case_store.case_audit from clinova_runtime');
      return stage(query);
    }), { code: '42501' });
  } finally { await admin.query('set role clinova_case_owner; grant insert on case_store.case_audit to clinova_runtime; reset role'); }
});

test('S2-T-F06: any other broken rule undoes everything, receipt included', async () => {
  await asActor(A, q => stage(q, { text: 'x'.repeat(4001), message: '77' }));
  await leavesNothing(() => database().withActor(A, ({ query }) => caseCommand(query, { actor: A, update: ++update, command: 'confirm', id, revision: 0, kind: 'observation' })), { code: '23514' });
  await asActor(A, q => caseCommand(q, { actor: A, update: ++update, command: 'cancel', id, revision: 0 }));
});

test('S2-T-F08: closing the database stops a running request and undoes it', async () => {
  const db = database();
  let pid;
  await leavesNothing(async () => {
    const work = db.withActor(A, async ({ query }) => { await stage(query, { revision: 1 }); pid = await pidOf(query); await query('select pg_sleep(4)'); });
    work.catch(() => {});
    while (!pid) await sleep(10);
    await sleep(50);
    await db.close();
    return work;
  }, { code: 'database_closed' });
  // The server notices the closed socket only when the sleep ends or is cancelled.
  await admin.query('select pg_cancel_backend($1)', [pid]);
  assert.ok(await gone(pid));
});

test('S2-T-D02: the operation deadline frees the caller, drops the connection and undoes the work', async () => {
  let pid;
  const db = database({ operationTimeoutMs: 800 }), started = Date.now();
  await leavesNothing(async () => db.withActor(A, async ({ query }) => { await stage(query, { revision: 1 }); pid = await pidOf(query); await sleep(3000); }), { code: 'database_timeout' });
  assert.ok(Date.now() - started < 2500);
  assert.ok(await gone(pid), 'the server released the connection and its locks');
});

test('S2-T-D03: no statement follows a COMMIT attempt', { todo: 'G5: src/db/postgres.js sends ROLLBACK after a COMMIT that failed' }, async () => {
  const log = [];
  const poolFactory = options => {
    const pool = new pg.Pool(options), connect_ = pool.connect.bind(pool);
    pool.connect = async () => { const c = await connect_(), q = c.query.bind(c); c.query = (o, ...rest) => { log.push(o.text ?? o); return q(o, ...rest); }; return c; };
    return pool;
  };
  // A receipt without its case is refused only at COMMIT.
  await denied(database({ poolFactory }).withActor(A, ({ query }) => claim(query, A, ++update, randomUUID())), '23503');
  assert.ok(log.includes('COMMIT'));
  assert.deepEqual(log.slice(log.indexOf('COMMIT') + 1), []);
});

test('S2-T-D04: the database limits are nested', { todo: 'G5: idle-in-transaction still defaults to 10 000 ms; design 4.8 says 5 000 ms' }, async () => {
  const limits = await database().withActor(A, async ({ query }) => (await query("select name, setting::int as ms from pg_settings where name in ('statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout')")).rows);
  const ms = Object.fromEntries(limits.map(r => [r.name, r.ms]));
  assert.ok(ms.lock_timeout <= 2000 && ms.statement_timeout <= 5000);
  assert.ok(ms.idle_in_transaction_session_timeout <= 5000, `idle limit is ${ms.idle_in_transaction_session_timeout} ms`);
});
