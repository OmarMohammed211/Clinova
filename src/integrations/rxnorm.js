// Return candidates for explicit human confirmation; approximate matching never
// automatically establishes identity, ingredient, product, or formulation.
const RXNORM_URL = 'https://rxnav.nlm.nih.gov/REST/approximateTerm.json';

export async function findDrugCandidates(query, { fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.trim().length > 200) throw new TypeError('A drug name of 1–200 characters is required');
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch is required');
  const url = new URL(RXNORM_URL);
  url.searchParams.set('term', query.trim());
  url.searchParams.set('maxEntries', '5');
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error', headers: { accept: 'application/json' } });
  } catch {
    throw new Error('RxNorm unavailable');
  }
  if (!response.ok) throw new Error(`RxNorm request failed (${response.status})`);
  let body;
  try { body = await response.json(); } catch { throw new Error('Invalid RxNorm response'); }
  if (!body?.approximateGroup || typeof body.approximateGroup !== 'object' || Array.isArray(body.approximateGroup)) throw new Error('Invalid RxNorm response');
  const list = body.approximateGroup.candidate;
  if (list !== undefined && !Array.isArray(list)) throw new Error('Invalid RxNorm response');
  if (list?.some(x => !x || typeof x.rxcui !== 'string' || !/^\d+$/.test(x.rxcui))) throw new Error('Invalid RxNorm response');
  const candidates = (list ?? []).map(x => ({
    rxcui: x.rxcui,
    name: typeof x.name === 'string' ? x.name : null,
    score: typeof x.score === 'string' || typeof x.score === 'number' ? String(x.score) : null,
  }));
  return { query: query.trim(), status: candidates.length ? 'confirmation_required' : 'not_found', candidates };
}
