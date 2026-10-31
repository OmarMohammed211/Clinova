import test from 'node:test';
import assert from 'node:assert/strict';
import { createMedicationResearch } from '../src/research/medication-research.js';
const med = id => ({ status: 'normalized', rxcui: id, normalized_name: `SYNTHETIC ${id}`, ingredients: [] });
const input = { target_drug: 'synthetic A', current_medications: ['synthetic B'], requested_route: 'IV' };
function services(status = 'normalized') {
  const calls = [];
  return { calls,
    rxnorm: { normalizeMedicationList: async value => { calls.push(['rxnorm', value]); return { target_drug: med('1'), current_medications: [{ ...med('2'), status }] }; } },
    labels: { search: async (value, options) => { calls.push(['labels', value, options]); return { status: 'needs_product_review', selected_label: null }; } },
    interactions: { evaluate: async value => { calls.push(['interactions', value]); return { pairs: [{ status: 'data_unavailable' }] }; } },
  };
}

test('normalizes all names before either source lookup, without producing a recommendation', async () => {
  const x = services(); const engine = createMedicationResearch(x); const out = await engine.research(input);
  assert.equal(x.calls[0][0], 'rxnorm'); assert.deepEqual(x.calls.slice(1).map(c => c[0]), ['labels','interactions']);
  assert.equal(x.calls[1][2].requestedRoute, 'IV'); assert.equal(out.status, 'research_only');
  assert.equal(out.labeling.selected_label, null); assert.equal(out.interactions.pairs[0].status, 'data_unavailable');
});

test('any unresolved identity blocks every clinical source lookup', async () => {
  for (const status of ['ambiguous','not_found','api_error']) {
    const x = services(status); const out = await createMedicationResearch(x).research(input);
    assert.equal(out.status, 'identity_unresolved'); assert.equal(out.labeling, null); assert.equal(x.calls.length, 1);
  }
});

test('rejects unexpected patient fields and incomplete normalization', async () => {
  const x = services(); const engine = createMedicationResearch(x);
  await assert.rejects(engine.research({ ...input, patient_name: 'do not send' }), /Invalid/);
  assert.equal(x.calls.length, 0);
  x.rxnorm.normalizeMedicationList = async () => ({ target_drug: med('1'), current_medications: [] });
  await assert.rejects(engine.research(input), /Invalid normalization/);
});

test('real modules interoperate using mocked external HTTP and fail closed when interaction source is missing', async () => {
  const { createRxNormService } = await import('../src/integrations/rxnorm-service.js');
  const { createDrugLabelService } = await import('../src/integrations/labels/service.js');
  const { createInteractionEngine } = await import('../src/interactions/engine.js');
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url.hostname);
    if (url.hostname === 'rxnav.nlm.nih.gov') {
      if (url.pathname.endsWith('/rxcui.json')) return { ok: true, json: async () => ({ idGroup: { rxnormId: [url.searchParams.get('name') === 'synthetic A' ? '101' : '102'] } }) };
      const id = url.pathname.match(/rxcui\/(\d+)\/properties/)[1];
      return { ok: true, json: async () => ({ properties: { rxcui: id, name: `SYNTHETIC ${id}`, tty: 'IN' } }) };
    }
    if (url.hostname === 'api.fda.gov') return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 });
    return new Response(JSON.stringify({ data: [{ setid: '12345678-1234-1234-1234-123456789abc', title: 'SYNTHETIC LABEL', spl_version: 1 }], metadata: { total_elements: 1, total_pages: 1 } }));
  };
  const rxnorm = createRxNormService({ fetchImpl, retryDelayMs: 0 });
  const labels = createDrugLabelService({ httpOptions: { fetchImpl, retryDelayMs: 0 } });
  const interactions = createInteractionEngine();
  const result = await createMedicationResearch({ rxnorm, labels, interactions }).research(input);
  assert.equal(result.status, 'research_only'); assert.equal(result.labeling.dailymed.status, 'available');
  assert.equal(result.labeling.selected_label, null); assert.equal(result.interactions.pairs[0].status, 'data_unavailable');
  assert.equal(urls.at(-1), 'dailymed.nlm.nih.gov');
});


test('a requested route conflicting with normalized target blocks all source lookups', async () => {
  const x = services();
  x.rxnorm.normalizeMedicationList = async () => ({ target_drug: { ...med('1'), route: 'oral' }, current_medications: [med('2')] });
  await assert.rejects(createMedicationResearch(x).research(input), /conflicts/);
  assert.equal(x.calls.length, 0);
});
