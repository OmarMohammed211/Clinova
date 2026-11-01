/** Pair enumeration and source-bound interaction discovery. No dataset or AI
 * reasoning is bundled. Results are not prescribing advice. */
const RXCUI = /^\d{1,20}$/;
const GRADES = new Set(['A','B','C','D','X']);
function medication(drug) {
  if (!drug || typeof drug !== 'object' || Array.isArray(drug) || drug.status !== 'normalized' || typeof drug.rxcui !== 'string' || !RXCUI.test(drug.rxcui) || typeof drug.normalized_name !== 'string' || !drug.normalized_name.trim() || drug.normalized_name.length > 200) throw new TypeError('All medications must have a normalized RxNorm identity');
  if (drug.ingredients !== undefined && (!Array.isArray(drug.ingredients) || drug.ingredients.some(i => !i || typeof i.rxcui !== 'string' || !RXCUI.test(i.rxcui) || typeof i.name !== 'string' || !i.name.trim()))) throw new TypeError('Invalid ingredient identities');
  const ingredients = (drug.ingredients ?? []).map(i => ({ rxcui: i.rxcui, name: i.name }));
  if ((drug.is_combination === true || drug.term_type === 'MIN') && (ingredients.length < 2 || new Set(ingredients.map(i => i.rxcui)).size !== ingredients.length)) throw new TypeError('Combination product requires at least two distinct ingredient identities');
  return { rxcui: drug.rxcui, name: drug.normalized_name, ingredients };
}
function provenance(value) {
  if (!value || typeof value !== 'object' || typeof value.source !== 'string' || !value.source.trim() || value.source.length > 200 || typeof value.source_reference !== 'string' || !value.source_reference.trim() || value.source_reference.length > 1000 || typeof value.retrieved_at !== 'string' || !Number.isFinite(Date.parse(value.retrieved_at))) throw new Error('Invalid interaction provenance');
}
function normalizeResult(result, allowLexicompGrades) {
  if (!result || typeof result !== 'object' || !['found','no_record','unavailable'].includes(result.status)) throw new Error('Invalid interaction source response');
  if (result.status === 'unavailable') return { status: 'data_unavailable', interactions: [], warning: 'Interaction data unavailable; do not infer absence.' };
  provenance(result);
  if (result.status === 'no_record') return { status: 'no_interaction_identified_in_available_sources', interactions: [], source: result.source, source_reference: result.source_reference, retrieved_at: result.retrieved_at, warning: 'No matching record in this source is not proof that no interaction exists.' };
  if (!Array.isArray(result.interactions) || !result.interactions.length || result.interactions.length > 100) throw new Error('Invalid interaction source response');
  const interactions = result.interactions.map(item => {
    provenance(item);
    for (const field of ['severity','classification_system','mechanism','clinical_effect','management','monitoring','supporting_text']) {
      if (item[field] !== null && item[field] !== undefined && (typeof item[field] !== 'string' || item[field].length > 10000)) throw new Error('Invalid interaction field');
    }
    if (typeof item.supporting_text !== 'string' || !item.supporting_text.trim()) throw new Error('Supporting source text required');
    if (item.lexi_grade !== null && item.lexi_grade !== undefined && !GRADES.has(item.lexi_grade)) throw new Error('Invalid interaction grade');
    if (!['verified','unverified'].includes(item.verification_status)) throw new Error('Invalid verification status');
    const gradeText = item.lexi_grade ? new RegExp(`(?:grade|risk\\s*rating)\\s*[:\\-]?\\s*${item.lexi_grade}\\b`, 'i').test(item.supporting_text) : false;
    const hasGrade = gradeText && allowLexicompGrades === true && item.classification_system === 'Lexicomp Risk Rating' && item.source === 'Lexicomp';
    return { severity: item.severity ?? null, lexi_grade: hasGrade ? item.lexi_grade : null,
      classification_system: item.classification_system ?? null, mechanism: item.mechanism ?? null,
      clinical_effect: item.clinical_effect ?? null, management: item.management ?? null, monitoring: item.monitoring ?? null,
      source: item.source, source_reference: item.source_reference, retrieved_at: item.retrieved_at,
      supporting_text: item.supporting_text, source_verification_claim: item.verification_status, verification_status: 'unverified',
      warning: 'Unverified research information; source claims are not pharmacist approval.' };
  });
  return { status: 'interaction_found', interactions, warning: 'Source coverage and patient applicability require review.' };
}

export function createInteractionEngine({ source = null, allowLexicompGrades = false, cacheTtlMs = 300000, cacheMaxEntries = 200, timeoutMs = 5000, concurrency = 3, now = () => Date.now() } = {}) {
  if (source !== null && (!source || typeof source.lookupPair !== 'function' || typeof source.supportsMedication !== 'function')) throw new TypeError('A source with explicit medication coverage is required');
  if (typeof allowLexicompGrades !== 'boolean' || !Number.isInteger(cacheTtlMs) || cacheTtlMs < 0 || cacheTtlMs > 86400000 || !Number.isInteger(cacheMaxEntries) || cacheMaxEntries < 0 || cacheMaxEntries > 10000 || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 5 || typeof now !== 'function') throw new TypeError('Invalid interaction engine options');
  const cache = new Map();
  async function lookup(a, b) {
    if (!source) return { status: 'data_unavailable', interactions: [], warning: 'No interaction source is configured.' };
    const key = JSON.stringify([a, b]); const cached = cache.get(key);
    if (cached && cached.expires > now()) { cache.delete(key); cache.set(key, cached); return structuredClone(cached.value); }
    if (cached) cache.delete(key);
    const controller = new AbortController(); let timer;
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs); });
      const result = await Promise.race([(async () => {
        // The source must explicitly support each normalized concept and all its
        // ingredients; unsupported products/combinations are unavailable, not safe.
        if (await source.supportsMedication(structuredClone(a), { signal: controller.signal }) !== true || await source.supportsMedication(structuredClone(b), { signal: controller.signal }) !== true) return { status: 'data_unavailable', interactions: [], warning: 'Source does not establish coverage for both medications and their ingredients.' };
        return normalizeResult(await source.lookupPair(structuredClone(a), structuredClone(b), { signal: controller.signal }), allowLexicompGrades);
      })(), timeout]);
      if (result.status !== 'data_unavailable' && cacheTtlMs && cacheMaxEntries) {
        cache.set(key, { value: structuredClone(result), expires: now() + cacheTtlMs });
        while (cache.size > cacheMaxEntries) cache.delete(cache.keys().next().value);
      }
      return result;
    } catch { return { status: 'data_unavailable', interactions: [], warning: 'Interaction source failed or returned unsupported data.' }; }
    finally { clearTimeout(timer); }
  }
  async function evaluate({ target_drug, current_medications }) {
    if (!Array.isArray(current_medications) || current_medications.length > 49) throw new TypeError('Up to 49 current medications are supported');
    const all = [target_drug, ...current_medications].map(medication); const unique = new Map(); const duplicates = [];
    for (const item of all) {
      if (unique.has(item.rxcui)) {
        const previous = unique.get(item.rxcui);
        const ingredientIds = x => x.ingredients.map(i => i.rxcui).sort().join(',');
        if (ingredientIds(previous) !== ingredientIds(item)) throw new TypeError('Conflicting ingredient lists for the same RxCUI');
        duplicates.push(item.rxcui);
      } else unique.set(item.rxcui, item);
    }
    const meds = [...unique.values()].sort((a,b) => a.rxcui.localeCompare(b.rxcui, 'en'));
    const tasks = [];
    for (let i = 0; i < meds.length; i++) for (let j = i + 1; j < meds.length; j++) tasks.push([meds[i], meds[j]]);
    const pairs = new Array(tasks.length); let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (next < tasks.length) {
        const index = next++; const [a,b] = tasks[index];
        pairs[index] = { drug_a: a, drug_b: b, ...await lookup(a,b) };
      }
    }));
    return { pairs, duplicate_rxcuis: [...new Set(duplicates)],
      warnings: ['No source exhaustively establishes absence of interactions.', 'Patient-specific context is not evaluated by this engine.', 'Reconcile duplicate or overlapping ingredients independently.'] };
  }
  return Object.freeze({ evaluate, clearCache: () => cache.clear() });
}
