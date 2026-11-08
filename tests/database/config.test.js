import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseConfigError, readDatabaseConfig } from '../../src/db/config.js';
import { syntheticEnv, PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN } from '../fixtures/actor-assertions.js';

function denied(overrides, reader) {
  assert.throws(() => readDatabaseConfig(syntheticEnv(overrides), reader), cause => {
    assert.equal(cause instanceof DatabaseConfigError, true);
    for (const value of Object.values(overrides)) if (typeof value === 'string' && value.length > 15) assert.equal(String(cause).includes(value), false, 'configuration errors contain rules, never rejected values');
    return true;
  });
}

test('DB-CONFIG-01 complete explicit identity, defaults and isolated ambient pg credentials', () => {
  const config = readDatabaseConfig(syntheticEnv({ PGHOST: 'wrong.test', PGUSER: 'postgres', PGPASSWORD: PUBLIC_TEST_TOKEN, PGDATABASE: 'wrong', PGSSLMODE: 'no-verify' }));
  assert.equal(config.host, '127.0.0.1'); assert.equal(config.user, 'clinova_runtime'); assert.equal(config.database, 'postgres');
  assert.equal(config.password === syntheticEnv().CLINOVA_DB_PASSWORD, true, 'explicit password');
  assert.equal(JSON.stringify(config).includes(config.password), false, 'password not diagnostically enumerable');
  assert.deepEqual([config.port, config.poolMax, config.connectTimeoutMs, config.statementTimeoutMs, config.idleTimeoutMs, config.idleInTransactionTimeoutMs, config.lockTimeoutMs], [5432, 5, 5000, 5000, 30000, 10000, 2000]);
  for (const name of ['CLINOVA_DB_HOST', 'CLINOVA_DB_NAME', 'CLINOVA_DB_USER', 'CLINOVA_DB_PASSWORD']) {
    denied({ [name]: undefined }); denied({ [name]: '' });
  }
  const verified = readDatabaseConfig(syntheticEnv({ CLINOVA_DB_SSL_MODE: undefined }));
  assert.equal(verified.sslMode, 'verify-full'); assert.equal(verified.ssl.rejectUnauthorized, true);
  assert.equal(typeof verified.ssl.checkServerIdentity, 'function'); assert.equal(verified.ssl.servername, undefined);
});

test('DB-CONFIG-02 numeric ranges, decimal grammar and service budget', () => {
  const ranges = [
    ['CLINOVA_DB_PORT', 1, 65535], ['CLINOVA_DB_POOL_MAX', 1, 20], ['CLINOVA_DB_CONNECT_TIMEOUT_MS', 1000, 30000],
    ['CLINOVA_DB_STATEMENT_TIMEOUT_MS', 100, 7999], ['CLINOVA_DB_IDLE_TIMEOUT_MS', 1000, 300000],
    ['CLINOVA_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS', 1000, 60000], ['CLINOVA_DB_LOCK_TIMEOUT_MS', 100, 10000],
  ];
  for (const [name, min, max] of ranges) {
    for (const raw of [String(min), String(max)]) assert.doesNotThrow(() => readDatabaseConfig(syntheticEnv({ [name]: raw })));
    for (const raw of [String(min - 1), String(max + 1), '', '1.5', '1e3', '1000ms', ' 1000', '1000\n', 1000]) denied({ [name]: raw });
  }
  denied({ CLINOVA_DB_STATEMENT_TIMEOUT_MS: '8000' }); denied({ CLINOVA_DB_STATEMENT_TIMEOUT_MS: '10000' });
});

test('DB-CONFIG-03 platform/pharmacist roles, key shapes and configured reuse are rejected', () => {
  for (const role of ['postgres', 'POSTGRES', 'supabase_admin', 'service_role', 'authenticated', 'anon', 'authenticator', 'supabase_auth_admin', 'supabase_storage_admin', 'runtime_pharmacist', 'PHARMACIST_runtime', 'user@example.test', 'bad-role', 'x'.repeat(64)]) denied({ CLINOVA_DB_USER: role, CLINOVA_DB_EXPECTED_ROLE: role });
  denied({ CLINOVA_DB_EXPECTED_ROLE: 'other_runtime' });
  for (const password of ['short', 'x'.repeat(513), 'sb_secret_' + 'x'.repeat(40), 'sb_publishable_' + 'x'.repeat(40), 'sbp_' + 'x'.repeat(40), 'Bearer ' + 'x'.repeat(40), 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.signature', 'x'.repeat(24) + 'service_role', PUBLIC_TEST_TOKEN, PUBLIC_TEST_KEY, 'x'.repeat(24) + '\ud800']) denied({ CLINOVA_DB_PASSWORD: password });
  const password = syntheticEnv().CLINOVA_DB_PASSWORD;
  for (const name of ['SUPABASE_PHARMACIST_PASSWORD', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY']) denied({ [name]: password });
  for (const password of ['x'.repeat(24), 'x'.repeat(512), 'é'.repeat(12)]) assert.doesNotThrow(() => readDatabaseConfig(syntheticEnv({ CLINOVA_DB_PASSWORD: password })));
});

test('DB-CONFIG-04 URL/hostname injection, ambient options and disabled trust fail closed', () => {
  for (const host of ['postgres://user:password@host/db', 'host@user', 'a/b', 'host?sslmode=require', 'host#secret', 'host name', '127.1', '2130706433', '127.0.0.999', 'bad-.test', '_bad.test', '[::1]', 'a..test', 'a\\b', 'localhost\n', 'fe80::1%eth0']) denied({ CLINOVA_DB_HOST: host });
  for (const name of ['CLINOVA_DB_URL', 'CLINOVA_DATABASE_URL', 'CLINOVA_DB_CONNECTION_STRING', 'DATABASE_URL', 'POSTGRES_URL', 'SUPABASE_DB_URL', 'PGCONNECTIONSTRING', 'PGOPTIONS', 'PGREPLICATION']) denied({ [name]: 'synthetic-forbidden-setting' });
  denied({ NODE_TLS_REJECT_UNAUTHORIZED: '0' });
  for (const name of ['CLINOVA_DB_NAME', 'CLINOVA_DB_EXPECTED_ROLE']) for (const value of ['', 'name\n', 'a-b', '1name', 'a'.repeat(64)]) denied({ [name]: value });
});

test('DB-CONFIG-05 loopback-only disable, verified DNS/IP policy and CA failures', () => {
  for (const host of ['localhost', '127.0.0.1', '::1']) assert.equal(readDatabaseConfig(syntheticEnv({ CLINOVA_DB_HOST: host })).ssl, false);
  for (const host of ['localhost.example.test', '127.0.0.2', '192.0.2.1', '::ffff:127.0.0.1', 'db.example.test', 'LOCALHOST']) denied({ CLINOVA_DB_HOST: host });
  for (const mode of ['require', 'prefer', 'verify-ca', 'no-verify', '']) denied({ CLINOVA_DB_SSL_MODE: mode });
  for (const host of ['localhost', 'db.example.test', '127.0.0.1', '::1']) {
    const config = readDatabaseConfig(syntheticEnv({ CLINOVA_DB_HOST: host, CLINOVA_DB_SSL_MODE: 'verify-full' }));
    assert.equal(config.ssl.rejectUnauthorized, true);
    assert.equal(config.ssl.servername, host.includes(':') || host === '127.0.0.1' ? undefined : host);
    assert.equal(Boolean(config.ssl.checkServerIdentity('ignored.test', { subjectaltname: 'DNS:wrong.test' })), true, 'configured-host check cannot be bypassed by callback hostname');
  }
  denied({ CLINOVA_DB_SSL_CA_PATH: 'synthetic-ca.pem' });
  const ca = { CLINOVA_DB_SSL_MODE: 'verify-full', CLINOVA_DB_SSL_CA_PATH: 'synthetic-ca.pem' };
  denied(ca, { readCaFile: () => { throw new Error('sensitive-filesystem-path'); } });
  denied(ca, { readCaFile: () => 'not a certificate' });
});
