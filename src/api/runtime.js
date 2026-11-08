import { readDatabaseConfig, isValidDatabaseHost } from '../db/config.js';
import { createPostgresDatabase } from '../db/postgres.js';
import { readActorAssertionConfig, createActorAssertionVerifier, createMemoryReplayStore, isCanonicalActor } from '../security/actor-assertion.js';
import { createWorkflowService } from './workflow-service.js';
import { createSafetyServer } from './server.js';

class SafetyRuntimeError extends Error {
  constructor(code) { super('Safety runtime unavailable'); this.name = 'SafetyRuntimeError'; this.code = code; }
}
const failure = code => new SafetyRuntimeError(code);
const bounded = async (promise, milliseconds, code) => {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(failure(code)), milliseconds); })]);
  } finally { clearTimeout(timer); }
};

export function createSafetyRuntime({
  env = process.env,
  databaseFactory = createPostgresDatabase,
  serverFactory = createSafetyServer,
  startupTimeoutMs = 8000,
  shutdownTimeoutMs = 10000,
} = {}) {
  let databaseConfig, assertionConfig, token, allowedUsers, host, port;
  try {
    if (typeof databaseFactory !== 'function' || typeof serverFactory !== 'function' ||
        !Number.isInteger(startupTimeoutMs) || startupTimeoutMs < 1 || startupTimeoutMs > 8000 ||
        !Number.isInteger(shutdownTimeoutMs) || shutdownTimeoutMs < 1 || shutdownTimeoutMs > 10000) throw new Error();
    token = env.CLINOVA_SAFETY_API_TOKEN;
    if (typeof token !== 'string' || Buffer.byteLength(token) < 32 || Buffer.byteLength(token) > 512 || /[\r\n\0]/.test(token)) throw new Error();
    if (typeof env.CLINOVA_SAFETY_ALLOWED_USER_IDS !== 'string') throw new Error();
    allowedUsers = [...new Set(env.CLINOVA_SAFETY_ALLOWED_USER_IDS.split(',').map(value => value.trim()))];
    if (!allowedUsers.length || allowedUsers.some(value => !isCanonicalActor(value))) throw new Error();
    host = env.CLINOVA_SAFETY_API_HOST ?? '127.0.0.1';
    const rawPort = env.CLINOVA_SAFETY_API_PORT ?? '3001';
    port = Number(rawPort);
    if (!isValidDatabaseHost(host) || typeof rawPort !== 'string' || /^[0-9]+$/.exec(rawPort)?.[0] !== rawPort || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error();
    assertionConfig = readActorAssertionConfig(env);
    databaseConfig = readDatabaseConfig(env);
  } catch { throw failure('runtime_config_invalid'); }

  let database, server, startPromise, closePromise, stopping = false;
  let cancelStart;
  const stopped = new Promise((_, reject) => { cancelStart = reject; });
  stopped.catch(() => {});
  const readinessCheck = async () => {
    if (stopping || !database) return false;
    const result = await database.checkReadiness();
    return !stopping && result === true;
  };

  function close() {
    if (closePromise) return closePromise;
    stopping = true;
    cancelStart(failure('runtime_stopping'));
    closePromise = (async () => {
      const httpClosed = server ? new Promise(resolve => {
        try { server.close(() => resolve()); server.closeIdleConnections?.(); }
        catch { resolve(); }
      }) : Promise.resolve();
      const dbClosed = database ? Promise.resolve().then(() => database.close()) : Promise.resolve();
      try { await bounded(Promise.all([httpClosed, dbClosed]), shutdownTimeoutMs, 'runtime_shutdown_timeout'); }
      catch { server?.closeAllConnections?.(); throw failure('runtime_shutdown_failed'); }
    })();
    return closePromise;
  }

  return Object.freeze({
    start() {
      if (stopping) return Promise.reject(failure('runtime_stopping'));
      if (startPromise) return startPromise;
      startPromise = (async () => {
        try {
          database = databaseFactory(databaseConfig);
          if (typeof database?.checkReadiness !== 'function' || typeof database?.close !== 'function') throw new Error();
          const assertionVerifier = createActorAssertionVerifier({
            secret: assertionConfig.secret, maxSkewSeconds: assertionConfig.maxSkewSeconds,
            replayStore: createMemoryReplayStore({ maxEntries: 10000 }),
          });
          const service = createWorkflowService({ allowedUsers, readinessCheck });
          if (await bounded(Promise.race([Promise.resolve().then(readinessCheck), stopped]), startupTimeoutMs, 'runtime_readiness_failed') !== true || stopping) throw failure('runtime_readiness_failed');
          server = serverFactory({ token, service, assertionVerifier, readinessCheck });
          await bounded(Promise.race([new Promise((resolve, reject) => {
            const onError = () => reject(failure('runtime_listen_failed'));
            server.once('error', onError);
            server.listen(port, host, () => {
              server.removeListener('error', onError);
              if (stopping) {
                // A late listen acknowledgement cannot resurrect a stopped runtime.
                server.closeAllConnections?.(); server.close(() => {});
                reject(failure('runtime_stopping')); return;
              }
              resolve();
            });
          }), stopped]), startupTimeoutMs, 'runtime_listen_failed');
          if (stopping) throw failure('runtime_stopping');
          return server.address();
        } catch (cause) {
          try { await close(); } catch { /* The executable reports a fixed failure only. */ }
          throw failure(cause instanceof SafetyRuntimeError ? cause.code : 'runtime_start_failed');
        }
      })();
      return startPromise;
    },
    close,
  });
}
