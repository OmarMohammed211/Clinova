import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { readDatabaseConfig } from '../../src/db/config.js';
import { createPostgresDatabase } from '../../src/db/postgres.js';
import { syntheticEnv } from '../fixtures/actor-assertions.js';
import { ca, key, matching, mismatched, expired } from '../fixtures/foundation-tls.js';

// PostgreSQL SSLRequest + TLS only. No authentication, SQL, readiness or
// persistence is implemented by this endpoint; a successful handshake is not SQL evidence.
async function sslEndpoint(t, certificate, rejectSsl = false) {
  const counts = { connections: 0, sslRequests: 0, plaintext: 0, startup: 0 }, sockets = new Set(), servernames = [];
  const context = tls.createSecureContext({ key, cert: certificate });
  const server = net.createServer(socket => {
    counts.connections++; sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    let input = Buffer.alloc(0);
    function negotiate(data) {
      input = Buffer.concat([input, data]); if (input.length < 8) return;
      socket.removeListener('data', negotiate);
      if (input.length !== 8 || input.readInt32BE(0) !== 8 || input.readInt32BE(4) !== 80877103) { counts.plaintext++; socket.destroy(); return; }
      counts.sslRequests++;
      if (rejectSsl) { socket.end('N'); return; }
      socket.write('S');
      const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context });
      sockets.add(secure); secure.on('close', () => sockets.delete(secure)); secure.on('error', () => {});
      secure.on('secure', () => servernames.push(secure.servername || null));
      secure.once('data', () => {
        counts.startup++;
        // Refuse login with a fixed synthetic SQLSTATE after verified TLS.
        const body = Buffer.from('SFATAL\0C28000\0Mpublic TLS fixture is not a database\0\0');
        const packet = Buffer.alloc(5 + body.length); packet[0] = 0x45; packet.writeInt32BE(body.length + 4, 1); body.copy(packet, 5);
        secure.end(packet);
      });
    }
    socket.on('data', negotiate);
  });
  // Default bind supports IPv4 and IPv6 loopback so real pg DNS/SNI behavior is used.
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, resolve); });
  t.after(async () => { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); });
  return { counts, servernames, port: server.address().port };
}

for (const scenario of [
  { name: 'trusted matching DNS', certificate: matching, host: 'localhost', trusted: true, accepted: true },
  { name: 'trusted matching IP SAN', certificate: matching, host: '127.0.0.1', trusted: true, accepted: true },
  { name: 'unknown CA', certificate: matching, host: '127.0.0.1', trusted: false, accepted: false },
  { name: 'expired certificate', certificate: expired, host: '127.0.0.1', trusted: true, accepted: false },
  { name: 'DNS mismatch', certificate: mismatched, host: 'localhost', trusted: true, accepted: false },
  { name: 'IP SAN mismatch', certificate: mismatched, host: '127.0.0.1', trusted: true, accepted: false },
  { name: 'server refuses TLS', certificate: matching, host: '127.0.0.1', trusted: true, accepted: false, rejectSsl: true },
]) test(`TLS real pg path: ${scenario.name}; no plaintext/unverified retry`, async t => {
  const endpoint = await sslEndpoint(t, scenario.certificate, scenario.rejectSsl);
  const config = readDatabaseConfig(syntheticEnv({ CLINOVA_DB_HOST: scenario.host, CLINOVA_DB_PORT: String(endpoint.port), CLINOVA_DB_SSL_MODE: 'verify-full', ...(scenario.trusted ? { CLINOVA_DB_SSL_CA_PATH: 'public-test-ca.pem' } : {}) }), { readCaFile: () => ca });
  const database = createPostgresDatabase(config, { operationTimeoutMs: 2000, rollbackReserveMs: 100 });
  try { assert.equal(await database.checkReadiness(), false, 'fixture does not implement a database'); }
  finally { await database.close(); }
  assert.equal(endpoint.counts.connections, 1, 'no automatic reconnection');
  assert.equal(endpoint.counts.sslRequests, 1); assert.equal(endpoint.counts.plaintext, 0);
  assert.equal(endpoint.counts.startup, scenario.accepted ? 1 : 0, 'database startup bytes only after trusted identity verification');
  if (scenario.accepted) assert.deepEqual(endpoint.servernames, [scenario.host === 'localhost' ? 'localhost' : null]);
});

test('TLS fixture CA is public/test-only; loader accepts a valid CA and rejects leaf/key/junk bundles', () => {
  assert.equal(new X509Certificate(ca).ca, true);
  assert.equal(Date.parse(new X509Certificate(expired).validTo) < Date.now(), true);
  const env = syntheticEnv({ CLINOVA_DB_SSL_MODE: 'verify-full', CLINOVA_DB_SSL_CA_PATH: 'public-test-ca.pem' });
  const config = readDatabaseConfig(env, { readCaFile: () => ca });
  assert.equal(config.ssl.ca === ca, true, 'valid CA bytes supplied');
  for (const invalid of [key, matching, ca + 'garbage', '-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----']) {
    assert.throws(() => readDatabaseConfig(env, { readCaFile: () => invalid }), cause => {
      assert.equal(String(cause).includes(invalid), false, 'invalid trust material not printed'); return true;
    });
  }
});
