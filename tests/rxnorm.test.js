import test from 'node:test';
import assert from 'node:assert/strict';
import { findDrugCandidates } from '../src/integrations/rxnorm.js';

const reply = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });

test('approximate matches are candidates, never automatic normalization', async () => {
  let requestUrl;
  const result = await findDrugCandidates(' test drug ', { fetchImpl: async (url, options) => {
    requestUrl = url;
    assert.equal(options.redirect, 'error');
    return { ok: true, json: async () => ({ approximateGroup: { candidate: [{ rxcui: '123', name: 'Test', score: '90' }, { rxcui: '456', name: 'Other' }] } }) };
  } });
  assert.equal(requestUrl.host, 'rxnav.nlm.nih.gov');
  assert.equal(requestUrl.searchParams.get('term'), 'test drug');
  assert.equal(result.status, 'confirmation_required');
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[0].rxcui, '123');
});

test('empty result is not found rather than a fabricated match', async () => {
  const result = await findDrugCandidates('unknown', { fetchImpl: reply({ approximateGroup: {} }) });
  assert.equal(result.status, 'not_found');
  assert.deepEqual(result.candidates, []);
});

test('network failure, invalid response and invalid input are explicit errors', async () => {
  await assert.rejects(findDrugCandidates('', { fetchImpl: reply({}) }), TypeError);
  await assert.rejects(findDrugCandidates('x'.repeat(201), { fetchImpl: reply({}) }), TypeError);
  await assert.rejects(findDrugCandidates('drug', { fetchImpl: async () => { throw new Error('sensitive network detail'); } }), /RxNorm unavailable/);
  await assert.rejects(findDrugCandidates('drug', { fetchImpl: reply({}, false, 503) }), /503/);
  await assert.rejects(findDrugCandidates('drug', { fetchImpl: reply({}) }), /Invalid RxNorm response/);
  await assert.rejects(findDrugCandidates('drug', { fetchImpl: reply({ approximateGroup: { candidate: [{ rxcui: 'bad' }] } }) }), /Invalid RxNorm response/);
  await assert.rejects(findDrugCandidates('drug', { fetchImpl: async () => ({ ok: true, json: async () => { throw new Error('bad JSON'); } }) }), /Invalid RxNorm response/);
});
