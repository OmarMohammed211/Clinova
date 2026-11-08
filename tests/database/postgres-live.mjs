// EXPLICIT ONLY: npm run test:postgres. No migrations, grants, resets, management
// credentials or cloud targets. This file deliberately does not match *.test.js.
import test from 'node:test';
import pg from 'pg';
import { readDatabaseConfig } from '../../src/db/config.js';
import { createPostgresDatabase } from '../../src/db/postgres.js';
import { createSafetyRuntime } from '../../src/api/runtime.js';
import { createSafetyServer } from '../../src/api/server.js';
import { PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN, requestFor } from '../fixtures/actor-assertions.js';

const requireTrue = (value, code) => { if (value !== true) throw new Error(code); };
const quote = identifier => '"' + identifier.replaceAll('"', '""') + '"';
const cleanActor = value => value === null || value === '';
const actorQuery = `SELECT pg_catalog.pg_backend_pid() AS pid,
  pg_catalog.current_setting('clinova.actor', true) AS actor,
  session_user::text AS session_role, current_user::text AS current_role`;

test('PG-LIVE local runtime authority, transaction isolation, cleanup, recycling and composed safety runtime', async t => {
  let config;
  try {
    config = readDatabaseConfig(process.env);
    requireTrue(['127.0.0.1', 'localhost', '::1'].includes(config.host), 'postgres_live_loopback_required');
  } catch { throw new Error('postgres_live_protected_local_configuration_required'); }
  const env = { ...process.env, CLINOVA_DB_POOL_MAX: '1', CLINOVA_DB_STATEMENT_TIMEOUT_MS: '500', CLINOVA_DB_LOCK_TIMEOUT_MS: '100' };
  config = readDatabaseConfig(env);
  let pool, options, database;
  try {
    database = createPostgresDatabase(config, {
      operationTimeoutMs: 1500, rollbackReserveMs: 100,
      poolFactory: settings => { options = settings; pool = new pg.Pool(settings); return pool; },
    });
    requireTrue(await database.checkReadiness(), 'postgres_live_foundation_not_ready');
    t.diagnostic('runtime_role_policy_verified; local target only; no case persistence');
    const raw = async fn => {
      const client = await pool.connect(); let discard = false;
      try { return await fn(client); }
      catch (cause) { discard = true; throw cause; }
      finally { client.release(discard ? new Error('synthetic test client discarded') : undefined); }
    };
    const outside = () => raw(async client => (await client.query(actorQuery)).rows[0]);
    const initial = await outside();
    requireTrue(cleanActor(initial.actor) && initial.session_role === config.expectedRole && initial.current_role === config.expectedRole, 'postgres_live_identity_or_actor_failed');
    const versions = await raw(async client => (await client.query('SHOW server_version_num')).rows[0]);
    requireTrue(/^[0-9]+$/.test(versions.server_version_num), 'postgres_live_version_unavailable');
    t.diagnostic('postgres_server_version_num=' + versions.server_version_num);

    await database.withActor('111', async client => {
      const row = (await client.query(actorQuery)).rows[0];
      requireTrue(row.actor === '111' && row.pid === initial.pid, 'postgres_live_actor_111_failed');
      const bound = (await client.query('SELECT $1::text AS bound_actor', ['111'])).rows[0];
      requireTrue(bound.bound_actor === '111', 'postgres_live_parameter_binding_failed');
      const timeouts = (await client.query(`SELECT
        pg_catalog.current_setting('statement_timeout') AS statement_timeout,
        pg_catalog.current_setting('lock_timeout') AS lock_timeout,
        pg_catalog.current_setting('idle_in_transaction_session_timeout') AS idle_timeout`)).rows[0];
      requireTrue(timeouts.statement_timeout === '500ms' && timeouts.lock_timeout === '100ms' && timeouts.idle_timeout !== '0', 'postgres_live_local_timeouts_failed');
    });
    let after = await outside();
    requireTrue(cleanActor(after.actor) && after.pid === initial.pid, 'postgres_live_commit_actor_cleanup_failed');
    const deliberate = new Error('synthetic rollback'); let rolledBack = false;
    try {
      await database.withActor('222', async client => {
        requireTrue((await client.query(actorQuery)).rows[0].actor === '222', 'postgres_live_actor_222_failed');
        throw deliberate;
      });
    } catch (cause) { rolledBack = cause === deliberate; }
    requireTrue(rolledBack, 'postgres_live_callback_rollback_failed');
    after = await outside(); requireTrue(cleanActor(after.actor) && after.pid === initial.pid, 'postgres_live_rollback_actor_cleanup_failed');

    let sqlError = false;
    try { await database.withActor('111', client => client.query('SELECT 1 / 0')); }
    catch (cause) { sqlError = cause.code === '22012'; }
    requireTrue(sqlError, 'postgres_live_sql_error_required');
    after = await outside(); requireTrue(cleanActor(after.actor) && after.pid === initial.pid, 'postgres_live_sql_error_cleanup_failed');

    // Test-only raw seam verifies an actual server statement timeout separately
    // from the foundation's shorter local/total deadlines. Never a runtime API.
    await raw(async client => {
      let begun = false;
      try {
        await client.query('BEGIN READ ONLY'); begun = true;
        await client.query("SELECT pg_catalog.set_config('statement_timeout', $1, true)", ['50ms']);
        let timeout = false;
        try { await client.query({ text: 'SELECT pg_catalog.pg_sleep(1)', query_timeout: 1000 }); }
        catch (cause) { timeout = cause.code === '57014'; }
        requireTrue(timeout, 'postgres_live_server_timeout_required');
      } finally { if (begun) await client.query('ROLLBACK'); }
    });
    let boundedTimeout = false;
    try { await database.withActor('111', client => client.query('SELECT pg_catalog.pg_sleep(3)')); }
    catch (cause) { boundedTimeout = cause.code === 'database_timeout' || cause.code === '57014'; }
    requireTrue(boundedTimeout, 'postgres_live_bounded_query_required');
    requireTrue(await database.checkReadiness(), 'postgres_live_timeout_recovery_failed');
    requireTrue(cleanActor((await outside()).actor), 'postgres_live_timeout_actor_cleanup_failed');

    const held = await pool.connect();
    try { requireTrue(await database.checkReadiness() === false, 'postgres_live_saturation_must_fail'); }
    finally { held.release(); }
    requireTrue(await database.checkReadiness(), 'postgres_live_saturation_recovery_failed');

    const denial = async sql => raw(async client => {
      let denied = false, begun = false;
      try {
        await client.query('BEGIN'); begun = true;
        try { await client.query(sql); } catch (cause) { denied = cause.code === '42501'; }
      } finally { if (begun) await client.query('ROLLBACK'); }
      // An unexpected success is always rolled back, never committed.
      requireTrue(denied, 'postgres_live_authority_denial_failed');
    });
    await denial('CREATE TABLE public.clinova_stage1_ddl_probe (synthetic integer)');
    await denial('CREATE TEMP TABLE clinova_stage1_temp_probe (synthetic integer)');
    const relation = await raw(async client => (await client.query(`SELECT n.nspname, c.relname, a.attname
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname, a.attnum LIMIT 1`)).rows[0]);
    requireTrue(Boolean(relation), 'postgres_live_existing_application_relation_required');
    const table = `${quote(relation.nspname)}.${quote(relation.relname)}`, column = quote(relation.attname);
    await denial(`SELECT 1 FROM ${table} LIMIT 0`);
    await denial(`INSERT INTO ${table} (${column}) SELECT ${column} FROM ${table} WHERE false`);
    await denial(`UPDATE ${table} SET ${column} = ${column} WHERE false`);
    await denial(`DELETE FROM ${table} WHERE false`);
    await denial(`TRUNCATE TABLE ${table}`);
    requireTrue(await database.checkReadiness(), 'postgres_live_denial_recovery_failed');

    const recycled = new pg.Pool({ ...options, maxUses: 3, max: 1 });
    const distinct = new Set(); let connects = 0;
    recycled.on('error', () => {});
    recycled.on('connect', client => { connects++; distinct.add(client.processID); });
    try {
      for (let i = 0; i < 5; i++) {
        const client = await recycled.connect(); let discard = false;
        try { await client.query('BEGIN READ ONLY'); await client.query('SELECT 1'); await client.query('ROLLBACK'); }
        catch (cause) { discard = true; throw cause; }
        finally { client.release(discard ? new Error('synthetic recycling probe failed') : undefined); }
      }
      requireTrue(connects === 2 && distinct.size === 2, 'postgres_live_max_uses_recycling_blocker');
    } finally { await recycled.end(); }

    const runtime = createSafetyRuntime({ env: { ...env, CLINOVA_SAFETY_API_TOKEN: PUBLIC_TEST_TOKEN, CLINOVA_ACTOR_ASSERTION_SECRET: PUBLIC_TEST_KEY, CLINOVA_SAFETY_ALLOWED_USER_IDS: '111', CLINOVA_SAFETY_API_HOST: '127.0.0.1' },
      serverFactory: settings => { const server = createSafetyServer(settings), listen = server.listen.bind(server); server.listen = (_port, host, done) => listen(0, host, done); return server; },
    });
    try {
      const address = await runtime.start(), base = `http://127.0.0.1:${address.port}`;
      const send = (id, text) => fetch(base + '/v1/workflow/events', requestFor({ actor: { user_id: '111', chat_id: '111' }, message: { id, text } }, { timestamp: String(Math.floor(Date.now() / 1000)) }));
      const created = await send('1', '/case_new'), body = await created.json();
      requireTrue(created.status === 200 && body.status === 'case_created', 'postgres_live_composed_creation_failed');
      const checked = await send('2', `/case ${body.case_id} check`);
      requireTrue(checked.status === 200 && (await checked.json()).status === 'case_incomplete', 'postgres_live_composed_status_failed');
    } finally { await runtime.close(); }
    t.diagnostic('local_sql_cleanup_recycling_and_signed_runtime_verified; cases and replay remain process-local');
  } catch (cause) {
    // Driver text, identifiers, credentials and SQL parameters never enter TAP.
    const code = typeof cause?.message === 'string' && /^postgres_live_[a-z_]+$/.test(cause.message) ? cause.message : 'postgres_live_verification_failed';
    throw new Error(code);
  } finally {
    if (database) {
      try { await database.close(); } catch { throw new Error('postgres_live_cleanup_failed'); }
    }
  }
});
