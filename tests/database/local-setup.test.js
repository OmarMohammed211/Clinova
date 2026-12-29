import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { buildSetup } from '../../db/local/build.mjs';
import { createPostgresDatabase } from '../../src/db/postgres.js';

const read = name => readFileSync(new URL(`../../db/local/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// PGlite cannot create a second database, so tests rename the target in the SQL.
const local = sql => sql.replaceAll('clinova_dev', 'postgres');
const fresh = async t => { const db = await PGlite.create({ extensions: { pgcrypto } }); t.after(() => db.close()); return db; };
const verify = async db => {
  const notices = [];
  try { await db.exec(local(read('verify.sql')), { onNotice: n => notices.push(n.message) }); }
  // PGlite keeps the switched login after a failed transaction; real PostgreSQL restores it.
  catch (cause) { await db.exec('rollback; set session authorization postgres'); throw cause; }
  return notices;
};

test('LOCAL-01 generated setup matches its sources and drops exactly one pgvector line', () => {
  assert.equal(read('setup.sql'), buildSetup());
  assert.doesNotMatch(buildSetup(), /create extension if not exists vector/);
  assert.throws(() => buildSetup(() => 'select 1;'), /exactly one pgvector/);
  assert.doesNotMatch(buildSetup() + read('verify.sql'), /password\s+'/i);
});

test('LOCAL-02 setup refuses another database, a second run and unsafe existing roles, changing nothing', async t => {
  const db = await fresh(t);
  const refused = async (sql, pattern) => { await assert.rejects(db.exec(sql), pattern); await db.exec('rollback'); };
  await refused(read('setup.sql'), /only runs in a database named clinova_dev/);
  assert.equal((await db.query("select to_regrole('clinova_runtime') as r")).rows[0].r, null);
  for (const unsafe of ['authenticated login', 'service_role bypassrls', 'clinova_runtime login noinherit createdb', 'clinova_runtime login inherit']) {
    await db.exec(`create role ${unsafe}`);
    await refused(local(read('setup.sql')), /already exists with unexpected rights/);
    assert.equal((await db.query("select to_regnamespace('auth') as n")).rows[0].n, null);
    await db.exec(`drop role ${unsafe.split(' ')[0]}`);
  }
  await db.exec(local(read('setup.sql')));
  await refused(local(read('setup.sql')), /already run/);
});

test('LOCAL-03 access checks pass, leave nothing behind, and detect each weakened rule', async t => {
  const db = await fresh(t);
  await db.exec(local(read('setup.sql')));
  assert.ok((await verify(db)).includes('PASS: Clinova access checks'));
  assert.equal((await db.query("select count(*)::int as n from pg_roles where rolname like 'clinova_verify%'")).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int as n from public.clinical_drugs')).rows[0].n, 0);
  const weakened = [
    ['grant select on auth.users to clinova_runtime', 'revoke select on auth.users from clinova_runtime', /clinova_runtime may SELECT on auth.users/],
    ['grant select on public.clinical_drugs to clinova_runtime', 'revoke select on public.clinical_drugs from clinova_runtime', /clinova_runtime may SELECT on public.clinical_drugs/],
    ['grant authenticated to clinova_runtime', 'revoke authenticated from clinova_runtime', /role clinova_runtime is a member of authenticated/],
    ['grant temporary on database postgres to public', 'revoke temporary on database postgres from public', /PUBLIC still has rights/],
    ['grant select on auth.users to authenticated', 'revoke select on auth.users from authenticated', /authenticated may SELECT on auth.users/],
    ['grant update (verification_status) on public.clinical_drugs to authenticated', 'revoke update (verification_status) on public.clinical_drugs from authenticated', /may UPDATE on public.clinical_drugs column verification_status/],
    ["insert into auth.users(login_name) values ('nobody')", "delete from auth.users where login_name='nobody'", /missing or unsafe login for: nobody/],
    ["create role boss login superuser in role authenticated; insert into auth.users(login_name) values ('boss')", "delete from auth.users where login_name='boss'; drop role boss", /unsafe login for: boss/],
    ["create or replace function auth.uid() returns uuid language sql stable security definer set search_path=pg_catalog as $$ select id from auth.users where login_name = coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), session_user) $$",
      "create or replace function auth.uid() returns uuid language sql stable security definer set search_path=pg_catalog as $$ select id from auth.users where login_name = session_user $$", /function auth.uid\(\) owner/],
  ];
  // Found by review: the behaviour checks alone passed with these rules broken.
  const changed = /access rules changed since setup/;
  weakened.push(
    ['alter table public.clinova_roles disable row level security', 'alter table public.clinova_roles enable row level security', changed],
    ['alter table public.clinical_audit_log disable row level security', 'alter table public.clinical_audit_log enable row level security', changed],
    ['alter table public.clinical_drugs disable trigger b_guard_drug', 'alter table public.clinical_drugs enable trigger b_guard_drug', changed],
    ['grant delete on public.clinical_drugs to authenticated', 'revoke delete on public.clinical_drugs from authenticated', changed],
    ['create policy extra on public.clinical_drugs for select to authenticated using (true)', 'drop policy extra on public.clinical_drugs', changed],
  );
  for (const [weaken, restore, message] of weakened) {
    await db.exec(weaken);
    await assert.rejects(verify(db), message, weaken);
    await db.exec(restore);
  }
  assert.ok((await verify(db)).includes('PASS: Clinova access checks'));
});

test('LOCAL-05 a login name PostgreSQL would never match is refused', async t => {
  const db = await fresh(t);
  await db.exec(local(read('setup.sql')));
  await assert.rejects(db.exec("insert into auth.users(login_name) values ('Sara')"), /check constraint/);
});

test('LOCAL-04 the safety API readiness query accepts clinova_runtime and rejects each extra permission', async t => {
  const db = await fresh(t);
  await db.exec(local(read('setup.sql')));
  const client = {
    async query({ text, values }) {
      const result = await db.query(text, values);
      return { command: text.trim().split(/\s+/)[0].toUpperCase().replace('WITH', 'SELECT'), rows: result.rows };
    },
    release() {},
  };
  const config = { password: 'synthetic', expectedRole: 'clinova_runtime', connectTimeoutMs: 5000, statementTimeoutMs: 5000, lockTimeoutMs: 2000, idleInTransactionTimeoutMs: 10000 };
  const database = createPostgresDatabase(config, { poolFactory: () => ({ connect: async () => client, end: async () => {}, on() {} }) });
  const ready = async () => { await db.exec('set session authorization clinova_runtime'); try { return await database.checkReadiness(); } finally { await db.exec('set session authorization postgres'); } };
  assert.equal(await ready(), true);
  await db.exec('create sequence public.probe_seq; create table public.probe (a int); create schema probe; create table probe.t (a int)');
  assert.equal(await ready(), true, 'objects without grants');
  // Each entry isolates one part of the readiness query, so removing that part fails here.
  for (const [grant, undo] of [
    ['grant select on public.clinical_drugs to clinova_runtime', 'revoke select on public.clinical_drugs from clinova_runtime'],
    ['grant truncate on public.probe to public', 'revoke truncate on public.probe from public'],
    ['grant maintain on public.probe to clinova_runtime', 'revoke maintain on public.probe from clinova_runtime'],
    ['grant select (a) on public.probe to clinova_runtime', 'revoke select (a) on public.probe from clinova_runtime'],
    ['grant select (a) on probe.t to clinova_runtime', 'revoke select (a) on probe.t from clinova_runtime'],
    ['grant usage on sequence public.probe_seq to clinova_runtime', 'revoke usage on sequence public.probe_seq from clinova_runtime'],
    ['grant authenticated to clinova_runtime', 'revoke authenticated from clinova_runtime'],
    ['grant create on schema public to clinova_runtime', 'revoke create on schema public from clinova_runtime'],
    ['grant create on schema auth to clinova_runtime', 'revoke create on schema auth from clinova_runtime'],
    ['grant temporary on database postgres to public', 'revoke temporary on database postgres from public'],
    // Ownership alone: the owner's own table privileges are removed.
    ['alter table public.probe owner to clinova_runtime; revoke all on public.probe from clinova_runtime', 'alter table public.probe owner to postgres'],
    ['grant select on auth.users to clinova_runtime', 'revoke select on auth.users from clinova_runtime'],
    ['grant update on auth.users to clinova_runtime', 'revoke update on auth.users from clinova_runtime'],
  ]) {
    await db.exec(grant);
    assert.equal(await ready(), false, grant);
    await db.exec(undo);
    assert.equal(await ready(), true, undo);
  }
});
