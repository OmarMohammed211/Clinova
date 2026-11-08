import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { checkServerIdentity, createSecureContext } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { hasUnpairedSurrogate } from '../security/actor-assertion.js';

export class DatabaseConfigError extends Error {
  constructor(variable, rule) {
    super(`${variable}: ${rule}`);
    this.name = 'DatabaseConfigError';
    this.code = 'database_config_invalid';
  }
}
const fail = (variable, rule) => { throw new DatabaseConfigError(variable, rule); };
const exact = (pattern, value) => typeof value === 'string' && pattern.exec(value)?.[0] === value;
const identifier = value => exact(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/, value);
const loopbacks = new Set(['localhost', '127.0.0.1', '::1']);
const reservedRoles = new Set(['postgres', 'supabase_admin', 'service_role', 'authenticated', 'anon', 'authenticator', 'supabase_auth_admin', 'supabase_storage_admin']);

export function isValidDatabaseHost(host) {
  if (typeof host !== 'string' || !host.length || host.length > 253 || /\s|:\/\/|[@/?#\\\[\]%]/.test(host)) return false;
  if (isIP(host)) return true;
  if (/^[0-9.]+$/.test(host)) return false; // Do not allow abbreviated/ambiguous IPv4.
  return host.split('.').every(label => exact(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/, label));
}

export function readDatabaseConfig(env = process.env, { readCaFile = path => readFileSync(path) } = {}) {
  if (typeof readCaFile !== 'function') fail('CLINOVA_DB_SSL_CA_PATH', 'requires a CA file reader');
  for (const variable of ['CLINOVA_DB_URL', 'CLINOVA_DATABASE_URL', 'CLINOVA_DB_CONNECTION_STRING', 'DATABASE_URL', 'POSTGRES_URL', 'SUPABASE_DB_URL', 'PGCONNECTIONSTRING', 'PGOPTIONS', 'PGREPLICATION']) {
    if (env[variable] !== undefined) fail(variable, 'is not accepted in the safety runtime');
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') fail('NODE_TLS_REJECT_UNAUTHORIZED', 'must not disable certificate verification');
  const host = env.CLINOVA_DB_HOST;
  if (!isValidDatabaseHost(host)) fail('CLINOVA_DB_HOST', 'requires an explicit DNS hostname or IP literal');
  const database = env.CLINOVA_DB_NAME;
  if (!identifier(database)) fail('CLINOVA_DB_NAME', 'requires a database identifier');
  const expectedRole = env.CLINOVA_DB_EXPECTED_ROLE ?? 'clinova_runtime';
  if (!identifier(expectedRole)) fail('CLINOVA_DB_EXPECTED_ROLE', 'requires a role identifier');
  const user = env.CLINOVA_DB_USER;
  if (!identifier(user) || user !== expectedRole || reservedRoles.has(user.toLowerCase()) || /pharmacist/i.test(user)) fail('CLINOVA_DB_USER', 'requires the dedicated non-platform runtime role');

  const password = env.CLINOVA_DB_PASSWORD;
  const reused = Object.entries(env).some(([name, value]) =>
    (['CLINOVA_SAFETY_API_TOKEN', 'CLINOVA_ACTOR_ASSERTION_SECRET', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'].includes(name) ||
      /PHARMACIST.*PASSWORD|PASSWORD.*PHARMACIST|PUBLISHABLE.*KEY/i.test(name)) &&
    typeof value === 'string' && value.length > 0 && value === password);
  if (typeof password !== 'string' || Buffer.byteLength(password) < 24 || Buffer.byteLength(password) > 512 ||
      hasUnpairedSurrogate(password) || password.includes('\0') || /^\s*(?:sb_secret_|sb_publishable_|sbp_|Bearer\s)/i.test(password) ||
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(password) || /service_role/i.test(password) || reused) {
    fail('CLINOVA_DB_PASSWORD', 'requires an independent 24–512 byte database password, not an API or user credential');
  }
  const integer = (name, fallback, min, max) => {
    const raw = env[name] ?? String(fallback), value = Number(raw);
    if (!exact(/^[0-9]+$/, raw) || !Number.isSafeInteger(value) || value < min || value > max) fail(name, `requires a whole decimal integer from ${min} to ${max}`);
    return value;
  };
  const port = integer('CLINOVA_DB_PORT', 5432, 1, 65535);
  const poolMax = integer('CLINOVA_DB_POOL_MAX', 5, 1, 20);
  const connectTimeoutMs = integer('CLINOVA_DB_CONNECT_TIMEOUT_MS', 5000, 1000, 30000);
  const statementTimeoutMs = integer('CLINOVA_DB_STATEMENT_TIMEOUT_MS', 5000, 100, 10000);
  if (statementTimeoutMs >= 8000) fail('CLINOVA_DB_STATEMENT_TIMEOUT_MS', 'must be below the 8000 ms service dependency budget');
  const idleTimeoutMs = integer('CLINOVA_DB_IDLE_TIMEOUT_MS', 30000, 1000, 300000);
  const idleInTransactionTimeoutMs = integer('CLINOVA_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS', 10000, 1000, 60000);
  const lockTimeoutMs = integer('CLINOVA_DB_LOCK_TIMEOUT_MS', 2000, 100, 10000);
  const sslMode = env.CLINOVA_DB_SSL_MODE ?? 'verify-full';
  if (!['verify-full', 'disable'].includes(sslMode) || (sslMode === 'disable' && !loopbacks.has(host))) fail('CLINOVA_DB_SSL_MODE', 'requires verify-full, or explicit disable for a loopback host only');
  const caPath = env.CLINOVA_DB_SSL_CA_PATH;
  let ca;
  if (caPath !== undefined && caPath !== '') {
    if (sslMode === 'disable' || typeof caPath !== 'string' || !caPath.trim() || caPath.includes('\0')) fail('CLINOVA_DB_SSL_CA_PATH', 'requires a PEM CA file with verified TLS');
    try {
      const material = readCaFile(caPath);
      if (!(typeof material === 'string' || Buffer.isBuffer(material)) || Buffer.byteLength(material) > 1048576) throw new Error();
      ca = material.toString();
      const certificates = ca.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
      if (!certificates?.length || ca.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '').trim()) throw new Error();
      for (const pem of certificates) if (!new X509Certificate(pem).ca) throw new Error();
      createSecureContext({ ca });
    } catch { fail('CLINOVA_DB_SSL_CA_PATH', 'must be a readable valid PEM CA bundle'); }
  }
  const ssl = sslMode === 'disable' ? false : Object.freeze({
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
    ...(isIP(host) ? {} : { servername: host }),
    checkServerIdentity: (_servername, certificate) => checkServerIdentity(host, certificate),
  });
  const config = { host, port, database, user, expectedRole, sslMode, ssl, poolMax, connectTimeoutMs, statementTimeoutMs, idleTimeoutMs, idleInTransactionTimeoutMs, lockTimeoutMs };
  // Avoid accidental diagnostic serialization. The factory copies it explicitly.
  Object.defineProperty(config, 'password', { value: password });
  return Object.freeze(config);
}
