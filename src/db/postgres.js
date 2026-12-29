import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { isCanonicalActor } from '../security/actor-assertion.js';

const actorScope = new AsyncLocalStorage();
class DatabaseError extends Error {
  constructor(code) { super('Database operation unavailable'); this.name = 'DatabaseError'; this.code = code; }
}
const error = code => new DatabaseError(code);
const sqlState = value => typeof value?.code === 'string' && /^[0-9A-Z]{5}$/.test(value.code) ? value.code : null;
function classification(value) {
  if (value instanceof DatabaseError) return value.code;
  const state = sqlState(value);
  if (state?.startsWith('28')) return 'database_authentication';
  if (state === '42501') return 'database_permission';
  if (state === '57014' || state === '55P03') return 'database_timeout';
  return 'database_unavailable';
}
function uncertainQuery(value) {
  const state = sqlState(value);
  // A pg local query timeout has no SQLSTATE. Do not inspect driver messages.
  return !state || state.startsWith('08') || ['57P01', '57P02', '57P03', '25P03'].includes(state);
}

const ROLE_SQL = `
WITH RECURSIVE memberships(roleid) AS (
  SELECT m.roleid FROM pg_catalog.pg_auth_members m
    JOIN pg_catalog.pg_roles r ON r.oid = m.member WHERE r.rolname = $1
  UNION
  SELECT m.roleid FROM pg_catalog.pg_auth_members m JOIN memberships p ON m.member = p.roleid
), app_schemas AS (
  SELECT oid FROM pg_catalog.pg_namespace
  WHERE nspname !~ '^pg_'
    AND nspname NOT IN ('information_schema', 'storage', 'extensions', 'vault', 'graphql', 'graphql_public', 'realtime', '_realtime', 'supabase_functions', 'pgbouncer')
)
SELECT session_user::text AS session_role, current_user::text AS current_role,
  r.rolcanlogin, r.rolinherit, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb, r.rolreplication,
  NOT EXISTS (SELECT 1 FROM memberships) AS membership_empty,
  pg_catalog.has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
  pg_catalog.has_schema_privilege(current_user, 'public', 'USAGE') AS can_use_schema,
  NOT pg_catalog.has_database_privilege(current_user, current_database(), 'CREATE,TEMPORARY') AS no_database_ddl,
  NOT EXISTS (SELECT 1 FROM app_schemas n WHERE pg_catalog.has_schema_privilege(current_user, n.oid, 'CREATE')) AS no_schema_ddl,
  NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d WHERE d.datdba = r.oid) AS owns_no_database,
  NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspowner = r.oid) AS owns_no_schema,
  NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN app_schemas n ON n.oid = c.relnamespace WHERE c.relowner = r.oid) AS owns_no_relation,
  NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN app_schemas n ON n.oid = p.pronamespace WHERE p.proowner = r.oid) AS owns_no_function,
  NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c JOIN app_schemas n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (
      pg_catalog.has_table_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR
      pg_catalog.has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
  ) AS no_relation_privileges,
  NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c JOIN app_schemas n ON n.oid = c.relnamespace
    WHERE CASE WHEN c.relkind = 'S' THEN pg_catalog.has_sequence_privilege(current_user, c.oid, 'USAGE,SELECT,UPDATE') ELSE false END
  ) AS no_sequence_privileges,
  COALESCE(pg_catalog.current_setting('clinova.actor', true), '') = '' AS no_session_actor
FROM pg_catalog.pg_roles r WHERE r.rolname = $1`;

const NAMESPACE_SQL = `SELECT n.oid IS NOT NULL AS namespace_present,
  pg_catalog.has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
  pg_catalog.has_schema_privilege(current_user, n.oid, 'USAGE') AS can_use_schema
FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'`;
const positiveRoleFlags = ['rolcanlogin', 'membership_empty', 'can_connect', 'can_use_schema', 'no_database_ddl', 'no_schema_ddl', 'owns_no_database', 'owns_no_schema', 'owns_no_relation', 'owns_no_function', 'no_relation_privileges', 'no_sequence_privileges', 'no_session_actor'];
const negativeRoleFlags = ['rolinherit', 'rolsuper', 'rolbypassrls', 'rolcreaterole', 'rolcreatedb', 'rolreplication'];

function singleRow(result) {
  if (result?.command !== 'SELECT' || !Array.isArray(result.rows) || result.rows.length !== 1 || !result.rows[0] || typeof result.rows[0] !== 'object') throw error('database_role_invalid');
  return result.rows[0];
}
async function assertRuntimeRole(query, expectedRole) {
  const row = singleRow(await query(ROLE_SQL, [expectedRole]));
  if (row.session_role !== expectedRole || row.current_role !== expectedRole ||
      positiveRoleFlags.some(name => row[name] !== true) || negativeRoleFlags.some(name => row[name] !== false)) throw error('database_role_invalid');
  const namespace = singleRow(await query(NAMESPACE_SQL));
  if (['namespace_present', 'can_connect', 'can_use_schema'].some(name => namespace[name] !== true)) throw error('database_role_invalid');
}

/** A connection foundation only. No pool or release capability escapes to callers.
 * Callbacks are trusted repository code, not an SQL firewall: no transaction or
 * session commands, security-definer/platform calls, external I/O or detached work.
 */
export function createPostgresDatabase(config, {
  poolFactory = options => new pg.Pool(options),
  clock = () => performance.now(),
  timers = { setTimeout, clearTimeout },
  operationTimeoutMs = 7000,
  rollbackReserveMs = Math.min(500, Math.floor(operationTimeoutMs / 4)),
  onEvent = () => {},
} = {}) {
  if (!config || typeof config.password !== 'string' || typeof poolFactory !== 'function' || typeof clock !== 'function' ||
      typeof timers?.setTimeout !== 'function' || typeof timers?.clearTimeout !== 'function' || typeof onEvent !== 'function' ||
      !Number.isInteger(operationTimeoutMs) || operationTimeoutMs < 4 || operationTimeoutMs > 7000 ||
      !Number.isInteger(rollbackReserveMs) || rollbackReserveMs < 1 || rollbackReserveMs >= operationTimeoutMs) throw error('database_config_invalid');
  const emit = (event, code) => { try { onEvent(event, code); } catch { /* Diagnostics cannot change cleanup. */ } };
  const pool = poolFactory({
    host: config.host, port: config.port, database: config.database, user: config.user, password: config.password,
    ssl: config.ssl, sslnegotiation: 'postgres', client_encoding: 'UTF8',
    // Nonempty explicit options prevent PGOPTIONS from becoming a driver fallback.
    options: '-c search_path=pg_catalog', application_name: 'clinova-safety-api',
    max: config.poolMax, min: 0, idleTimeoutMillis: config.idleTimeoutMs,
    connectionTimeoutMillis: Math.min(config.connectTimeoutMs, operationTimeoutMs - rollbackReserveMs),
    statement_timeout: config.statementTimeoutMs, query_timeout: config.statementTimeoutMs,
    lock_timeout: config.lockTimeoutMs, idle_in_transaction_session_timeout: config.idleInTransactionTimeoutMs,
    maxUses: 7500, allowExitOnIdle: false,
  });
  if (typeof pool?.connect !== 'function' || typeof pool?.end !== 'function' || typeof pool?.on !== 'function') throw error('database_config_invalid');
  pool.on('error', () => emit('database_idle_error', 'database_unavailable'));
  let closing = false, closePromise;
  const active = new Set();

  function operation() {
    const started = clock(), deadline = started + operationTimeoutMs, workDeadline = deadline - rollbackReserveMs;
    let client, released = false, finished = false, cancelled = false, cancelError;
    let destroy = false, scopeOpen = false, rejectCancellation, resolveCompletion;
    let beginAttempted = false, rollbackAttempted = false, primaryFailed = false;
    const pending = new Set();
    const cancellation = new Promise((_, reject) => { rejectCancellation = reject; });
    cancellation.catch(() => {});
    const completion = new Promise(resolve => { resolveCompletion = resolve; });
    const remaining = cleanup => (cleanup ? deadline : workDeadline) - clock();
    const onClientError = () => cancel('database_unavailable');

    function release() {
      if (!client || released) return;
      released = true;
      client.removeListener?.('error', onClientError);
      try { client.release(destroy ? error('database_connection_discarded') : undefined); }
      catch { throw error('database_release_failed'); }
    }
    function cancel(code) {
      if (cancelled || finished) return;
      cancelled = true; destroy = true; scopeOpen = false;
      cancelError = error(code);
      try { release(); } catch { /* Preserve the cancellation, never driver text. */ }
      rejectCancellation(cancelError);
    }
    async function wait(action, { cleanup = false, ceiling = Infinity } = {}) {
      if (cancelled) throw cancelError;
      const ms = Math.floor(Math.min(remaining(cleanup), ceiling));
      if (ms <= 0) { cancel('database_timeout'); throw cancelError; }
      // Install the timer before invoking the driver, so local query timeouts
      // always revoke the scope and dispose of the client, not just win a race.
      const timer = timers.setTimeout(() => cancel('database_timeout'), ms);
      try {
        const result = await Promise.race([cancellation, Promise.resolve().then(() => {
          if (cancelled) throw cancelError;
          return action(ms);
        })]);
        if (remaining(cleanup) <= 0) { cancel('database_timeout'); throw cancelError; }
        return result;
      } finally { timers.clearTimeout(timer); }
    }
    async function acquire() {
      await wait(() => Promise.resolve(pool.connect()).then(acquired => {
        if (cancelled || finished) {
          // The checkout cannot be cancelled in pg. Never use a late client.
          try { acquired.release(error('database_connection_discarded')); } catch { /* Fixed diagnostics only. */ }
          return;
        }
        client = acquired;
        client.on?.('error', onClientError);
      }), { ceiling: config.connectTimeoutMs });
    }
    async function query(text, values = [], cleanup = false) {
      if (!client || released || cancelled) throw cancelError ?? error('database_scope_closed');
      try {
        const result = await wait(ms => client.query({ text, values, query_timeout: Math.max(1, Math.min(config.statementTimeoutMs, ms)) }),
          { cleanup, ceiling: cleanup ? rollbackReserveMs : config.statementTimeoutMs });
        if (!result || Array.isArray(result) || typeof result.command !== 'string') throw error('database_query_failed');
        return result;
      } catch (cause) { if (uncertainQuery(cause)) destroy = true; throw cause; }
    }
    async function rollback() {
      rollbackAttempted = true;
      try {
        if ((await query('ROLLBACK', [], true)).command !== 'ROLLBACK') throw error('database_transaction_failed');
      } catch (cause) { destroy = true; throw cause; }
    }
    const scoped = Object.freeze({
      query(text, values = []) {
        if (!scopeOpen || cancelled || finished) return Promise.reject(error('database_scope_closed'));
        if (typeof text !== 'string' || !text.trim() || !Array.isArray(values)) return Promise.reject(error('database_query_invalid'));
        const result = query(text, values);
        pending.add(result);
        // Observe even a caller's detached rejection, but never allow detached
        // work to survive scope completion or commit.
        result.then(() => pending.delete(result), () => pending.delete(result));
        return result;
      },
    });
    const op = {
      completion, cancel,
      async run(actor, fn, readOnly) {
        try {
          await acquire();
          beginAttempted = true;
          try {
            if ((await query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN')).command !== 'BEGIN') throw error('database_transaction_failed');
          } catch (cause) { destroy = true; throw cause; }
          if (!readOnly) await query("SELECT pg_catalog.set_config('clinova.actor', $1, true)", [actor]);
          await query(`SELECT pg_catalog.set_config('statement_timeout', $1, true),
            pg_catalog.set_config('lock_timeout', $2, true),
            pg_catalog.set_config('idle_in_transaction_session_timeout', $3, true)`,
          [config.statementTimeoutMs, config.lockTimeoutMs, config.idleInTransactionTimeoutMs].map(value => `${Math.max(1, Math.floor(Math.min(value, remaining(false))))}ms`));
          if (readOnly) {
            await assertRuntimeRole(query, config.expectedRole);
            await rollback();
            return true;
          }
          scopeOpen = true;
          let result;
          try { result = await wait(() => actorScope.run(op, () => fn(scoped))); }
          finally { scopeOpen = false; }
          if (pending.size) { destroy = true; throw error('database_pending_query'); }
          // Once COMMIT is attempted, failures are irreversibly uncertain even
          // if a subsequent rollback succeeds. Never retry an unknown outcome.
          if (destroy) throw error('database_query_failed');
          try {
            if ((await query('COMMIT')).command !== 'COMMIT') throw error('database_transaction_failed');
          } catch (cause) { destroy = true; throw cause; }
          return result;
        } catch (primary) {
          primaryFailed = true;
          scopeOpen = false;
          if (pending.size) { destroy = true; cancel('database_pending_query'); }
          if (client && !released && beginAttempted && !rollbackAttempted && !pending.size && !cancelled) {
            try { await rollback(); } catch { /* Keep the primary error and destroy flag. */ }
          }
          throw primary;
        } finally {
          scopeOpen = false;
          finished = true;
          try { release(); }
          catch (cause) { if (!primaryFailed) throw cause; }
          finally { active.delete(op); resolveCompletion(); }
        }
      },
    };
    active.add(op);
    return op;
  }

  return Object.freeze({
    async checkReadiness() {
      if (closing || actorScope.getStore()) return false;
      try { return await operation().run(null, null, true) === true && !closing; }
      catch (cause) { emit('database_readiness_failed', classification(cause)); return false; }
    },
    async withActor(actor, fn) {
      if (!isCanonicalActor(actor) || typeof fn !== 'function') throw error('database_actor_invalid');
      if (closing) throw error('database_closed');
      if (actorScope.getStore()) throw error('database_nested_transaction');
      return operation().run(actor, fn, false);
    },
    close() {
      if (closePromise) return closePromise;
      closing = true;
      const outstanding = [...active];
      for (const op of outstanding) op.cancel('database_closed');
      closePromise = (async () => {
        await Promise.allSettled(outstanding.map(op => op.completion));
        let timer;
        try {
          await Promise.race([
            Promise.resolve().then(() => pool.end()),
            new Promise((_, reject) => { timer = timers.setTimeout(() => reject(error('database_close_timeout')), operationTimeoutMs); }),
          ]);
        } catch { throw error('database_close_failed'); }
        finally { timers.clearTimeout(timer); }
      })();
      return closePromise;
    },
  });
}
