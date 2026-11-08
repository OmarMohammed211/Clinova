import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPostgresDatabase } from '../../src/db/postgres.js';
import { readDatabaseConfig } from '../../src/db/config.js';
import { syntheticEnv } from '../fixtures/actor-assertions.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const serverError = code => Object.assign(new Error('synthetic driver marker never logged'), { code });
const goodRole = () => ({
  session_role: 'clinova_runtime', current_role: 'clinova_runtime', rolcanlogin: true,
  rolinherit: false, rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false,
  membership_empty: true, can_connect: true, can_use_schema: true, no_database_ddl: true, no_schema_ddl: true,
  owns_no_database: true, owns_no_schema: true, owns_no_relation: true, owns_no_function: true,
  no_relation_privileges: true, no_sequence_privileges: true, no_session_actor: true,
});
const select = rows => ({ command: 'SELECT', rows });
function defaultResult(text) {
  if (text.includes('WITH RECURSIVE memberships')) return select([goodRole()]);
  if (text.includes('AS namespace_present')) return select([{ namespace_present: true, can_connect: true, can_use_schema: true }]);
  if (text.startsWith('SELECT')) return select([{ value: 1 }]);
  return { command: text.split(' ')[0], rows: [] };
}
function setup(t, { query, connect, end, config: overrides = {}, options = {}, release } = {}) {
  const client = new EventEmitter(), pool = new EventEmitter();
  const queries = [], releases = [], events = [];
  let connections = 0, ends = 0, factories = 0, poolOptions;
  client.query = async config => { queries.push(config); return query ? query(config, defaultResult) : defaultResult(config.text); };
  client.release = cause => { releases.push(cause); release?.(); };
  pool.connect = () => { connections++; return connect ? connect(client) : Promise.resolve(client); };
  pool.end = () => { ends++; return end ? end() : Promise.resolve(); };
  const db = createPostgresDatabase(readDatabaseConfig(syntheticEnv(overrides)), {
    poolFactory: config => { factories++; poolOptions = config; return pool; }, onEvent: (...args) => events.push(args), ...options,
  });
  t.after(async () => { try { await db.close(); } catch { /* Expected close failure cases. */ } });
  return { db, client, pool, queries, releases, events, poolOptions, counts: () => ({ connections, ends, factories }) };
}

test('PG-01 one private bounded pool, explicit identity/TLS/options and fixed idle events', async t => {
  const f = setup(t);
  assert.deepEqual(Object.keys(f.db).sort(), ['checkReadiness', 'close', 'withActor']);
  const opts = f.poolOptions;
  assert.deepEqual([opts.max, opts.min, opts.maxUses, opts.allowExitOnIdle, opts.idleTimeoutMillis, opts.connectionTimeoutMillis, opts.query_timeout], [5, 0, 7500, false, 30000, 5000, 5000]);
  assert.equal(opts.host, '127.0.0.1'); assert.equal(opts.port, 5432); assert.equal(opts.user, 'clinova_runtime'); assert.equal(opts.database, 'postgres');
  assert.equal(opts.ssl, false); assert.equal(opts.application_name, 'clinova-safety-api'); assert.equal(opts.sslnegotiation, 'postgres');
  assert.equal(opts.password === syntheticEnv().CLINOVA_DB_PASSWORD, true, 'explicit private password');
  f.pool.emit('error', new Error('sensitive synthetic connection marker'));
  assert.deepEqual(f.events, [['database_idle_error', 'database_unavailable']]);
  assert.equal(await f.db.checkReadiness(), true);
  const closing = f.db.close(); assert.equal(f.db.close(), closing); await closing;
  assert.deepEqual(f.counts(), { connections: 1, ends: 1, factories: 1 });
  assert.equal(await f.db.checkReadiness(), false);
  await assert.rejects(f.db.withActor('111', async () => {}), { code: 'database_closed' });
});

test('PG-02 readiness checks real authority SQL in a read-only rollback-only transaction', async t => {
  const f = setup(t);
  assert.equal(await f.db.checkReadiness(), true);
  assert.equal(f.queries[0].text, 'BEGIN READ ONLY');
  assert.equal(f.queries.at(-1).text, 'ROLLBACK');
  const inspect = f.queries.find(query => query.text.includes('WITH RECURSIVE memberships'));
  assert.deepEqual(inspect.values, ['clinova_runtime']);
  for (const term of ['pg_catalog.pg_auth_members', 'pg_catalog.has_table_privilege', 'pg_catalog.has_any_column_privilege', 'pg_catalog.has_sequence_privilege', 'pg_catalog.pg_database', 'pg_catalog.pg_proc', 'clinova.actor']) assert.equal(inspect.text.includes(term), true, term);
  assert.equal(f.queries.some(query => /^(?:GRANT|REVOKE|CREATE|COMMIT)/.test(query.text)), false);
  assert.equal(f.releases.length, 1); assert.equal(f.releases[0], undefined);
});

test('PG-03 incomplete, false, nonboolean and overprivileged catalog rows fail closed', async t => {
  const baseline = goodRole();
  for (const field of Object.keys(baseline)) {
    for (const value of [undefined, typeof baseline[field] === 'boolean' ? !baseline[field] : 'wrong_runtime', 'false']) {
      const f = setup(t, { query: ({ text }, next) => text.includes('WITH RECURSIVE memberships') ? select([{ ...baseline, [field]: value }]) : next(text) });
      assert.equal(await f.db.checkReadiness(), false, field);
      assert.equal(f.releases.length, 1);
      assert.equal(f.queries.at(-1).text, 'ROLLBACK');
    }
  }
  for (const malformed of [false, null, {}, select([]), select([baseline, baseline])]) {
    const f = setup(t, { query: ({ text }, next) => text.includes('WITH RECURSIVE memberships') ? malformed : next(text) });
    assert.equal(await f.db.checkReadiness(), false, 'malformed role result');
  }
  for (const field of ['namespace_present', 'can_connect', 'can_use_schema']) {
    const f = setup(t, { query: ({ text }, next) => text.includes('AS namespace_present') ? select([{ namespace_present: true, can_connect: true, can_use_schema: true, [field]: false }]) : next(text) });
    assert.equal(await f.db.checkReadiness(), false);
  }
});

test('PG-04 grant/membership denial contract includes all sources and risk roles (mocked authority)', async t => {
  // These fixtures test the decision on catalog results, not PostgreSQL's ACL
  // evaluator. Actual SQL/role mutation evidence is separately gated.
  for (const risk of ['service_role', 'supabase_admin', 'pg_read_all_data', 'pg_write_all_data', 'pg_read_server_files', 'pg_write_server_files', 'pg_execute_server_program', 'clinova_migrator', 'pharmacist_named', 'replication_capable', 'ordinary_role']) {
    for (const path of ['direct', 'transitive-noinherit']) {
      const f = setup(t, { query: ({ text }, next) => text.includes('WITH RECURSIVE memberships') ? select([{ ...goodRole(), membership_empty: false }]) : next(text) });
      assert.equal(await f.db.checkReadiness(), false, `${path}-${risk}`);
    }
  }
  for (const source of ['direct', 'PUBLIC', 'membership']) for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'sequence-USAGE', 'sequence-UPDATE']) {
    const flag = privilege.startsWith('sequence') ? 'no_sequence_privileges' : 'no_relation_privileges';
    const f = setup(t, { query: ({ text }, next) => text.includes('WITH RECURSIVE memberships') ? select([{ ...goodRole(), [flag]: false }]) : next(text) });
    assert.equal(await f.db.checkReadiness(), false, `${source}-${privilege}`);
  }
});

test('PG-05 actor validation precedes acquisition; bound setup precedes callback and confirmed commit', async t => {
  const commit = deferred(), committing = deferred();
  const f = setup(t, { query: ({ text }, next) => { if (text === 'COMMIT') { committing.resolve(); return commit.promise; } return next(text); } });
  for (const actor of [111, '', '0', '01', '+1', '1e2', '1\n', '1'.repeat(21)]) await assert.rejects(f.db.withActor(actor, async () => {}), { code: 'database_actor_invalid' });
  assert.equal(f.counts().connections, 0);
  let saved, completed = false;
  const operation = f.db.withActor('111', async scoped => {
    saved = scoped;
    assert.deepEqual(Object.keys(scoped), ['query']);
    assert.equal(f.queries.length, 3);
    await assert.rejects(f.db.withActor('222', async () => {}), { code: 'database_nested_transaction' });
    await scoped.query('SELECT 1'); return 'synthetic result';
  }).then(value => { completed = true; return value; });
  await committing.promise;
  assert.equal(completed, false); assert.equal(f.releases.length, 0);
  commit.resolve({ command: 'COMMIT' });
  assert.equal(await operation, 'synthetic result');
  assert.equal(f.queries[0].text, 'BEGIN');
  assert.equal(f.queries[1].text, "SELECT pg_catalog.set_config('clinova.actor', $1, true)");
  assert.deepEqual(f.queries[1].values, ['111']);
  assert.equal(f.queries[2].values.length, 3);
  assert.equal(f.releases.length, 1); assert.equal(f.releases[0], undefined);
  const before = f.queries.length;
  await assert.rejects(saved.query('SELECT 2'), { code: 'database_scope_closed' });
  assert.equal(f.queries.length, before);
});

test('PG-06 validation/acquisition failures and late clients never run a callback or leak release', async t => {
  const rejection = new Error('synthetic acquire');
  const failed = setup(t, { connect: () => Promise.reject(rejection) });
  await assert.rejects(failed.db.withActor('111', async () => assert.fail('callback not permitted')), cause => cause === rejection);
  assert.equal(failed.releases.length, 0);
  const pending = deferred();
  const late = setup(t, { connect: client => pending.promise.then(() => client), options: { operationTimeoutMs: 80, rollbackReserveMs: 20 } });
  await assert.rejects(late.db.withActor('111', async () => assert.fail('late callback')), { code: 'database_timeout' });
  assert.equal(late.releases.length, 0);
  pending.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(late.releases.length, 1); assert.ok(late.releases[0]); assert.equal(late.queries.length, 0);
});

test('PG-07 failed BEGIN/setup, SQL/callback errors, and primary-error-preserving rollback', async t => {
  for (const stage of ['BEGIN', 'actor', 'timeouts', 'callback-sync', 'callback-async', 'query']) {
    const primary = serverError('42501');
    const f = setup(t, { query: ({ text }, next) => {
      if ((stage === 'BEGIN' && text === 'BEGIN') || (stage === 'actor' && text.includes("'clinova.actor'")) ||
          (stage === 'timeouts' && text.includes("'statement_timeout'")) || (stage === 'query' && text === 'SELECT failing')) throw primary;
      return next(text);
    } });
    let called = false;
    await assert.rejects(f.db.withActor('111', scoped => {
      called = true;
      if (stage === 'callback-sync') throw primary;
      if (stage === 'callback-async') return Promise.reject(primary);
      return scoped.query('SELECT failing');
    }), cause => cause === primary);
    assert.equal(called, !['BEGIN', 'actor', 'timeouts'].includes(stage));
    assert.equal(f.queries.at(-1).text, 'ROLLBACK'); assert.equal(f.releases.length, 1);
    assert.equal(Boolean(f.releases[0]), stage === 'BEGIN');
  }
  const primary = new Error('synthetic primary');
  const rollbackFailed = setup(t, { query: ({ text }, next) => { if (text === 'ROLLBACK') throw new Error('synthetic rollback'); return next(text); }, release: () => { throw new Error('synthetic release'); } });
  await assert.rejects(rollbackFailed.db.withActor('111', () => { throw primary; }), cause => cause === primary);
  assert.equal(rollbackFailed.releases.length, 1); assert.ok(rollbackFailed.releases[0]);
});

test('PG-08 failed or ambiguous commit stays destroyed after successful rollback; no retry', async t => {
  for (const mode of ['reject', 'unexpected-tag', 'lost-ack']) {
    const primary = new Error('synthetic unknown commit outcome');
    const f = setup(t, { options: { operationTimeoutMs: 100, rollbackReserveMs: 25 }, query: ({ text }, next) => {
      if (text !== 'COMMIT') return next(text);
      if (mode === 'reject') throw primary;
      if (mode === 'unexpected-tag') return { command: 'ROLLBACK' };
      return new Promise(() => {});
    } });
    await assert.rejects(f.db.withActor('111', async () => 'must not return'), mode === 'reject' ? cause => cause === primary : undefined);
    assert.equal(f.queries.filter(query => query.text === 'COMMIT').length, 1);
    if (mode !== 'lost-ack') assert.equal(f.queries.at(-1).text, 'ROLLBACK');
    assert.equal(f.releases.length, 1); assert.ok(f.releases[0]);
  }
});

test('PG-09 server SQLSTATE timeouts roll back and recover; local timeouts destroy', async t => {
  for (const state of ['57014', '55P03', '08006']) {
    const primary = serverError(state);
    const f = setup(t, { query: ({ text }, next) => { if (text === 'SELECT failing') throw primary; return next(text); } });
    await assert.rejects(f.db.withActor('111', scoped => scoped.query('SELECT failing')), cause => cause === primary);
    assert.equal(Boolean(f.releases[0]), state === '08006');
    await f.db.withActor('222', scoped => scoped.query('SELECT 1'));
    assert.equal(f.releases.length, 2); assert.equal(f.releases[1], undefined);
  }
  const f = setup(t, { options: { operationTimeoutMs: 100, rollbackReserveMs: 25 }, query: ({ text }, next) => text === 'SELECT hung' ? new Promise(() => {}) : next(text) });
  await assert.rejects(f.db.withActor('111', scoped => scoped.query('SELECT hung')), { code: 'database_timeout' });
  assert.equal(f.releases.length, 1); assert.ok(f.releases[0]);
  assert.equal(f.queries.some(query => query.text === 'COMMIT'), false);
});

test('PG-10 hung/late callbacks, detached queries and stalled rollback cannot retain a client', async t => {
  const late = deferred(), entered = deferred(); let saved;
  const f = setup(t, { options: { operationTimeoutMs: 100, rollbackReserveMs: 25 } });
  const operation = f.db.withActor('111', async scoped => { saved = scoped; entered.resolve(); await late.promise; await scoped.query('SELECT late'); });
  await entered.promise;
  await assert.rejects(operation, { code: 'database_timeout' });
  const before = f.queries.length; late.resolve(); await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(saved.query('SELECT late'), { code: 'database_scope_closed' });
  assert.equal(f.queries.length, before); assert.equal(f.releases.length, 1); assert.ok(f.releases[0]);

  const detached = setup(t, { options: { operationTimeoutMs: 100, rollbackReserveMs: 25 }, query: ({ text }, next) => text === 'SELECT detached' ? new Promise(() => {}) : next(text) });
  await assert.rejects(detached.db.withActor('111', scoped => { scoped.query('SELECT detached'); return 'not awaited'; }), { code: 'database_pending_query' });
  assert.equal(detached.releases.length, 1); assert.ok(detached.releases[0]);
  const primary = new Error('synthetic callback failure');
  const stalled = setup(t, { options: { operationTimeoutMs: 100, rollbackReserveMs: 25 }, query: ({ text }, next) => text === 'ROLLBACK' ? new Promise(() => {}) : next(text) });
  await assert.rejects(stalled.db.withActor('111', () => { throw primary; }), cause => cause === primary);
  assert.equal(stalled.releases.length, 1); assert.ok(stalled.releases[0]);
});

test('PG-11 readiness cleanup, close cancellation and pool-end deadlines fail closed', async t => {
  for (const outcome of ['rejection', 'false', 'unexpected']) {
    const f = setup(t, { query: ({ text }, next) => {
      if (text !== 'ROLLBACK') return next(text);
      if (outcome === 'rejection') throw serverError('08006');
      return outcome === 'false' ? false : { command: 'COMMIT' };
    } });
    assert.equal(await f.db.checkReadiness(), false); assert.equal(f.releases.length, 1); assert.ok(f.releases[0]);
  }
  const entered = deferred();
  const f = setup(t);
  const operation = f.db.withActor('111', async () => { entered.resolve(); await new Promise(() => {}); });
  const rejected = assert.rejects(operation, { code: 'database_closed' });
  await entered.promise; await f.db.close(); await rejected;
  assert.equal(f.releases.length, 1); assert.ok(f.releases[0]); assert.equal(f.counts().ends, 1);
  const stalled = setup(t, { end: () => new Promise(() => {}), options: { operationTimeoutMs: 80, rollbackReserveMs: 20 } });
  await assert.rejects(stalled.db.close(), { code: 'database_close_failed' });
  assert.equal(stalled.counts().ends, 1);
});

test('PG-12 monotonic work budget clips queries and blocks a late commit', async t => {
  let elapsed = 0;
  const f = setup(t, { options: { clock: () => elapsed, operationTimeoutMs: 7000, rollbackReserveMs: 500 }, config: { CLINOVA_DB_CONNECT_TIMEOUT_MS: '30000' } });
  assert.equal(f.poolOptions.connectionTimeoutMillis, 6500);
  await assert.rejects(f.db.withActor('111', async scoped => { elapsed = 6400; await scoped.query('SELECT 1'); elapsed = 6500; }), { code: 'database_timeout' });
  assert.equal(f.queries.find(query => query.text === 'SELECT 1').query_timeout, 100);
  assert.equal(f.queries.some(query => query.text === 'COMMIT'), false);
  assert.equal(f.releases.length, 1); assert.ok(f.releases[0]);
});
