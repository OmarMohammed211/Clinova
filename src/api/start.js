import { createSafetyRuntime } from './runtime.js';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The seam exercises the executable's signal/log boundary, never a runtime
// authentication bypass. Direct execution always uses the real composition.
export async function runSafetyProcess({ runtimeFactory = createSafetyRuntime, processApi = process, logger = console } = {}) {
  let runtime, stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    try { await runtime?.close(); logger.log('safety_stopped'); processApi.exit(0); }
    catch { logger.error('safety_stop_failed runtime_shutdown_failed'); processApi.exit(1); }
  }
  try {
    runtime = runtimeFactory();
    // Keep both handlers until exit: repeated signals must not restore the
    // default termination action while bounded cleanup is still draining.
    processApi.on('SIGINT', shutdown);
    processApi.on('SIGTERM', shutdown);
    await runtime.start();
    if (!stopping) logger.log('safety_started clinical_recommendations_disabled');
  } catch (cause) {
    if (stopping) return;
    const codes = new Set(['runtime_config_invalid', 'runtime_readiness_failed', 'runtime_listen_failed', 'runtime_stopping', 'runtime_start_failed']);
    logger.error('safety_start_failed', codes.has(cause?.code) ? cause.code : 'runtime_start_failed');
    try { await runtime?.close(); } catch { /* Never print driver errors or configuration. */ }
    processApi.exit(1);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await runSafetyProcess();
