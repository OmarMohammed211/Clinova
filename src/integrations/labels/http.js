/** Bounded, in-memory-only HTTP client for official labeling services.
 * Never log URLs or response bodies; URLs can contain medication names. */
export class SourceError extends Error {
  constructor(code = 'unavailable', status = null) { super('Label source request failed'); this.name = 'SourceError'; this.code = code; this.status = status; }
}
class RetryableError extends SourceError {}

export function createLabelHttp({ fetchImpl = globalThis.fetch, timeoutMs = 8000, maxAttempts = 3, retryDelayMs = 100,
  cacheTtlMs = 300000, cacheMaxEntries = 50, cacheMaxBytes = 10000000, maxResponseBytes = 5000000,
  now = () => Date.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (typeof fetchImpl !== 'function' || typeof now !== 'function' || typeof sleep !== 'function' ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 4 ||
      !Number.isInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 5000 || !Number.isInteger(cacheTtlMs) || cacheTtlMs < 0 || cacheTtlMs > 86400000 ||
      !Number.isInteger(cacheMaxEntries) || cacheMaxEntries < 0 || cacheMaxEntries > 500 || !Number.isInteger(cacheMaxBytes) || cacheMaxBytes < 0 || cacheMaxBytes > 50000000 ||
      !Number.isInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 10000000) throw new TypeError('Invalid label HTTP configuration');
  const cache = new Map(); let bytes = 0;
  function remove(key) { const old = cache.get(key); if (old) { bytes -= old.size; cache.delete(key); } }
  async function readLimited(response) {
    const declared = Number(response.headers?.get('content-length'));
    if (Number.isFinite(declared) && declared > maxResponseBytes) throw new SourceError('response_too_large');
    if (response.body?.getReader) {
      const reader = response.body.getReader(); let total = 0; const chunks = [];
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          total += value.byteLength;
          if (total > maxResponseBytes) { await reader.cancel(); throw new SourceError('response_too_large'); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const buffer = new Uint8Array(total); let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
      return new TextDecoder().decode(buffer);
    }
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxResponseBytes) throw new SourceError('response_too_large');
    return text;
  }
  async function get(url, { format = 'json', parse, noMatch } = {}) {
    if (!(url instanceof URL) || url.protocol !== 'https:' || !['api.fda.gov', 'dailymed.nlm.nih.gov'].includes(url.hostname) || url.username || url.password || url.port || url.hash) throw new TypeError('Unapproved source URL');
    if (typeof parse !== 'function') throw new TypeError('Response parser required');
    const key = `${format}:${url.toString()}`; const hit = cache.get(key);
    if (hit && hit.expires > now()) { cache.delete(key); cache.set(key, hit); return structuredClone(hit.result); }
    if (hit) remove(key);
    let failure;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController(); let timer;
      try {
        const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new RetryableError('timeout')); }, timeoutMs); });
        const result = await Promise.race([(async () => {
          let response;
          try { response = await fetchImpl(url, { signal: controller.signal, redirect: 'error', headers: { accept: format === 'xml' ? 'application/xml' : 'application/json' } }); }
          catch { throw new RetryableError('network'); }
          if (!response || typeof response.ok !== 'boolean') throw new SourceError('invalid_response');
          if (!response.ok && (response.status === 429 || response.status >= 500)) throw new RetryableError('http_error', response.status);
          if (!response.ok && response.status !== 404) throw new SourceError('http_error', response.status);
          let text;
          try { text = await readLimited(response); } catch (e) { if (e instanceof SourceError) throw e; throw new RetryableError('network'); }
          let body = text;
          if (format === 'json') { try { body = JSON.parse(text); } catch { throw new SourceError('invalid_response'); } }
          if (!response.ok) {
            if (noMatch && noMatch(body)) return { value: null, notFound: true, size: Buffer.byteLength(text), retrievedAt: new Date(now()).toISOString() };
            throw new SourceError('http_error', response.status);
          }
          let value; try { value = parse(body); } catch { throw new SourceError('invalid_response'); }
          return { value, notFound: false, size: Buffer.byteLength(text), retrievedAt: new Date(now()).toISOString() };
        })(), timeout]);
        // Cache successful responses, not errors. Includes valid no-result responses.
        const entrySize = result.size;
        const resultForCaller = { value: result.value, notFound: result.notFound, retrievedAt: result.retrievedAt };
        if (cacheTtlMs && cacheMaxEntries && entrySize <= cacheMaxBytes) {
          remove(key); cache.set(key, { result: structuredClone(resultForCaller), size: entrySize, expires: now() + cacheTtlMs }); bytes += entrySize;
          while (cache.size > cacheMaxEntries || bytes > cacheMaxBytes) remove(cache.keys().next().value);
        }
        return resultForCaller;
      } catch (err) {
        failure = err instanceof SourceError ? err : new SourceError('unavailable');
        if (!(failure instanceof RetryableError) || attempt === maxAttempts - 1) break;
      } finally { clearTimeout(timer); }
      await sleep(retryDelayMs * 2 ** attempt);
    }
    throw failure || new SourceError('unavailable');
  }
  return Object.freeze({ get, clearCache() { cache.clear(); bytes = 0; } });
}
