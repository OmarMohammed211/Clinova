// Gate G2 evidence. Builds its own PostgreSQL server in a temporary folder, tests
// the case_store migration on it, and deletes it. It never connects to another server.
// Run: npm run test:case-store   (set PG_BIN if PostgreSQL 18 is installed elsewhere)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { applyBase, applyCaseStore, applyRoles, assertThrowaway } from '../../db/case-store/apply.mjs';

const BIN = process.env.PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin';
const DB = 'clinova_g2_main';
const A = '1001', B = '2002';
const TABLES = ['case_audit', 'case_events', 'case_messages', 'cases', 'denial_counters', 'retention_runs'];
const password = randomBytes(24).toString('hex');
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PG|CLINOVA_|SUPABASE_)/i.test(k)));
const clients = [];
let dir, port, admin, runtime, operator;

const bin = (name, args, options = {}) => execFileSync(join(BIN, name), args, { env: cleanEnv, stdio: 'ignore', ...options });
const connect = async (user, database = DB) => {
  const c = new pg.Client({ host: '127.0.0.1', port, user, password, database, ssl: false, options: '-c search_path=pg_catalog' });
  c.on('error', () => {});
  await c.connect(); clients.push(c); return c;
};
const drop = async c => { clients.splice(clients.indexOf(c), 1); await c.end(); };
const one = async (sql, params) => (await admin.query(sql, params)).rows[0];
const denied = (promise, code = '42501') => assert.rejects(promise, e => { assert.equal(e.code, code, e.message); return true; });
// Runs fn inside a transaction that is always undone.
const undone = async (c, fn) => { await c.query('begin'); try { return await fn(); } finally { await c.query('rollback'); } };
const asActor = async (actor, fn, c = runtime) => {
  await c.query('begin');
  try {
    await c.query("select set_config('clinova.actor', $1, true)", [actor]);
    const out = await fn((sql, params) => c.query(sql, params));
    await c.query('commit'); return out;
  } catch (cause) { await c.query('rollback'); throw cause; }
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'clinova-g2-'));
  port = await new Promise((ok, no) => { const s = createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  assert.notEqual(port, 5432);
  const pwfile = join(dir, 'pw');
  writeFileSync(pwfile, password, { mode: 0o600 });
  bin('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${pwfile}`, '-E', 'UTF8', '--locale=C']);
  rmSync(pwfile);
  bin('pg_ctl', ['-D', join(dir, 'data'), '-l', join(dir, 'log'), '-w', '-o', `-p ${port} -c listen_addresses=127.0.0.1`, 'start']);
  const root = await connect('postgres', 'postgres');
  await root.query(`create database ${DB}`);
  admin = await connect('postgres');
});

after(async () => {
  await Promise.all(clients.map(c => c.end().catch(() => {})));
  if (!dir) return;
  try { bin('pg_ctl', ['-D', join(dir, 'data'), '-m', 'fast', '-w', 'stop']); }
  finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
});

test('G2-GUARD refuses a wrong name and a server that holds clinova_dev, before any change', async () => {
  const root = clients[0];
  for (const step of [assertThrowaway, applyBase, applyRoles, applyCaseStore]) await assert.rejects(step(root), /not named clinova_g2_/);
  await root.query('create database clinova_dev'); // a decoy on the throwaway server
  try { for (const step of [assertThrowaway, applyBase, applyRoles, applyCaseStore]) await assert.rejects(step(admin), /holds clinova_dev/); }
  finally { await root.query('drop database clinova_dev'); }
  assert.equal((await one("select to_regrole('clinova_case_owner') as r")).r, null);
  assert.equal(await assertThrowaway(admin), DB);
  assert.equal((await one("select current_setting('server_version_num')::int / 10000 as v")).v, 18);
});

test('S2-T-I01 applies from empty; refuses missing or unsafe roles and leaves nothing behind', async () => {
  await applyBase(admin);
  const refused = async pattern => {
    await assert.rejects(applyCaseStore(admin), pattern);
    assert.equal((await one("select to_regnamespace('case_store') as n")).n, null);
  };
  await refused(/clinova_case_owner is missing/);
  await applyRoles(admin);
  for (const [bad, good] of [
    ['alter role clinova_purge login', 'alter role clinova_purge nologin'],
    ['alter role clinova_case_owner bypassrls', 'alter role clinova_case_owner nobypassrls'],
    ['alter role clinova_runtime inherit', 'alter role clinova_runtime noinherit'],
    ['grant clinova_case_owner to clinova_runtime', 'revoke clinova_case_owner from clinova_runtime'],
  ]) {
    await admin.query(bad); await refused(/has unexpected rights/); await admin.query(good);
  }
  await applyCaseStore(admin);
  const { rows } = await admin.query("select tablename, tableowner from pg_tables where schemaname = 'case_store' order by 1");
  assert.deepEqual(rows, TABLES.map(tablename => ({ tablename, tableowner: 'clinova_case_owner' })));

  await admin.query(`alter role clinova_runtime password '${password}'`);
  await admin.query(`create role g2_operator login noinherit password '${password}'`);
  await admin.query('grant clinova_purge to g2_operator with inherit false, set true');
  await admin.query(`grant connect on database ${DB} to g2_operator`);
  runtime = await connect('clinova_runtime');
  operator = await connect('g2_operator');
});

// Design 6.6 item 4: every entry whose holder is not the object's owner.
const ACL = `with ns as (select oid, nspacl, nspowner from pg_namespace where nspname = 'case_store'), entry as (
  select 'schema' as object, ns.nspowner as owner, a.* from ns cross join lateral aclexplode(coalesce(nspacl, acldefault('n', nspowner))) a
  union all select c.relname::text, c.relowner, a.* from pg_class c join ns on ns.oid = c.relnamespace
    cross join lateral aclexplode(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) a
    where c.relkind in ('r','p','v','m','f','S')
  union all select c.relname || '.' || t.attname, c.relowner, a.* from pg_attribute t join pg_class c on c.oid = t.attrelid
    join ns on ns.oid = c.relnamespace cross join lateral aclexplode(t.attacl) a
  union all select p.proname || '()', p.proowner, a.* from pg_proc p join ns on ns.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a)
  select object || ' ' || case grantee when 0 then 'PUBLIC' else grantee::regrole::text end || ' ' || privilege_type
    || case when is_grantable then ' GRANTABLE' else '' end as item from entry where grantee <> owner order by 1`;
const acl = async () => (await admin.query(ACL)).rows.map(r => r.item).sort();
const R = 'clinova_runtime', P = 'clinova_purge';
const EXPECTED = [
  `schema ${R} USAGE`, `schema ${P} USAGE`, `purge_expired() ${P} EXECUTE`,
  ...['cases', 'case_messages', 'case_events', 'denial_counters'].flatMap(t => [`${t} ${R} SELECT`, `${t} ${R} INSERT`]),
  `case_audit ${R} INSERT`,
  ...['revision', 'log_revision', 'pending_kind', 'pending_revision', 'pending_payload', 'pending_created_at', 'resolutions',
    'reconciled_revision', 'product', 'extraction_snapshot', 'extraction_log_revision', 'updated_at'].map(c => `cases.${c} ${R} UPDATE`),
  ...['outcome_status', 'outcome_payload', 'resulting_revision', 'completed_at'].map(c => `case_events.${c} ${R} UPDATE`),
  `denial_counters.denials ${R} UPDATE`,
  `case_messages_message_row_id_seq ${R} USAGE`, `case_audit_audit_id_seq ${R} USAGE`,
].sort();

test('G2-ACL the 31 expected entries and nothing else, for every role', async () => {
  assert.equal(EXPECTED.length, 31);
  assert.deepEqual(await acl(), EXPECTED);
});

test('S2-T-I02 a second apply changes no permission, policy or constraint', async () => {
  const state = async () => JSON.stringify([await acl(), await policies(),
    (await admin.query("select conrelid::regclass::text t, conname, pg_get_constraintdef(oid) d from pg_constraint where connamespace = 'case_store'::regnamespace order by 1, 2")).rows,
    (await admin.query("select indexname, indexdef from pg_indexes where schemaname = 'case_store' order by 1")).rows]);
  const first = await state();
  await applyCaseStore(admin);
  assert.equal(await state(), first);
});

test('G2-ACL the listing notices each unexpected grant', async () => {
  await admin.query('create role g2_stranger nologin');
  for (const grant of [
    'usage on schema case_store to g2_stranger', 'select on case_store.cases to g2_stranger', 'truncate on case_store.cases to g2_stranger',
    'maintain on case_store.cases to g2_stranger', 'update (revision) on case_store.cases to g2_stranger',
    'usage on sequence case_store.case_audit_audit_id_seq to g2_stranger', 'execute on function case_store.purge_expired(timestamptz) to g2_stranger',
    'execute on function case_store.purge_expired(timestamptz) to public', `select on case_store.case_audit to ${R}`,
    `update (expires_at) on case_store.cases to ${R}`, `maintain on case_store.cases to ${P}`, `select on case_store.cases to ${R} with grant option`,
  ]) await undone(admin, async () => { await admin.query(`grant ${grant}`); assert.notDeepEqual(await acl(), EXPECTED, grant); });
  await undone(admin, async () => { // an unset function ACL means PUBLIC may run it
    await admin.query('create function case_store.g2_probe() returns int language sql as $$ select 1 $$');
    assert.ok((await acl()).includes('g2_probe() PUBLIC EXECUTE'));
  });
  await admin.query('drop role g2_stranger');
  assert.deepEqual(await acl(), EXPECTED);
});

const policies = async () => (await admin.query("select tablename || ' ' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') as p, qual, with_check from pg_policies where schemaname = 'case_store' order by 1")).rows;

test('S2-DB-01 isolation: effective rights, membership, forced row security and policy roles', async () => {
  const { rows: rights } = await admin.query(`select r.rolname from pg_roles r where not r.rolsuper
    and r.rolname not in ('clinova_case_owner', 'clinova_runtime', 'clinova_purge', 'pg_read_all_data', 'pg_write_all_data', 'pg_maintain')
    and (has_schema_privilege(r.oid, 'case_store', 'USAGE') or has_schema_privilege(r.oid, 'case_store', 'CREATE')
      or exists (select 1 from pg_class c where c.relnamespace = 'case_store'::regnamespace and c.relkind = 'r'
        and (has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
      or exists (select 1 from pg_class c where c.relnamespace = 'case_store'::regnamespace and case when c.relkind = 'S' then has_sequence_privilege(r.oid, c.oid, 'USAGE,SELECT,UPDATE') end)
      or has_function_privilege(r.oid, 'case_store.purge_expired(timestamptz)', 'EXECUTE'))`);
  assert.deepEqual(rights, []);
  const { rows: members } = await admin.query(`select roleid::regrole::text as role, member::regrole::text as member, inherit_option, set_option from pg_auth_members
    where roleid::regrole::text in ('clinova_case_owner', 'clinova_runtime', 'clinova_purge', 'pg_read_all_data', 'pg_write_all_data', 'pg_maintain') or member::regrole::text like 'clinova%'`);
  assert.deepEqual(members, [{ role: P, member: 'g2_operator', inherit_option: false, set_option: true }]);
  const { rows: rls } = await admin.query("select relname from pg_class where relnamespace = 'case_store'::regnamespace and relkind = 'r' and relrowsecurity and relforcerowsecurity order by 1");
  assert.deepEqual(rls.map(r => r.relname), TABLES);
  const actor = `(actor_key = NULLIF(current_setting('clinova.actor'::text, true), ''::text))`;
  const expected = [
    ...TABLES.map(t => [`${t} ${t}_owner ALL clinova_case_owner`, 'true', 'true']),
    ...[['cases', 'cases'], ['case_messages', 'messages'], ['case_events', 'events'], ['denial_counters', 'denial']]
      .flatMap(([t, n]) => [[`${t} ${n}_select SELECT ${R}`, actor, null], [`${t} ${n}_insert INSERT ${R}`, null, actor]]),
    ...[['cases', 'cases'], ['case_events', 'events'], ['denial_counters', 'denial']].map(([t, n]) => [`${t} ${n}_update UPDATE ${R}`, actor, actor]),
    [`case_audit audit_insert INSERT ${R}`, null, actor],
  ].sort((a, b) => a[0] < b[0] ? -1 : 1);
  assert.deepEqual((await policies()).map(r => [r.p, r.qual, r.with_check]).sort((a, b) => a[0] < b[0] ? -1 : 1), expected);
});

test('S2-T-P11 role properties and ownership', async () => {
  const { rows } = await admin.query("select rolname, rolcanlogin, rolinherit, (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication) as strong from pg_roles where rolname in ('clinova_case_owner', 'clinova_purge', 'clinova_runtime') order by 1");
  assert.deepEqual(rows.map(r => Object.values(r)), [['clinova_case_owner', false, false, false], [P, false, false, false], [R, true, false, false]]);
  assert.deepEqual((await admin.query("select * from pg_shdepend where deptype = 'o' and refobjid in ('clinova_runtime'::regrole, 'clinova_purge'::regrole)")).rows, []);
  for (const role of ['clinova_case_owner', P, 'postgres']) await denied(runtime.query(`set role ${role}`));
});

// --- the service's literal statements (design 7.2 to 7.5) ---
const newCase = (q, actor, id = randomUUID(), ttl = 1800) =>
  q('insert into case_store.cases (case_id, actor_key, expires_at) values ($1, $2, now() + make_interval(secs => $3)) returning case_id, revision', [id, actor, ttl]).then(r => r.rows[0]);
const claim = (q, actor, update, id, message = null) => q(`insert into case_store.case_events
  (actor_key, update_id, update_kind, telegram_message_id, request_digest, case_id) values ($1, $2, $3, $4, $5, $6)
  on conflict (actor_key, update_id) do nothing returning actor_key`, [actor, update, 'message', message, randomBytes(32), id]);
const lock = (q, id) => q(`select case_id, revision, log_revision, expires_at, pending_kind, pending_revision, pending_payload, pending_created_at,
  resolutions, reconciled_revision, product, extraction_log_revision from case_store.cases where case_id = $1 for update`, [id]).then(r => r.rows[0]);
const stage = (q, id, revision, kind, payload) => q(`update case_store.cases set pending_kind = $3, pending_revision = revision, pending_payload = $4::jsonb,
  pending_created_at = now(), updated_at = now() where case_id = $1 and revision = $2 and pending_kind is null and expires_at > clock_timestamp() returning revision`, [id, revision, kind, payload]);
const confirm = (q, id, revision, kind, actor, message, body) => q(`with applied as (
  update case_store.cases set revision = revision + 1, log_revision = log_revision + 1, pending_kind = null, pending_revision = null, pending_payload = null,
    pending_created_at = null, resolutions = $6::jsonb, reconciled_revision = case when $7::boolean then revision + 1 else null end, product = $8::jsonb, updated_at = now()
   where case_id = $1 and revision = $2 and pending_kind = $3 and pending_revision = $2 and expires_at > clock_timestamp() returning revision, log_revision)
  insert into case_store.case_messages (case_id, actor_key, message_seq, telegram_message_id, body, confirmed_revision)
  select $1, $4, log_revision, $5, $9, revision from applied returning message_row_id`, [id, revision, kind, actor, message, '{}', kind === 'reconciliation', '{}', body]);
const cancel = (q, id, revision) => q(`update case_store.cases set revision = revision + 1, pending_kind = null, pending_revision = null, pending_payload = null,
  pending_created_at = null, updated_at = now() where case_id = $1 and revision = $2 and pending_kind is not null and pending_revision = $2
  and expires_at > clock_timestamp() returning revision`, [id, revision]);
const audit = (q, actor, id, update, before_, after_, kind, outcome, reason = null) => q(`insert into case_store.case_audit
  (case_id, update_id, actor_key, revision_before, revision_after, change_kind, outcome, reason_code, retain_until)
  values ($1, $2, $3, $4, $5, $6, $7, $8, now() + interval '31 days')`, [id, update, actor, before_, after_, kind, outcome, reason]);
const complete = (q, actor, update, status, payload, revision) => q(`update case_store.case_events set outcome_status = $3, outcome_payload = $4::jsonb,
  resulting_revision = $5, completed_at = now() where actor_key = $1 and update_id = $2 and completed_at is null`, [actor, update, status, JSON.stringify(payload), revision]);
const full = id => one('select * from case_store.cases where case_id = $1', [id]);
// Moves a case into the past as the administrator; the service itself may not.
const backdate = (id, interval) => admin.query('update case_store.cases set created_at = now() - $2::interval - interval \'30 minutes\', expires_at = now() - $2::interval where case_id = $1', [id, interval]);
let main;

test('S2-T-I03, I05, I06 every statement the service needs runs as clinova_runtime and stays consistent', async () => {
  main = randomUUID();
  await asActor(A, async q => { // /case_new: the receipt is claimed before the case exists
    assert.equal((await claim(q, A, 1, main)).rowCount, 1);
    assert.equal((await q('select count(*) as live from case_store.cases where actor_key = $1 and expires_at > clock_timestamp()', [A])).rows[0].live, '0');
    assert.equal((await newCase(q, A, main)).revision, 0);
    await audit(q, A, main, 1, null, 0, 'case_created', 'applied');
    assert.equal((await complete(q, A, 1, 'case_created', { status: 'case_created', case_id: main, revision: 0 }, 0)).rowCount, 1);
  });
  const { expires_at } = await full(main);
  await asActor(A, async q => {
    assert.equal((await lock(q, main)).revision, 0);
    await claim(q, A, 2, main, '501');
    await q('savepoint s2_mutation');
    assert.equal((await q('select 1 from case_store.case_messages where actor_key = $1 and telegram_message_id = $2', [A, '501'])).rowCount, 0);
    assert.equal((await stage(q, main, 0, 'observation', '{"text":"synthetic"}')).rowCount, 1);
    await audit(q, A, main, 2, 0, 0, 'message_staged', 'applied');
    await complete(q, A, 2, 'confirmation_required', { status: 'confirmation_required', case_id: main, revision: 0, kind: 'observation' }, 0);
  });
  await asActor(A, async q => {
    await lock(q, main); await claim(q, A, 3, main, '502');
    assert.equal((await confirm(q, main, 0, 'product', A, '501', 'synthetic')).rowCount, 0, 'the wrong kind confirms nothing');
    assert.equal((await confirm(q, main, 0, 'observation', A, '501', 'synthetic')).rowCount, 1);
    await audit(q, A, main, 3, 0, 1, 'message_confirmed', 'applied');
    await complete(q, A, 3, 'change_confirmed', { status: 'change_confirmed', case_id: main, revision: 1, kind: 'observation' }, 1);
  });
  await asActor(A, async q => { // replay: same key claims nothing and reads the recorded outcome
    assert.equal((await claim(q, A, 3, main)).rowCount, 0);
    const { rows: [r] } = await q('select request_digest, outcome_status, outcome_payload, resulting_revision, completed_at from case_store.case_events where actor_key = $1 and update_id = $2', [A, 3]);
    assert.equal(r.outcome_status, 'change_confirmed');
  });
  await asActor(A, async q => { // resolution, then the snapshot advance
    await stage(q, main, 1, 'resolution', '{"field":"weight"}');
    assert.equal((await q(`update case_store.cases set revision = revision + 1, pending_kind = null, pending_revision = null, pending_payload = null, pending_created_at = null,
      resolutions = jsonb_set(resolutions, array[$3::text], $4::jsonb, true), reconciled_revision = null, updated_at = now()
      where case_id = $1 and revision = $2 and pending_kind = 'resolution' and pending_revision = $2 and expires_at > clock_timestamp() returning revision`, [main, 1, 'weight', '1'])).rowCount, 1);
    assert.equal((await q(`update case_store.cases set extraction_snapshot = $2::jsonb, extraction_log_revision = $3, updated_at = now()
      where case_id = $1 and log_revision = $3 and expires_at > clock_timestamp()`, [main, '{}', 1])).rowCount, 1);
    assert.equal((await q('select body from case_store.case_messages where case_id = $1 order by message_seq', [main])).rowCount, 1);
  });
  const c = await full(main);
  assert.deepEqual([c.revision, c.log_revision, c.pending_kind, c.pending_created_at, c.resolutions], [2, 1, null, null, { weight: 1 }]);
  assert.deepEqual(c.expires_at, expires_at, 'S2-RT-01: confirming never moves expiry');
  const m = await one('select message_seq, confirmed_revision from case_store.case_messages where case_id = $1', [main]);
  assert.deepEqual(m, { message_seq: 1, confirmed_revision: 1 });
  assert.equal((await one('select count(*)::int n from case_store.case_events where completed_at is null')).n, 0);
  assert.equal((await one('select count(*)::int n from case_store.case_audit where case_id = $1', [main])).n, 3);
});

test('DEC-07 cancel raises the revision, applies nothing, and an old confirmation cannot apply later', async () => {
  await asActor(A, async q => {
    await stage(q, main, 2, 'observation', '{"text":"mistake"}');
    assert.equal((await cancel(q, main, 1)).rowCount, 0);
    assert.equal((await cancel(q, main, 2)).rows[0].revision, 3);
    assert.equal((await cancel(q, main, 3)).rowCount, 0, 'nothing pending');
    await claim(q, A, 4, main, '503');
    await audit(q, A, main, 4, 2, 3, 'pending_cancelled', 'applied');
    await complete(q, A, 4, 'change_cancelled', { status: 'change_cancelled', case_id: main, revision: 3, kind: 'observation' }, 3);
    await stage(q, main, 3, 'observation', '{"text":"second"}');
    assert.equal((await confirm(q, main, 2, 'observation', A, '504', 'second')).rowCount, 0);
    await cancel(q, main, 3);
  });
  const c = await full(main);
  assert.deepEqual([c.revision, c.log_revision, c.pending_payload, c.resolutions], [4, 1, null, { weight: 1 }]);
});

test('S2-T-I04 another actor, or no actor, sees and changes nothing', async () => {
  for (const actor of [B, '']) await asActor(actor, async q => {
    assert.equal(await lock(q, main), undefined);
    for (const t of ['cases', 'case_messages', 'case_events', 'denial_counters']) assert.equal((await q(`select * from case_store.${t}`)).rowCount, 0, t);
    assert.equal((await stage(q, main, 4, 'observation', '{}')).rowCount, 0);
  });
  await denied(asActor(B, q => newCase(q, A)));
  await denied(asActor(B, q => claim(q, A, 99, main)));
  await denied(asActor(B, q => audit(q, A, main, 1, 0, 0, 'case_created', 'applied')));
  // Naming your own actor on someone else's case fails on the composite key.
  await denied(asActor(B, q => q("insert into case_store.case_messages (case_id, actor_key, message_seq, telegram_message_id, body, confirmed_revision) values ($1, $2, 2, '9', 'x', 1)", [main, B])), '23503');
  await denied(asActor(B, q => claim(q, B, 99, main)), '23503');
});

test('Section 7.4 denial counter counts per actor and is readable only by that actor', async () => {
  // Same statement as the design, with a one-hour window so a minute boundary cannot split the count.
  const deny = q => q(`insert into case_store.denial_counters as c (actor_key, window_start, denials) values ($1, date_bin('1 hour', clock_timestamp(), timestamptz 'epoch'), 1)
    on conflict (actor_key, window_start) do update set denials = c.denials + 1 returning denials`, [B]);
  const counts = await asActor(B, async q => [await deny(q), await deny(q)].map(r => r.rows[0].denials));
  assert.deepEqual(counts, [1, 2]);
  await asActor(B, q => audit(q, B, null, 7, null, null, 'ownership_denied', 'denied', 'case_unavailable'));
  const { rows } = await admin.query("select column_name from information_schema.columns where table_schema = 'case_store' and table_name = 'denial_counters' order by 1");
  assert.deepEqual(rows.map(r => r.column_name), ['actor_key', 'denials', 'window_start']);
});

test('S2-T-P01 to P07 forbidden statements fail with 42501', async () => {
  const all = [
    'select * from case_store.case_audit', 'insert into case_store.case_audit default values returning audit_id',
    ...['update case_store.case_messages set body = \'x\'', 'update case_store.case_audit set reason_code = null', 'update case_store.case_events set claimed_at = now()',
      'update case_store.case_events set request_digest = null', 'update case_store.denial_counters set window_start = now()'],
    ...['case_id = gen_random_uuid()', `actor_key = '${B}'`, 'created_at = now()', 'expires_at = now()'].map(s => `update case_store.cases set ${s}`),
    ...TABLES.flatMap(t => [`delete from case_store.${t}`, `truncate case_store.${t}`]),
    'select * from case_store.retention_runs', 'insert into case_store.retention_runs (cutoff, outcome) values (now(), \'completed\')',
    "select nextval('case_store.retention_runs_run_id_seq')", "select setval('case_store.case_audit_audit_id_seq', 1)",
    "select * from case_store.purge_expired(now() - interval '30 days')", 'create table case_store.x (a int)', 'create table public.x (a int)',
    'select * from auth.users', 'select * from public.clinical_drugs', 'alter table case_store.cases disable row level security',
  ];
  for (const sql of all) await assert.rejects(asActor(A, q => q(sql)), e => { assert.equal(e.code, '42501', `${sql}: ${e.message}`); return true; });
});

test('S2-T-P05, P06, P12 the purge role can only call the function', async () => {
  await denied(operator.query("select * from case_store.purge_expired(now() - interval '30 days')"));
  await operator.query('set role clinova_purge');
  for (const t of TABLES) for (const sql of [`select * from case_store.${t}`, `delete from case_store.${t}`, `insert into case_store.${t} default values`]) await denied(operator.query(sql));
  await operator.query('reset role');
  const f = await one("select prosecdef, proowner::regrole::text as owner, proconfig from pg_proc where oid = 'case_store.purge_expired(timestamptz)'::regprocedure");
  assert.deepEqual(f, { prosecdef: true, owner: 'clinova_case_owner', proconfig: ['search_path=pg_catalog, case_store'] });
});

test('S2-T-P13 forced row security binds the owner too', async () => {
  await undone(admin, async () => {
    await admin.query('set local role clinova_case_owner');
    assert.ok((await admin.query('select 1 from case_store.cases')).rowCount > 0);
    await admin.query('drop policy cases_owner on case_store.cases');
    assert.equal((await admin.query('select 1 from case_store.cases')).rowCount, 0);
  });
});

test('S2-CF-01 all 14 partial pending combinations are refused; none and all are accepted', async () => {
  const cols = { pending_kind: "'observation'", pending_revision: '0', pending_payload: "'{}'", pending_created_at: 'now()' };
  for (let bits = 0; bits < 16; bits++) {
    const set = Object.entries(cols).filter((_, i) => bits & 1 << i);
    const sql = `insert into case_store.cases (${['actor_key', 'expires_at', ...set.map(s => s[0])]}) values (${[`'${A}'`, "now() + interval '1 hour'", ...set.map(s => s[1])]})`;
    await undone(admin, () => bits % 15 ? denied(admin.query(sql), '23514') : admin.query(sql));
  }
  await undone(admin, () => denied(admin.query("insert into case_store.cases (actor_key, expires_at, pending_kind, pending_revision, pending_payload, pending_created_at) values ('1', now() + interval '1 hour', 'product', 1, '{}', now())"), '23514'));
});

test('S2-T-I08 a receipt without its case fails at COMMIT, not at the statement', async () => {
  await runtime.query('begin');
  await runtime.query("select set_config('clinova.actor', $1, true)", [A]);
  assert.equal((await claim((s, p) => runtime.query(s, p), A, 50, randomUUID())).rowCount, 1);
  await denied(runtime.query('commit'), '23503');
  assert.equal((await one('select count(*)::int n from case_store.case_events where update_id = 50')).n, 0);
});

test('S2-T-I10, I11, I12 receipts, audit words and expiry are limited by the database', async () => {
  await asActor(A, q => claim(q, A, 60, main));
  const receipt = payload => asActor(A, q => complete(q, A, 60, 'invalid_input', payload, null));
  for (const key of ['confirmation_token', 'weight', 'renal', 'text']) await denied(receipt({ status: 'invalid_input', [key]: 'x' }), '23514');
  await denied(asActor(A, q => complete(q, A, 60, 'made_up', {}, null)), '23514');
  await receipt({ status: 'invalid_input' });
  const kinds = ['case_created', 'message_staged', 'message_confirmed', 'message_rejected', 'resolution_staged', 'resolution_confirmed', 'reconciliation_confirmed', 'product_updated',
    'expiry_refused', 'ownership_denied', 'confirmation_rejected', 'pending_cancelled', 'revision_conflict', 'event_conflict', 'snapshot_written', 'retention_purge'];
  await undone(admin, async () => {
    for (const k of kinds) await audit((s, p) => admin.query(s, p), A, null, 1, 0, 0, k, 'applied');
    for (const o of ['applied', 'rejected', 'denied', 'conflict', 'expired', 'purged']) await audit((s, p) => admin.query(s, p), A, null, 1, 0, 0, 'case_created', o);
  });
  await denied(asActor(A, q => audit(q, A, null, 1, 0, 0, 'made_up', 'applied')), '23514');
  await denied(asActor(A, q => audit(q, A, null, 1, 0, 0, 'case_created', 'made_up')), '23514');
  await denied(asActor(A, q => newCase(q, A, randomUUID(), 25 * 3600)), '23514');
  await denied(asActor(A, q => newCase(q, A, randomUUID(), 0)), '23514');
  await undone(admin, () => newCase((s, p) => admin.query(s, p), A, randomUUID(), 24 * 3600));
});

test('S2-T-I07 an expired case accepts a receipt and an audit row but no change', async () => {
  const id = (await asActor(A, q => newCase(q, A))).case_id;
  await backdate(id, '1 second');
  await asActor(A, async q => {
    assert.ok(await lock(q, id));
    await claim(q, A, 70, id);
    assert.equal((await stage(q, id, 0, 'observation', '{}')).rowCount, 0);
    await audit(q, A, id, 70, 0, 0, 'expiry_refused', 'expired', 'case_expired');
    await complete(q, A, 70, 'case_expired', { status: 'case_expired' }, null);
  });
  const c = await full(id);
  assert.deepEqual([c.revision, c.pending_kind], [0, null]);
});

// --- retention ---
const purge = async cutoff => {
  await operator.query('set role clinova_purge');
  try { return (await operator.query(`select * from case_store.purge_expired(${cutoff})`)).rows[0]; }
  finally { await operator.query('reset role'); }
};
const counts = async () => one(`select (select count(*)::int from case_store.cases) cases, (select count(*)::int from case_store.case_messages) messages,
  (select count(*)::int from case_store.case_events) events, (select count(*)::int from case_store.case_audit) audit,
  (select count(*)::int from case_store.denial_counters) counters, (select count(*)::int from case_store.retention_runs) runs`);

test('S2-T-R01 a missing or recent cutoff is refused and deletes nothing', async () => {
  await backdate(main, '40 days');
  const start = await counts();
  for (const cutoff of ['null', 'now()', "now() - interval '29 days'"]) await assert.rejects(purge(cutoff), /at least 30 days old/);
  assert.deepEqual(await counts(), start);
});

test('S2-T-R02, R04, R05, R06, R07 a purge removes exactly what is due and records it', async () => {
  await admin.query(`insert into case_store.case_audit (actor_key, change_kind, outcome, occurred_at, retain_until) values
    ('${A}', 'ownership_denied', 'denied', now() - interval '32 days', now() - interval '1 day')`);
  await admin.query(`insert into case_store.denial_counters values ('${A}', now() - interval '25 hours', 3), ('${A}', now() - interval '23 hours', 3)`);
  const start = await counts();
  const due = await one('select (select count(*)::int from case_store.case_messages where case_id = $1) m, (select count(*)::int from case_store.case_events where case_id = $1) e', [main]);
  assert.ok(due.m > 0 && due.e > 0);

  await operator.query('begin; set local role clinova_purge');
  await operator.query("select * from case_store.purge_expired(now() - interval '30 days')");
  await operator.query('rollback');
  assert.deepEqual(await counts(), start, 'a rolled-back purge leaves no trace');

  const result = await purge("now() - interval '30 days'");
  assert.deepEqual(result, { deleted_cases: 1, deleted_messages: due.m, deleted_events: due.e, deleted_audit_rows: 1, deleted_denial_counters: 1 });
  assert.deepEqual(await counts(), { cases: start.cases - 1, messages: start.messages - due.m, events: start.events - due.e, audit: start.audit, counters: start.counters - 1, runs: 1 });
  assert.equal(await full(main), undefined);
  assert.ok((await one('select count(*)::int n from case_store.case_audit where case_id = $1', [main])).n > 0, 'audit outlives the case');
  const run = await one('select * from case_store.retention_runs');
  assert.deepEqual([run.performed_by, run.outcome, run.deleted_cases, run.completed_at !== null], ['g2_operator', 'completed', 1, true]);
  const { rows } = await admin.query("select actor_key, outcome, case_id, retain_until = occurred_at + interval '1 year' as year from case_store.case_audit where change_kind = 'retention_purge'");
  assert.deepEqual(rows, [{ actor_key: 'system:retention', outcome: 'purged', case_id: null, year: true }]);
});

test('S2-T-R03 one call stops at 5,000 cases, and a locked case is skipped', async () => {
  await admin.query(`insert into case_store.cases (actor_key, created_at, expires_at) select '${B}', now() - interval '41 days', now() - interval '40 days' - n * interval '1 second' from generate_series(1, 5002) n`);
  await undone(admin, async () => {
    await admin.query('select 1 from case_store.cases where expires_at = (select max(expires_at) from case_store.cases where actor_key = $1) and actor_key = $1 for update', [B]);
    assert.equal((await purge("now() - interval '30 days'")).deleted_cases, 5000);
    assert.equal((await purge("now() - interval '30 days'")).deleted_cases, 1);
  });
  assert.equal((await purge("now() - interval '30 days'")).deleted_cases, 1);
  assert.equal((await purge("now() - interval '30 days'")).deleted_cases, 0);
});

test('G2 exit evidence', async () => {
  assert.deepEqual(await acl(), EXPECTED);
  if (!process.env.G2_EVIDENCE) return;
  mkdirSync(process.env.G2_EVIDENCE, { recursive: true });
  const psql = command => bin('psql', ['-X', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', DB, '-P', 'pager=off', '-c', command],
    { env: { ...cleanEnv, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8' }, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' }).replace(/\r\n/g, '\n');
  const parts = [['Server version', 'select version(), current_setting(\'server_version_num\') as server_version_num'],
    ['Every permission held by a role other than the owner', ACL.replace('aclexplode', 'pg_catalog.aclexplode')], ['Tables and sequences: \\dp', '\\dp case_store.*'],
    ['Function: \\df+', '\\df+ case_store.*'], ['Schema: \\dn+', '\\dn+ case_store'],
    ['Roles', "select rolname, rolcanlogin, rolinherit, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication from pg_roles where rolname like 'clinova%' order by 1"],
    ['Role membership (g2_operator is a test login)', "select roleid::regrole, member::regrole, inherit_option, set_option from pg_auth_members where roleid::regrole::text like 'clinova%' or member::regrole::text like 'clinova%'"],
    ['Row security', "select relname, relowner::regrole, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'case_store'::regnamespace and relkind = 'r' order by 1"]];
  writeFileSync(join(process.env.G2_EVIDENCE, 'catalog.txt'), parts.map(([title, sql]) => `== ${title} ==\n${psql(sql)}`).join('\n').replace(/[ \t]+$/gm, ''));
});
