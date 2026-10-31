/** RxNorm active-concept normalization. Nothing in this module is clinical advice. */
const BASE = 'https://rxnav.nlm.nih.gov/REST/';
const DIGITS = /^\d+$/;
const SUPPORTED = new Set(['IN', 'MIN', 'BN', 'SCD', 'SBD']);

class RxNormError extends Error {
  constructor(message = 'RxNorm is unavailable or returned an invalid response') { super(message); this.name = 'RxNormError'; }
}
class RetryableError extends RxNormError {}

function validName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 200 || /[\x00-\x1f\x7f]/.test(value)) throw new TypeError('Medication name must be 1–200 characters without control characters');
  return value.trim();
}
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function group(body, name) {
  if (!object(body) || !object(body[name])) throw new RxNormError();
  return body[name];
}
function concept(value, expected) {
  if (!object(value) || typeof value.rxcui !== 'string' || !DIGITS.test(value.rxcui) || typeof value.name !== 'string' || !value.name.trim() || typeof value.tty !== 'string' || !value.tty || (expected && value.tty !== expected)) throw new RxNormError();
  return { rxcui: value.rxcui, name: value.name, term_type: value.tty };
}
function sameIngredients(a, b) {
  return a.length === b.length && a.every(x => b.some(y => y.rxcui === x.rxcui));
}
function uniqueConcepts(items) {
  const byId = new Map();
  for (const item of items) {
    const previous = byId.get(item.rxcui);
    if (previous && (previous.name !== item.name || previous.term_type !== item.term_type)) throw new RxNormError();
    byId.set(item.rxcui, item);
  }
  return [...byId.values()];
}
function empty(original, status, message) {
  return { original_input: original, normalized_name: null, rxcui: null, ingredients: [], term_type: null,
    brand_name: null, route: null, dosage_form: null, confidence: 0, status, candidates: [], source: 'RxNorm',
    message, clinical_identity_confirmed: false, source_url: BASE, retrieved_at: null };
}

/** Route is taken only from explicit wording in one RxNorm dose-form name.
 * "Injection" alone is not assumed to be intravenous or intramuscular. */
function routeFromForm(name) {
  // Only exact, explicitly route-bearing DF names are recognized. This is not
  // an exhaustive route vocabulary; e.g. "Injection" and "Oral Inhalant" do
  // not establish a specific route here.
  const known = {
    'oral tablet': 'oral', 'oral capsule': 'oral', 'oral solution': 'oral', 'oral suspension': 'oral',
    'intravenous injection': 'intravenous', 'intravenous solution': 'intravenous',
    'intramuscular injection': 'intramuscular', 'subcutaneous injection': 'subcutaneous',
    'rectal suppository': 'rectal', 'ophthalmic solution': 'ophthalmic', 'otic solution': 'otic',
    'nasal spray': 'nasal', 'vaginal tablet': 'vaginal', 'sublingual tablet': 'sublingual',
    'buccal tablet': 'buccal', 'topical cream': 'topical', 'transdermal patch': 'transdermal',
  };
  return known[name.toLowerCase()] ?? null;
}

/** Inject fetch/clock/sleep for tests. Only successful validated API responses are cached.
 * Cache is process-local, bounded and short-lived; never put patient data in medication names. */
export function createRxNormService({ fetchImpl = globalThis.fetch, timeoutMs = 5000, maxAttempts = 3,
  retryDelayMs = 100, cacheTtlMs = 300000, cacheMaxEntries = 200, batchConcurrency = 3,
  now = () => Date.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (typeof fetchImpl !== 'function' || typeof now !== 'function' || typeof sleep !== 'function' ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 ||
      !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 4 ||
      !Number.isInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 5000 ||
      !Number.isInteger(cacheTtlMs) || cacheTtlMs < 0 || cacheTtlMs > 86400000 ||
      !Number.isInteger(cacheMaxEntries) || cacheMaxEntries < 0 || cacheMaxEntries > 10000 ||
      !Number.isInteger(batchConcurrency) || batchConcurrency < 1 || batchConcurrency > 5) throw new TypeError('Invalid RxNorm service options');
  const cache = new Map();

  async function request(path, params, parse, context) {
    const url = new URL(path, BASE);
    for (const [key, value] of Object.entries(params || {})) url.searchParams.set(key, value);
    const key = url.toString();
    const cached = cache.get(key);
    if (cached && cached.expires > now()) {
      cache.delete(key); cache.set(key, cached);
      context.dates.push(cached.retrievedAt);
      return structuredClone(cached.value);
    }
    if (cached) cache.delete(key);
    let error;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      let timer;
      try {
        const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new RetryableError()); }, timeoutMs); });
        const value = await Promise.race([(async () => {
          let response;
          try { response = await fetchImpl(url, { signal: controller.signal, redirect: 'error', headers: { accept: 'application/json' } }); }
          catch { throw new RetryableError(); }
          if (!response || typeof response.ok !== 'boolean') throw new RxNormError();
          if (!response.ok) {
            if (response.status === 429 || response.status >= 500) throw new RetryableError();
            throw new RxNormError();
          }
          let body;
          try { body = await response.json(); } catch { throw new RxNormError(); }
          return parse(body);
        })(), timeout]);
        const retrievedAt = new Date(now()).toISOString();
        if (cacheTtlMs && cacheMaxEntries) {
          cache.set(key, { value: structuredClone(value), expires: now() + cacheTtlMs, retrievedAt });
          while (cache.size > cacheMaxEntries) cache.delete(cache.keys().next().value);
        }
        context.dates.push(retrievedAt);
        return value;
      } catch (err) {
        error = err instanceof RxNormError ? err : new RxNormError();
        if (!(error instanceof RetryableError) || attempt === maxAttempts - 1) break;
      } finally { clearTimeout(timer); }
      await sleep(retryDelayMs * 2 ** attempt);
    }
    throw error || new RxNormError();
  }
  const stamp = ctx => ctx.dates.length ? ctx.dates.reduce((a, b) => a < b ? a : b) : null;

  async function properties(id, ctx) {
    return request(`rxcui/${id}/properties.json`, {}, body => {
      if (!object(body) || !body.properties) throw new RxNormError();
      const item = concept(body.properties);
      if (item.rxcui !== id) throw new RxNormError();
      return item;
    }, ctx);
  }
  async function related(id, types, ctx, relation = null) {
    return request(`rxcui/${id}/related.json`, relation ? { rela: relation } : { tty: types.join(' ') }, body => {
      const root = group(body, 'relatedGroup');
      const groups = root.conceptGroup ?? [];
      if (!Array.isArray(groups)) throw new RxNormError();
      const result = Object.fromEntries(types.map(type => [type, []]));
      for (const g of groups) {
        if (!object(g) || typeof g.tty !== 'string') throw new RxNormError();
        if (!types.includes(g.tty)) { if (relation) continue; throw new RxNormError(); }
        const list = g.conceptProperties ?? [];
        if (!Array.isArray(list)) throw new RxNormError();
        result[g.tty].push(...list.map(x => concept(x, g.tty)));
      }
      for (const type of types) result[type] = uniqueConcepts(result[type]);
      return result;
    }, ctx);
  }
  async function lookup(name, ctx) {
    const ids = await request('rxcui.json', { name, allsrc: '0', search: '0' }, body => {
      const raw = group(body, 'idGroup').rxnormId ?? [];
      if (!Array.isArray(raw) || raw.some(x => typeof x !== 'string' || !DIGITS.test(x))) throw new RxNormError();
      return [...new Set(raw)];
    }, ctx);
    let method = 'exact';
    let candidates = ids.map(rxcui => ({ rxcui, score: null, rank: null }));
    if (!candidates.length) {
      method = 'approximate';
      candidates = await request('approximateTerm.json', { term: name, maxEntries: '20', option: '1' }, body => {
        const raw = group(body, 'approximateGroup').candidate ?? [];
        if (!Array.isArray(raw) || raw.some(x => !object(x) || typeof x.rxcui !== 'string' || !DIGITS.test(x.rxcui))) throw new RxNormError();
        const seen = new Map();
        for (const row of raw) if (!seen.has(row.rxcui)) seen.set(row.rxcui, { rxcui: row.rxcui, score: typeof row.score === 'string' ? row.score : null, rank: typeof row.rank === 'string' ? row.rank : null });
        return [...seen.values()];
      }, ctx);
    }
    // Bound enrichment; never treat a truncated result as a unique match.
    const truncated = candidates.length > 30;
    candidates = candidates.slice(0, 30);
    const resolved = [];
    for (const candidate of candidates) resolved.push({ ...await properties(candidate.rxcui, ctx), score: candidate.score, rank: candidate.rank });
    return { method, candidates: resolved, truncated };
  }
  function ambiguous(original, search, ctx, message) {
    return { ...empty(original, 'ambiguous', message), candidates: search.candidates,
      match_method: search.method, candidates_truncated: search.truncated,
      candidate_list_may_be_incomplete: search.method === 'approximate' || search.truncated,
      retrieved_at: stamp(ctx) };
  }
  async function brandAmbiguous(original, selected, search, ctx, message) {
    // Product candidates retain ingredients, form and strength, unlike selecting a
    // single IN from a potentially multi-ingredient brand family.
    const products = (await related(selected.rxcui, ['SBD'], ctx)).SBD;
    if (!products.length) return ambiguous(original, search, ctx, message);
    return ambiguous(original, { ...search, candidates: products.slice(0, 30), truncated: search.truncated || products.length > 30 }, ctx, message);
  }
  async function resolve(original, selected, method, ctx, search) {
    if (!SUPPORTED.has(selected.term_type)) return ambiguous(original, search, ctx, 'This RxNorm term type needs a more specific drug identity.');
    let generic = selected, brand = null, ingredients = [], form = null;
    if (selected.term_type === 'IN') ingredients = [selected];
    else if (selected.term_type === 'MIN') {
      const r = await related(selected.rxcui, ['IN'], ctx);
      ingredients = r.IN;
      if (ingredients.length < 2) return ambiguous(original, search, ctx, 'Combination ingredients could not be established; clarify the product.');
    } else if (selected.term_type === 'BN') {
      brand = selected.name;
      const r = await related(selected.rxcui, ['IN', 'MIN'], ctx);
      if (r.IN.length === 1 && r.MIN.length === 0) { generic = r.IN[0]; ingredients = r.IN; }
      else if (r.MIN.length === 1 && r.IN.length >= 2) {
        const components = (await related(r.MIN[0].rxcui, ['IN'], ctx)).IN;
        if (!sameIngredients(r.IN, components) || components.length < 2) return brandAmbiguous(original, selected, search, ctx, 'The brand has conflicting or incomplete ingredient mappings. Specify the product.');
        generic = r.MIN[0]; ingredients = components;
      } else return brandAmbiguous(original, selected, search, ctx, 'The brand does not have one unambiguous ingredient mapping. Specify the product.');
      // A brand name alone does not establish a specific formulation, strength or route.
    } else {
      const types = selected.term_type === 'SBD' ? ['IN', 'DF', 'BN'] : ['IN', 'DF'];
      const r = await related(selected.rxcui, types, ctx);
      ingredients = r.IN;
      if (!ingredients.length) return ambiguous(original, search, ctx, 'Product ingredients are not available. Clarify the product.');
      if (selected.term_type === 'SBD') {
        const genericMatches = (await related(selected.rxcui, ['SCD'], ctx, 'tradename_of')).SCD;
        if (genericMatches.length !== 1) return ambiguous(original, search, ctx, 'The branded product does not have one unambiguous direct generic product mapping.');
        const genericRelated = await related(genericMatches[0].rxcui, ['IN', 'DF'], ctx);
        if (!sameIngredients(ingredients, genericRelated.IN)) return ambiguous(original, search, ctx, 'Branded and generic product ingredient mappings disagree.');
        if (r.DF.length > 1 || genericRelated.DF.length > 1 || (r.DF.length === 1 && genericRelated.DF.length === 1 && r.DF[0].rxcui !== genericRelated.DF[0].rxcui)) return ambiguous(original, search, ctx, 'Branded and generic product dosage forms are inconsistent.');
        generic = genericMatches[0];
        if (r.BN.length === 1) brand = r.BN[0].name;
        if (r.DF.length === 1 && genericRelated.DF.length === 1) form = r.DF[0];
      } else if (r.DF.length === 1) form = r.DF[0];
    }
    const confirmed = method === 'pharmacist_confirmed';
    return { ...empty(original, 'normalized', 'RxNorm concept identified; verify product, strength and route before clinical use.'),
      normalized_name: generic.name, rxcui: generic.rxcui,
      ingredients: ingredients.map(({ rxcui, name, term_type }) => ({ rxcui, name, term_type })),
      term_type: generic.term_type, brand_name: brand, route: form ? routeFromForm(form.name) : null,
      dosage_form: form ? form.name : null, dosage_form_rxcui: form ? form.rxcui : null,
      confidence: method === 'exact' ? 1 : 0, confidence_basis: method === 'exact' ? 'unique exact lexical match; not clinical certainty' : 'not calibrated for pharmacist-selected approximate match',
      match_method: method, clinical_identity_confirmed: false, pharmacist_selected_candidate: confirmed,
      matched_concept: { rxcui: selected.rxcui, name: selected.name, term_type: selected.term_type },
      identity_level: ['IN', 'MIN'].includes(generic.term_type) ? 'ingredient' : 'product',
      source_reference: `RxCUI ${generic.rxcui}; matched RxCUI ${selected.rxcui}`,
      concept_url: `${BASE}rxcui/${generic.rxcui}/properties.json`,
      is_combination: ingredients.length > 1, retrieved_at: stamp(ctx) };
  }
  async function normalize(original) {
    const name = validName(original);
    const ctx = { dates: [] };
    try {
      const search = await lookup(name, ctx);
      if (!search.candidates.length) return { ...empty(original, 'not_found', 'No active RxNorm match found; clarify or use another approved source.'), retrieved_at: stamp(ctx) };
      if (search.method !== 'exact' || search.candidates.length !== 1 || search.truncated) return ambiguous(original, search, ctx, 'Please clarify the medication and select a candidate; do not proceed with an uncertain identity.');
      return await resolve(original, search.candidates[0], 'exact', ctx, search);
    } catch (error) {
      if (!(error instanceof RxNormError)) throw error;
      return { ...empty(original, 'api_error', 'RxNorm lookup failed; do not use an unverified identity.'), retrieved_at: stamp(ctx) };
    }
  }
  async function confirmCandidate(original, rxcui, confirmed) {
    validName(original);
    if (confirmed !== true || typeof rxcui !== 'string' || !DIGITS.test(rxcui)) throw new TypeError('Explicit pharmacist confirmation and candidate RxCUI are required');
    // Revalidate against the currently returned candidate list, rather than
    // trusting a client-supplied RxCUI. This flag is not an authentication system.
    const listing = await normalize(original);
    if (listing.status === 'api_error') return listing;
    if (listing.status !== 'ambiguous') throw new TypeError('There is no ambiguous candidate to confirm');
    const ctx = { dates: listing.retrieved_at ? [listing.retrieved_at] : [] };
    try {
      let selected = listing.candidates.find(candidate => candidate.rxcui === rxcui);
      // A single approximate brand can itself expand to ambiguous product options.
      if (!selected && listing.candidates.length === 1 && listing.candidates[0].term_type === 'BN') {
        const expanded = await resolve(original, listing.candidates[0], 'pharmacist_confirmed', ctx,
          { method: listing.match_method, candidates: listing.candidates, truncated: listing.candidates_truncated });
        if (expanded.status === 'ambiguous') selected = expanded.candidates.find(candidate => candidate.rxcui === rxcui);
      }
      if (!selected) throw new TypeError('Selected RxCUI is not an available candidate');
      const current = await properties(selected.rxcui, ctx);
      if (current.name !== selected.name || current.term_type !== selected.term_type) throw new RxNormError();
      return await resolve(original, current, 'pharmacist_confirmed', ctx,
        { method: listing.match_method, candidates: listing.candidates, truncated: listing.candidates_truncated });
    } catch (error) {
      if (!(error instanceof RxNormError)) throw error;
      return { ...empty(original, 'api_error', 'RxNorm lookup failed; do not use an unverified identity.'), retrieved_at: stamp(ctx) };
    }
  }
  async function normalizeBatch(names) {
    if (!Array.isArray(names) || names.length > 50) throw new TypeError('A medication array of at most 50 names is required');
    names.forEach(validName);
    const results = new Array(names.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(batchConcurrency, names.length) }, async () => {
      while (next < names.length) { const index = next++; results[index] = await normalize(names[index]); }
    }));
    return results;
  }
  async function normalizeMedicationList(medications) {
    if (!object(medications) || !Array.isArray(medications.current_medications)) throw new TypeError('Target drug and current_medications array are required');
    validName(medications.target_drug);
    const all = await normalizeBatch([medications.target_drug, ...medications.current_medications]);
    return { target_drug: all[0], current_medications: all.slice(1), all_names_normalized: all.every(x => x.status === 'normalized') };
  }
  return Object.freeze({ normalize, normalizeBatch, normalizeMedicationList, confirmCandidate, clearCache: () => cache.clear() });
}
