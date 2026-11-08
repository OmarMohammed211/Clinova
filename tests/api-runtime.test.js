import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSafetyRuntime } from '../src/api/runtime.js';
import { runSafetyProcess } from '../src/api/start.js';
import { createSafetyServer } from '../src/api/server.js';
import { requestFor, syntheticEnv, PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN } from './fixtures/actor-assertions.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function fakeServer({ listen, close } = {}) {
  const server = new EventEmitter();
  let listening = false, listens = 0, closes = 0, forced = 0;
  server.listen = (_port, _host, done) => { listens++; if (listen) listen(() => { listening = true; done(); }); else { listening = true; done(); } return server; };
  server.close = done => { closes++; listening = false; if (close) close(done); else done(); return server; };
  server.closeAllConnections = () => { forced++; listening = false; };
  server.address = () => ({ port: 3001, address: '127.0.0.1' });
  server.counts = () => ({ listening, listens, closes, forced });
  return server;
}

test('RUNTIME-01 all settings validate before creating a pool/socket and errors are sanitized', () => {
  let created = 0;
  const factory = () => { created++; throw new Error('must not instantiate'); };
  for (const overrides of [
    { CLINOVA_DB_PASSWORD: undefined }, { CLINOVA_DB_HOST: 'remote.test' }, { CLINOVA_DB_USER: 'postgres', CLINOVA_DB_EXPECTED_ROLE: 'postgres' },
    { CLINOVA_ACTOR_ASSERTION_SECRET: undefined }, { CLINOVA_SAFETY_API_TOKEN: 'short' }, { CLINOVA_SAFETY_ALLOWED_USER_IDS: '' },
    { CLINOVA_SAFETY_ALLOWED_USER_IDS: '01' }, { CLINOVA_SAFETY_API_PORT: '3e3' }, { CLINOVA_SAFETY_API_PORT: '3001\n' },
    { CLINOVA_SAFETY_API_HOST: 'http://bad.test' }, { PGOPTIONS: 'sensitive synthetic options' },
  ]) {
    assert.throws(() => createSafetyRuntime({ env: syntheticEnv(overrides), databaseFactory: factory, serverFactory: factory }), cause => {
      assert.equal(cause.code, 'runtime_config_invalid');
      assert.equal(String(cause).includes(PUBLIC_TEST_KEY), false); assert.equal(String(cause).includes(PUBLIC_TEST_TOKEN), false); return true;
    });
  }
  assert.equal(created, 0);
});

test('RUNTIME-02 initial nontrue, rejected or timed-out readiness never creates/listens on a server', async () => {
  for (const result of [false, undefined, 'true', {}, 'reject', 'hang']) {
    let closes = 0, servers = 0, databases = 0;
    const runtime = createSafetyRuntime({ env: syntheticEnv(), startupTimeoutMs: 25,
      databaseFactory: () => { databases++; return { checkReadiness: async () => { if (result === 'reject') throw new Error('private driver marker'); if (result === 'hang') return new Promise(() => {}); return result; }, close: async () => { closes++; } }; },
      serverFactory: () => { servers++; return fakeServer(); },
    });
    await assert.rejects(runtime.start(), cause => {
      assert.equal(String(cause).includes('private driver marker'), false); return true;
    });
    await runtime.close();
    assert.deepEqual([databases, servers, closes], [1, 0, 1]);
  }
});

test('RUNTIME-03 successful composition uses real signing and the same DB check in service and /ready', async t => {
  let ready = true, probes = 0, closes = 0, captured, databaseConfig;
  const runtime = createSafetyRuntime({ env: syntheticEnv(), databaseFactory: config => {
    databaseConfig = config;
    return { checkReadiness: async () => { probes++; return ready; }, close: async () => { closes++; } };
  }, serverFactory: options => {
    captured = options;
    const server = createSafetyServer(options), listen = server.listen.bind(server);
    server.listen = (_port, host, done) => listen(0, host, done); // Only the listener port is replaced.
    return server;
  } });
  t.after(() => runtime.close());
  const starting = runtime.start(); assert.equal(runtime.start(), starting);
  const address = await starting, base = `http://127.0.0.1:${address.port}`;
  assert.equal(databaseConfig.user, 'clinova_runtime'); assert.equal(typeof captured.assertionVerifier.verify, 'function');
  assert.equal(probes, 1);
  const live = await fetch(base + '/health'); assert.equal(live.status, 200); await live.arrayBuffer(); assert.equal(probes, 1);
  const probe = await fetch(base + '/ready', { headers: { authorization: 'Bearer ' + PUBLIC_TEST_TOKEN } }); assert.equal(probe.status, 200); await probe.arrayBuffer(); assert.equal(probes, 2);
  const send = id => fetch(base + '/v1/workflow/events', requestFor({ actor: { user_id: '111', chat_id: '111' }, message: { id, text: '/case_new' } }, { timestamp: String(Math.floor(Date.now() / 1000)) }));
  const created = await send('1'); assert.equal(created.status, 200); assert.equal((await created.json()).status, 'case_created'); assert.equal(probes, 3);
  ready = false;
  const failed = await send('2'); assert.equal(failed.status, 503); assert.deepEqual(await failed.json(), { version: 1, status: 'service_unavailable' });
  const degraded = await fetch(base + '/ready', { headers: { authorization: 'Bearer ' + PUBLIC_TEST_TOKEN } }); assert.equal(degraded.status, 503); await degraded.arrayBuffer();
  ready = true;
  assert.equal(await captured.readinessCheck(), true);
  const closing = runtime.close(); assert.equal(runtime.close(), closing); await closing;
  const before = probes; assert.equal(await captured.readinessCheck(), false); assert.equal(probes, before);
  const unavailable = await captured.service.handle({ actor: { user_id: '111', chat_id: '111' }, message: { id: '3', text: '/case_new' } });
  assert.equal(unavailable.status, 'service_unavailable'); assert.equal(closes, 1);
});

test('RUNTIME-04 listen/factory failures close all partial resources once', async () => {
  for (const kind of ['server-factory', 'listen']) {
    let closes = 0;
    const server = fakeServer({ listen: () => { throw new Error('sensitive listen marker'); } });
    const runtime = createSafetyRuntime({ env: syntheticEnv(), databaseFactory: () => ({ checkReadiness: async () => true, close: async () => { closes++; } }),
      serverFactory: () => { if (kind === 'server-factory') throw new Error('sensitive server marker'); return server; },
    });
    await assert.rejects(runtime.start(), cause => { assert.equal(String(cause).includes('sensitive'), false); return true; });
    await runtime.close(); assert.equal(closes, 1); assert.equal(server.counts().listening, false);
    assert.equal(server.counts().closes, kind === 'listen' ? 1 : 0);
  }
});

test('RUNTIME-05 late startup completion or close-before-start cannot reopen the listener', async () => {
  const probe = deferred(); let servers = 0, closes = 0;
  const runtime = createSafetyRuntime({ env: syntheticEnv(), startupTimeoutMs: 25, databaseFactory: () => ({ checkReadiness: () => probe.promise, close: async () => { closes++; } }), serverFactory: () => { servers++; return fakeServer(); } });
  await assert.rejects(runtime.start()); probe.resolve(true); await new Promise(resolve => setImmediate(resolve));
  assert.equal(servers, 0); assert.equal(closes, 1);
  const fresh = createSafetyRuntime({ env: syntheticEnv(), databaseFactory: () => { throw new Error('no work after close'); } });
  await fresh.close(); await assert.rejects(fresh.start(), { code: 'runtime_stopping' });

  let finishListen;
  const server = fakeServer({ listen: done => { finishListen = done; } });
  const late = createSafetyRuntime({ env: syntheticEnv(), startupTimeoutMs: 25, databaseFactory: () => ({ checkReadiness: async () => true, close: async () => {} }), serverFactory: () => server });
  await assert.rejects(late.start()); finishListen(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(server.counts().listening, false);
});

test('RUNTIME-06 shutdown deadlines force HTTP closure and prevent readiness while stopping', async () => {
  let closes = 0, options;
  const server = fakeServer({ close: () => {} });
  const runtime = createSafetyRuntime({ env: syntheticEnv(), shutdownTimeoutMs: 25,
    databaseFactory: () => ({ checkReadiness: async () => true, close: async () => { closes++; } }), serverFactory: value => { options = value; return server; },
  });
  await runtime.start(); const closing = runtime.close();
  assert.equal(await options.readinessCheck(), false);
  await assert.rejects(closing, { code: 'runtime_shutdown_failed' });
  assert.equal(server.counts().forced, 1); assert.equal(closes, 1); assert.equal(runtime.close(), closing);
});

test('RUNTIME-07 executable repeated SIGINT/SIGTERM cleanup and fixed failure codes disclose no markers', async () => {
  const processApi = new EventEmitter(), exits = [], output = []; processApi.exit = code => exits.push(code);
  const logger = { log: (...args) => output.push(args.join(' ')), error: (...args) => output.push(args.join(' ')) };
  const closing = deferred(); let closes = 0;
  await runSafetyProcess({ processApi, logger, runtimeFactory: () => ({ start: async () => {}, close: async () => { closes++; await closing.promise; } }) });
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGTERM', 'SIGINT']) {
    processApi.emit(signal);
    // Removing the handler during draining restores the real process's default
    // signal action; a repeated signal could then interrupt bounded cleanup.
    assert.equal(processApi.listenerCount(signal), 1, 'signal handler retained while draining');
  }
  assert.equal(closes, 1); closing.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(exits, [0]); assert.deepEqual(output, ['safety_started clinical_recommendations_disabled', 'safety_stopped']);
  const marker = PUBLIC_TEST_KEY + ' Bearer ' + PUBLIC_TEST_TOKEN;
  const failedProcess = new EventEmitter(), failedOutput = []; failedProcess.exit = code => assert.equal(code, 1);
  await runSafetyProcess({ processApi: failedProcess, logger: { log: () => {}, error: (...args) => failedOutput.push(args.join(' ')) }, runtimeFactory: () => { throw Object.assign(new Error(marker), { code: marker }); } });
  assert.deepEqual(failedOutput, ['safety_start_failed runtime_start_failed']);
});

test('RUNTIME-08 actual executable invalid configuration exits nonzero with no raw exception/listener', () => {
  // Only synthetic process settings plus OS execution essentials, never inherited
  // application credentials or protected configuration, enter this child.
  const osEnv = Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('../src/api/start.js', import.meta.url))], {
    env: { ...osEnv, ...syntheticEnv({ CLINOVA_DB_USER: 'postgres', CLINOVA_DB_EXPECTED_ROLE: 'postgres' }) }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(child.status, 1); assert.equal(child.stdout, '');
  assert.equal(child.stderr.trim(), 'safety_start_failed runtime_config_invalid');
  assert.equal(child.stderr.includes(PUBLIC_TEST_KEY), false); assert.equal(child.stderr.includes(PUBLIC_TEST_TOKEN), false);
});
