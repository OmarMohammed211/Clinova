import test from 'node:test';
import assert from 'node:assert/strict';
import { createRxNormService } from '../src/integrations/rxnorm-service.js';

// Fixtures mirror RxNorm's documented response envelopes and representative
// terminology types. Tests do not depend on the remote service or real patients.
const IN = { rxcui: '32968', name: 'clopidogrel', tty: 'IN' };
const PIPE = { rxcui: '8339', name: 'piperacillin', tty: 'IN' };
const TAZO = { rxcui: '37617', name: 'tazobactam', tty: 'IN' };
const MIN = { rxcui: '74169', name: 'piperacillin / tazobactam', tty: 'MIN' };
const BRAND = { rxcui: '74170', name: 'Zosyn', tty: 'BN' };
const PLAVIX = { rxcui: '174742', name: 'Plavix', tty: 'BN' };
const SBD = { rxcui: '213169', name: 'clopidogrel 75 MG Oral Tablet [Plavix]', tty: 'SBD' };
const SCD = { rxcui: '309362', name: 'clopidogrel 75 MG Oral Tablet', tty: 'SCD' };
const DF = { rxcui: '317541', name: 'Oral Tablet', tty: 'DF' };
const exact = { clopidogrel: [IN.rxcui], Zosyn: [BRAND.rxcui], 'piperacillin / tazobactam': [MIN.rxcui],
  Plavix: [PLAVIX.rxcui], 'Plavix 75 mg': [SBD.rxcui], 'clopidogrel 75 mg': [SCD.rxcui], ambiguous: [IN.rxcui, SCD.rxcui] };
const all = [IN, PIPE, TAZO, MIN, BRAND, PLAVIX, SBD, SCD, DF];
function fixtureFetch({ errors = {}, delay = 0 } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url.toString());
    assert.equal(options.redirect, 'error');
    const path = url.pathname.replace('/REST/', '');
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (errors[path]) return errors[path](url, calls.length);
    if (path === 'rxcui.json') return response({ idGroup: { rxnormId: exact[url.searchParams.get('name')] ?? [] } });
    if (path === 'approximateTerm.json') {
      const term = url.searchParams.get('term');
      const candidates = term === 'clopidogerl' ? [{ rxcui: IN.rxcui, score: '14.22', rank: '1' }]
        : term === 'many' ? [{ rxcui: IN.rxcui, rank: '1' }, { rxcui: SCD.rxcui, rank: '1' }, { rxcui: IN.rxcui, rank: '1' }] : [];
      return response({ approximateGroup: { candidate: candidates } });
    }
    const match = /^rxcui\/(\d+)\/(properties|related)\.json$/.exec(path);
    if (!match) throw new Error('Unexpected request');
    const [, id, action] = match;
    if (action === 'properties') return response({ properties: all.find(x => x.rxcui === id) });
    const types = url.searchParams.has('rela') ? ['SCD'] : url.searchParams.get('tty').split(' ');
    const values = id === BRAND.rxcui ? [PIPE, TAZO, MIN]
      : id === MIN.rxcui ? [PIPE, TAZO]
      : id === SBD.rxcui ? [IN, SCD, DF, PLAVIX]
      : id === SCD.rxcui ? [IN, DF] : [];
    return response({ relatedGroup: { conceptGroup: types.map(tty => ({ tty, conceptProperties: values.filter(x => x.tty === tty) })) } });
  };
  return { fetchImpl, calls };
}
function response(body, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => body }; }
const service = opts => createRxNormService({ ...opts, retryDelayMs: 0 });

test('unique exact ingredient preserves original and does not invent a route or product', async () => {
  const mock = fixtureFetch(); const rx = service({ fetchImpl: mock.fetchImpl });
  const result = await rx.normalize(' clopidogrel ');
  assert.equal(result.original_input, ' clopidogrel ');
  assert.equal(result.status, 'normalized'); assert.equal(result.rxcui, IN.rxcui);
  assert.equal(result.normalized_name, 'clopidogrel'); assert.equal(result.term_type, 'IN');
  assert.equal(result.ingredients[0].rxcui, IN.rxcui); assert.equal(result.route, null);
  assert.equal(result.identity_level, 'ingredient'); assert.equal(result.clinical_identity_confirmed, false);
  assert.ok(result.retrieved_at); assert.equal(new URL(mock.calls[0]).searchParams.get('search'), '0');
});

test('brand combination maps to MIN only when the complete ingredient sets agree', async () => {
  const rx = service({ fetchImpl: fixtureFetch().fetchImpl });
  const result = await rx.normalize('Zosyn');
  assert.equal(result.status, 'normalized'); assert.equal(result.term_type, 'MIN');
  assert.equal(result.rxcui, MIN.rxcui); assert.equal(result.brand_name, 'Zosyn');
  assert.deepEqual(result.ingredients.map(x => x.rxcui).sort(), ['37617','8339']);
  assert.equal(result.matched_concept.rxcui, BRAND.rxcui); assert.equal(result.is_combination, true);
  assert.equal(result.route, null); assert.equal(result.dosage_form, null);
  const direct = await rx.normalize('piperacillin / tazobactam');
  assert.equal(direct.ingredients.length, 2); assert.equal(direct.rxcui, MIN.rxcui);
});

test('branded product maps to SCD while preserving the original SBD and dose form', async () => {
  const rx = service({ fetchImpl: fixtureFetch().fetchImpl });
  const result = await rx.normalize('Plavix 75 mg');
  assert.equal(result.status, 'normalized'); assert.equal(result.rxcui, SCD.rxcui);
  assert.equal(result.matched_concept.rxcui, SBD.rxcui); assert.equal(result.term_type, 'SCD');
  assert.equal(result.brand_name, 'Plavix'); assert.equal(result.route, 'oral');
  assert.equal(result.dosage_form, 'Oral Tablet'); assert.equal(result.ingredients[0].rxcui, IN.rxcui);
  const generic = await rx.normalize('clopidogrel 75 mg');
  assert.equal(generic.rxcui, SCD.rxcui); assert.equal(generic.route, 'oral');
});

test('exact multiple matches and approximate matches always require candidate selection', async () => {
  const rx = service({ fetchImpl: fixtureFetch().fetchImpl });
  const a = await rx.normalize('ambiguous');
  assert.equal(a.status, 'ambiguous'); assert.equal(a.rxcui, null); assert.equal(a.candidates.length, 2);
  const b = await rx.normalize('clopidogerl');
  assert.equal(b.status, 'ambiguous'); assert.equal(b.rxcui, null); assert.equal(b.candidates[0].name, 'clopidogrel');
  assert.equal(b.candidates[0].score, '14.22'); assert.equal(b.candidate_list_may_be_incomplete, true);
  const many = await rx.normalize('many'); assert.equal(many.candidates.length, 2);
  await assert.rejects(rx.confirmCandidate('clopidogrel', IN.rxcui, true), /no ambiguous candidate/);
  await assert.rejects(rx.confirmCandidate('clopidogerl', IN.rxcui, false), /Explicit/);
  await assert.rejects(rx.confirmCandidate('clopidogerl', SCD.rxcui, true), /not an available candidate/);
  const selected = await rx.confirmCandidate('clopidogerl', IN.rxcui, true);
  assert.equal(selected.status, 'normalized'); assert.equal(selected.match_method, 'pharmacist_confirmed');
  assert.equal(selected.pharmacist_selected_candidate, true); assert.equal(selected.clinical_identity_confirmed, false);
  assert.equal(selected.confidence, 0); // Not a calibrated probability.
});

test('no result and failures are distinct and never fabricate normalized identity', async () => {
  const mock = fixtureFetch(); const rx = service({ fetchImpl: mock.fetchImpl });
  const noResult = await rx.normalize('unrecognized'); assert.equal(noResult.status, 'not_found'); assert.equal(noResult.normalized_name, null);
  const bad = service({ fetchImpl: async () => response({ malformed: true }) });
  const failed = await bad.normalize('name'); assert.equal(failed.status, 'api_error'); assert.equal(failed.rxcui, null);
  await assert.rejects(rx.normalize(''), /Medication name/);
  await assert.rejects(rx.normalize('abc\nxyz'), /Medication name/);
});

test('malformed, incomplete, and conflicting mappings fail closed', async () => {
  const mock = fixtureFetch({ errors: { 'rxcui/74170/related.json': url => url.searchParams.get('tty') === 'SBD' ? response({ relatedGroup: { conceptGroup: [] } }) : response({ relatedGroup: { conceptGroup: [
    { tty: 'IN', conceptProperties: [PIPE, TAZO] }, { tty: 'MIN', conceptProperties: [MIN] }
  ] } }), 'rxcui/74169/related.json': () => response({ relatedGroup: { conceptGroup: [{ tty: 'IN', conceptProperties: [PIPE] }] } }) } });
  const rx = service({ fetchImpl: mock.fetchImpl });
  const mismatch = await rx.normalize('Zosyn'); assert.equal(mismatch.status, 'ambiguous'); assert.equal(mismatch.rxcui, null);
  const incomplete = await rx.normalize('piperacillin / tazobactam'); assert.equal(incomplete.status, 'ambiguous');
  const invalid = service({ fetchImpl: fixtureFetch({ errors: { 'rxcui/32968/properties.json': () => response({ properties: { rxcui: 'bad' } }) } }).fetchImpl });
  assert.equal((await invalid.normalize('clopidogrel')).status, 'api_error');
});

test('retry is bounded for transient HTTP errors, but not malformed responses', async () => {
  let calls = 0;
  const mock = fixtureFetch();
  const rx = service({ fetchImpl: async (...args) => { if (++calls < 3) return response({}, 503); return mock.fetchImpl(...args); }, maxAttempts: 3 });
  assert.equal((await rx.normalize('clopidogrel')).status, 'normalized'); assert.equal(calls, 4);
  let badCalls = 0;
  const bad = service({ fetchImpl: async () => { badCalls++; return response({ bad: true }); }, maxAttempts: 3 });
  assert.equal((await bad.normalize('anything')).status, 'api_error'); assert.equal(badCalls, 1);
  let forbidden = 0;
  const denied = service({ fetchImpl: async () => { forbidden++; return response({}, 400); }, maxAttempts: 3 });
  assert.equal((await denied.normalize('anything')).status, 'api_error'); assert.equal(forbidden, 1);
});

test('timeout also works with a fetch implementation that ignores abort', async () => {
  let calls = 0;
  const rx = service({ fetchImpl: async () => { calls++; return new Promise(() => {}); }, timeoutMs: 10, maxAttempts: 2 });
  assert.equal((await rx.normalize('drug')).status, 'api_error'); assert.equal(calls, 2);
});

test('cache expires, can be cleared, keeps retrieval timestamp, and does not cache errors', async () => {
  const mock = fixtureFetch(); let time = Date.parse('2026-01-01T00:00:00Z');
  const rx = service({ fetchImpl: mock.fetchImpl, now: () => time, cacheTtlMs: 1000 });
  const first = await rx.normalize('clopidogrel'); assert.equal(mock.calls.length, 2);
  time += 500; const second = await rx.normalize('clopidogrel'); assert.equal(mock.calls.length, 2); assert.equal(first.retrieved_at, second.retrieved_at);
  time += 501; await rx.normalize('clopidogrel'); assert.equal(mock.calls.length, 4);
  rx.clearCache(); await rx.normalize('clopidogrel'); assert.equal(mock.calls.length, 6);
  let attempts = 0;
  const flaky = service({ maxAttempts: 1, fetchImpl: async (...args) => { if (++attempts === 1) return response({}, 503); return mock.fetchImpl(...args); } });
  assert.equal((await flaky.normalize('clopidogrel')).status, 'api_error');
  assert.equal((await flaky.normalize('clopidogrel')).status, 'normalized');
});

test('batch keeps order and does not mark all names normalized when any is ambiguous', async () => {
  const rx = service({ fetchImpl: fixtureFetch().fetchImpl, batchConcurrency: 2 });
  const out = await rx.normalizeMedicationList({ target_drug: 'Zosyn', current_medications: ['clopidogerl', 'clopidogrel'] });
  assert.equal(out.target_drug.status, 'normalized'); assert.equal(out.current_medications[0].status, 'ambiguous');
  assert.equal(out.current_medications[1].original_input, 'clopidogrel'); assert.equal(out.all_names_normalized, false);
  await assert.rejects(rx.normalizeBatch(new Array(51).fill('drug')), /at most 50/);
  await assert.rejects(rx.normalizeMedicationList({ target_drug: 'drug' }), /current_medications/);
});


test('brand ambiguity exposes related branded products without selecting an ingredient', async () => {
  const base = fixtureFetch();
  const rx = service({ fetchImpl: async (url, opts) => {
    if (url.pathname.endsWith('/rxcui/174742/related.json')) {
      const tty = url.searchParams.get('tty');
      if (tty === 'IN MIN') return response({ relatedGroup: { conceptGroup: [
        { tty: 'IN', conceptProperties: [IN, PIPE] }, { tty: 'MIN', conceptProperties: [] }
      ] } });
      if (tty === 'SBD') return response({ relatedGroup: { conceptGroup: [{ tty: 'SBD', conceptProperties: [SBD] }] } });
    }
    return base.fetchImpl(url, opts);
  } });
  const result = await rx.normalize('Plavix');
  assert.equal(result.status, 'ambiguous'); assert.equal(result.candidates[0].rxcui, SBD.rxcui);
  const selected = await rx.confirmCandidate('Plavix', SBD.rxcui, true);
  assert.equal(selected.status, 'normalized'); assert.equal(selected.matched_concept.rxcui, SBD.rxcui);
  assert.equal(selected.pharmacist_selected_candidate, true);
});

test('route remains unknown for non-specific or potentially misleading dose forms', async () => {
  for (const name of ['Injection', 'Oral Inhalant', 'Intravenous / Intramuscular Injection']) {
    const base = fixtureFetch();
    const rx = service({ fetchImpl: async (url, opts) => {
      if (url.pathname.endsWith('/rxcui/309362/related.json')) return response({ relatedGroup: { conceptGroup: [
        { tty: 'IN', conceptProperties: [IN] }, { tty: 'DF', conceptProperties: [{ ...DF, name }] }
      ] } });
      return base.fetchImpl(url, opts);
    } });
    const result = await rx.normalize('clopidogrel 75 mg');
    assert.equal(result.dosage_form, name); assert.equal(result.route, null);
  }
});

test('too many exact candidates remain explicitly ambiguous and truncated', async () => {
  const rx = service({ fetchImpl: async url => {
    if (url.pathname.endsWith('/rxcui.json')) return response({ idGroup: { rxnormId: Array.from({ length: 31 }, (_, i) => String(i + 1)) } });
    const id = url.pathname.match(/rxcui\/(\d+)\/properties/)[1];
    return response({ properties: { rxcui: id, name: `Synthetic ${id}`, tty: 'IN' } });
  } });
  const result = await rx.normalize('synthetic');
  assert.equal(result.status, 'ambiguous'); assert.equal(result.candidates.length, 30);
  assert.equal(result.candidates_truncated, true); assert.equal(result.rxcui, null);
});


test('branded product with conflicting generic form cannot normalize', async () => {
  const base = fixtureFetch();
  const rx = service({ fetchImpl: async (url, opts) => {
    if (url.pathname.endsWith('/rxcui/309362/related.json')) return response({ relatedGroup: { conceptGroup: [
      { tty: 'IN', conceptProperties: [IN] }, { tty: 'DF', conceptProperties: [{ rxcui: '4444', name: 'Injection', tty: 'DF' }] }
    ] } });
    return base.fetchImpl(url, opts);
  } });
  const result = await rx.normalize('Plavix 75 mg');
  assert.equal(result.status, 'ambiguous'); assert.equal(result.rxcui, null);
});

test('combination clinical products retain every ingredient while preserving SCD identity', async () => {
  const synthetic = { rxcui: '888000', name: 'SYNTHETIC combination product', tty: 'SCD' };
  const rx = service({ fetchImpl: async url => {
    if (url.pathname.endsWith('/rxcui.json')) return response({ idGroup: { rxnormId: [synthetic.rxcui] } });
    if (url.pathname.endsWith('/properties.json')) return response({ properties: synthetic });
    return response({ relatedGroup: { conceptGroup: [
      { tty: 'IN', conceptProperties: [PIPE, TAZO] }, { tty: 'DF', conceptProperties: [] }
    ] } });
  } });
  const result = await rx.normalize('SYNTHETIC combination product');
  assert.equal(result.status, 'normalized'); assert.equal(result.term_type, 'SCD');
  assert.deepEqual(result.ingredients.map(x => x.rxcui).sort(), ['37617', '8339']);
  assert.equal(result.is_combination, true); assert.equal(result.route, null);
});

test('unsupported term types remain ambiguous even if directly selected', async () => {
  const rx = service({ fetchImpl: async url => {
    if (url.pathname.endsWith('/rxcui.json')) return response({ idGroup: { rxnormId: ['666'] } });
    return response({ properties: { rxcui: '666', name: 'SYNTHETIC unsupported', tty: 'PIN' } });
  } });
  assert.equal((await rx.normalize('synthetic')).status, 'ambiguous');
  assert.equal((await rx.confirmCandidate('synthetic', '666', true)).status, 'ambiguous');
});
