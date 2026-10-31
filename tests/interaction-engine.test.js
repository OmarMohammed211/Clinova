import test from 'node:test';
import assert from 'node:assert/strict';
import { createInteractionEngine } from '../src/interactions/engine.js';
const med = (id, ingredients = []) => ({ status: 'normalized', rxcui: id, normalized_name: `SYNTHETIC ${id}`, ingredients });
const a = med('1'), b = med('2'), c = med('3');
const provenance = { source: 'SYNTHETIC SOURCE', source_reference: 'synthetic-only', retrieved_at: '2026-01-01T00:00:00Z' };
const item = { ...provenance, severity: 'synthetic severity', classification_system: 'synthetic grades', lexi_grade: null,
  mechanism: null, clinical_effect: null, management: null, monitoring: null, supporting_text: 'Synthetic data only', verification_status: 'unverified' };
const source = fn => ({ supportsMedication: async () => true, lookupPair: fn });

test('checks each distinct pair and does not claim absence when source is unavailable', async () => {
  const e = createInteractionEngine();
  const out = await e.evaluate({ target_drug: a, current_medications: [b,c,a] });
  assert.equal(out.pairs.length, 3); assert.ok(out.pairs.every(p => p.status === 'data_unavailable'));
  assert.deepEqual(out.duplicate_rxcuis,['1']);
  await assert.rejects(e.evaluate({ target_drug: a, current_medications: [{ ...b, status: 'ambiguous' }] }), /normalized/);
});

test('no matching record remains distinct from source unavailable and interaction found', async () => {
  const e = createInteractionEngine({ source: source(async (x,y) => x.rxcui === '1' && y.rxcui === '2'
    ? { ...provenance, status: 'found', interactions: [item] }
    : x.rxcui === '1' ? { ...provenance, status: 'no_record' } : { status: 'unavailable' }) });
  const out = await e.evaluate({ target_drug: a, current_medications: [b,c] });
  assert.deepEqual(out.pairs.map(p => p.status), ['interaction_found','no_interaction_identified_in_available_sources','data_unavailable']);
  assert.equal(out.pairs[0].interactions[0].lexi_grade, null);
  assert.match(out.pairs[0].interactions[0].warning, /Unverified/);
  assert.match(out.pairs[1].warning, /not proof/);
});

test('native source classification is preserved and Lexicomp grade is never inferred', async () => {
  const lex = { ...item, source: 'Lexicomp', classification_system: 'Lexicomp Risk Rating', lexi_grade: 'X', supporting_text: 'Synthetic Lexicomp Risk Rating X' };
  const s = source(async () => ({ ...provenance, status: 'found', interactions: [lex] }));
  const unlicensed = createInteractionEngine({ source: s });
  assert.equal((await unlicensed.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].interactions[0].lexi_grade, null);
  const licensed = createInteractionEngine({ source: s, allowLexicompGrades: true });
  assert.equal((await licensed.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].interactions[0].lexi_grade, 'X');
  const dd = createInteractionEngine({ allowLexicompGrades: true, source: source(async () => ({ ...provenance, status: 'found', interactions: [{ ...lex, source: 'DDInter', classification_system: 'DDInter severity' }] })) });
  assert.equal((await dd.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].interactions[0].lexi_grade, null);
});

test('missing evidence, source failures and unsupported combinations fail closed', async () => {
  const invalid = createInteractionEngine({ source: source(async () => ({ ...provenance, status: 'found', interactions: [{ ...item, supporting_text: '' }] })) });
  assert.equal((await invalid.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].status, 'data_unavailable');
  const unsupported = createInteractionEngine({ source: { supportsMedication: async () => false, lookupPair: async () => { throw new Error('must not be called'); } } });
  const combo = med('8', [{ rxcui: '4', name: 'SYNTHETIC A' }, { rxcui: '5', name: 'SYNTHETIC B' }]);
  assert.equal((await unsupported.evaluate({ target_drug: a, current_medications: [combo] })).pairs[0].status, 'data_unavailable');
  await assert.rejects(unsupported.evaluate({ target_drug: combo, current_medications: [med('8')] }), /Conflicting ingredient/);
});

test('successful pair results cache while failures are retried on the next request', async () => {
  let count = 0, now = 1000;
  const e = createInteractionEngine({ source: source(async () => { count++; return { ...provenance, status:'no_record' }; }), now: () => now, cacheTtlMs: 20 });
  await e.evaluate({ target_drug: a, current_medications: [b] }); await e.evaluate({ target_drug: b, current_medications: [a] }); assert.equal(count, 1);
  now += 21; await e.evaluate({ target_drug: a, current_medications: [b] }); assert.equal(count, 2);
  e.clearCache(); await e.evaluate({ target_drug: a, current_medications: [b] }); assert.equal(count, 3);
});


test('a provider cannot automatically turn a source verification claim into pharmacist approval', async () => {
  const e = createInteractionEngine({ source: source(async () => ({ ...provenance, status: 'found', interactions: [{ ...item, verification_status: 'verified' }] })) });
  const record = (await e.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].interactions[0];
  assert.equal(record.source_verification_claim, 'verified'); assert.equal(record.verification_status, 'unverified');
});

test('unsupported grade and source timeouts fail safely', async () => {
  const lex = { ...item, source: 'Lexicomp', classification_system: 'Lexicomp Risk Rating', lexi_grade: 'X', supporting_text: 'Synthetic text without a grade' };
  const e = createInteractionEngine({ allowLexicompGrades: true, source: source(async () => ({ ...provenance, status: 'found', interactions: [lex] })) });
  assert.equal((await e.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].interactions[0].lexi_grade, null);
  const slow = createInteractionEngine({ timeoutMs: 5, source: source(async () => new Promise(() => {})) });
  assert.equal((await slow.evaluate({ target_drug: a, current_medications: [b] })).pairs[0].status, 'data_unavailable');
});
