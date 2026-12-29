// Shared by the case_store suites (gate G3). Each suite file gets its own PostgreSQL
// server in a temporary folder and deletes it. Nothing here connects to another server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect as connectSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { applyBase, applyCaseStore, applyRoles } from '../../db/case-store/apply.mjs';

const BIN = process.env.PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin';
export const DB = 'clinova_g2_main';
export const A = '1001', B = '2002';
export const TABLES = ['case_audit', 'case_events', 'case_messages', 'cases', 'denial_counters', 'retention_runs'];
export const password = randomBytes(24).toString('hex');
export const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PG|CLINOVA_|SUPABASE_)/i.test(k)));
export let port, root, admin, runtime, operator;
const clients = [];
let dir;

export const sleep = ms => new Promise(ok => setTimeout(ok, ms));
export const bin = (name, args, options = {}) => execFileSync(join(BIN, name), args, { env: cleanEnv, stdio: 'ignore', ...options });
export const connect = async (user = 'clinova_runtime', database = DB) => {
  const c = new pg.Client({ host: '127.0.0.1', port, user, password, database, ssl: false, options: '-c search_path=pg_catalog' });
  c.on('error', () => {});
  await c.connect(); clients.push(c); return c;
};

export async function startServer() {
  dir = mkdtempSync(join(tmpdir(), 'clinova-g3-'));
  port = await new Promise((ok, no) => { const s = createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  assert.notEqual(port, 5432);
  const pwfile = join(dir, 'pw');
  writeFileSync(pwfile, password, { mode: 0o600 });
  // No sync: the server is deleted minutes later, and no test here is about disk loss.
  bin('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${pwfile}`, '-E', 'UTF8', '--locale=C', '--no-sync']);
  rmSync(pwfile);
  bin('pg_ctl', ['-D', join(dir, 'data'), '-l', join(dir, 'log'), '-w', '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`, 'start']);
  root = await connect('postgres', 'postgres');
  await root.query(`create database ${DB}`);
  admin = await connect('postgres');
}
export async function stopServer() {
  await Promise.all(clients.map(c => c.end().catch(() => {})));
  if (!dir) return;
  try { bin('pg_ctl', ['-D', join(dir, 'data'), '-m', 'fast', '-w', 'stop']); }
  finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
}
export async function openLogins() {
  await admin.query(`alter role clinova_runtime password '${password}'`);
  await admin.query(`create role g2_operator login noinherit password '${password}'`);
  await admin.query('grant clinova_purge to g2_operator with inherit false, set true');
  await admin.query(`grant connect on database ${DB} to g2_operator`);
  runtime = await connect();
  operator = await connect('g2_operator');
}
export async function startCaseStore() {
  await startServer();
  await applyBase(admin); await applyRoles(admin); await applyCaseStore(admin);
  await openLogins();
}

export const one = async (sql, params) => (await admin.query(sql, params)).rows[0];
export const full = id => one('select * from case_store.cases where case_id = $1', [id]);
export const counts = () => one(`select ${['cases', 'case_messages', 'case_events', 'case_audit', 'denial_counters', 'retention_runs']
  .map(t => `(select count(*)::int from case_store.${t}) as ${t}`).join(', ')}`);
export const audits = (kind, outcome) => one('select count(*)::int as n from case_store.case_audit where change_kind = $1 and outcome = $2', [kind, outcome]).then(r => r.n);
export const denied = (promise, code = '42501') => assert.rejects(promise, e => { assert.equal(e.code, code, e.message); return true; });
// Runs fn inside a transaction that is always undone.
export const undone = async (c, fn) => { await c.query('begin'); try { return await fn(); } finally { await c.query('rollback'); } };

export const openAs = async (c, actor) => { await c.query('begin'); await c.query("select set_config('clinova.actor', $1, true)", [actor]); };
export const run = c => (sql, params) => c.query(sql, params);
export const asActor = async (actor, fn, c = runtime) => {
  await openAs(c, actor);
  try { const out = await fn(run(c)); await c.query('commit'); return out; }
  catch (cause) { await c.query('rollback').catch(() => {}); throw cause; }
};
// Moves a case into the past as the administrator; the service itself may not.
export const backdate = (id, interval) => admin.query("update case_store.cases set created_at = now() - $2::interval - interval '30 minutes', expires_at = now() - $2::interval where case_id = $1", [id, interval]);
export const purge = async (cutoff = "now() - interval '30 days'") => {
  await operator.query('set role clinova_purge');
  try { return (await operator.query(`select * from case_store.purge_expired(${cutoff})`)).rows[0]; }
  finally { await operator.query('reset role'); }
};

// Two-connection ordering point: resolves only once PostgreSQL reports that `waiter` waits for `holder`.
export async function waitsFor(waiter, holder) {
  for (let i = 0; i < 150; i++) {
    if ((await one('select $1::int = any(pg_blocking_pids($2)) as yes', [holder.processID, waiter.processID])).yes) return;
    await sleep(10);
  }
  assert.fail('the second connection never waited for the first');
}
export async function gone(pid) {
  for (let i = 0; i < 200; i++) {
    if (!(await one('select exists (select 1 from pg_stat_activity where pid = $1) as yes', [pid])).yes) return true;
    await sleep(10);
  }
  return false;
}

// Fault: forwards COMMIT to the server, then drops the client as soon as the server answers.
export async function commitLosesReply() {
  let armed = true;
  const server = createServer(client => {
    const upstream = connectSocket(port, '127.0.0.1');
    let committed = false;
    client.on('data', d => { if (armed && d.includes('COMMIT')) committed = true; upstream.write(d); });
    upstream.on('data', d => { if (committed) { armed = false; client.destroy(); upstream.destroy(); } else client.write(d); });
    for (const [x, y] of [[client, upstream], [upstream, client]]) { x.on('error', () => y.destroy()); x.on('close', () => y.destroy()); }
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  return { port: server.address().port, fired: () => !armed, close: () => new Promise(ok => server.close(ok)) };
}

// Fixed-seed generator (mulberry32), so a failing random run can be repeated.
export const SEED = 20261229;
export const random = (seed = SEED) => () => {
  seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
