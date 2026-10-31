import test from 'node:test';
import assert from 'node:assert/strict';
import { cockcroftGault, ckdEpi2021, InputError } from '../src/calculations/renal.js';

const male = { age_years: 50, equation_sex: 'male', serum_creatinine_mg_dl: 1, weight_for_cg_kg: 70, weight_basis: 'actual' };
const female = { ...male, equation_sex: 'female' };

test('Cockcroft–Gault uses explicit clinician-selected weight and sex', () => {
  assert.equal(cockcroftGault(male).value, 87.5);
  assert.equal(cockcroftGault(female).value, 74.4);
  assert.equal(cockcroftGault({ ...male, weight_for_cg_kg: 60, weight_basis: 'adjusted' }).value, 75);
  assert.equal(cockcroftGault(male).unit, 'mL/min');
  assert.deepEqual(cockcroftGault(male).inputs, male);
});

test('CKD-EPI 2021 adult equation gives separate indexed results', () => {
  assert.equal(ckdEpi2021(male).value, 91.7);
  assert.equal(ckdEpi2021(female).value, 68.6);
  assert.equal(ckdEpi2021({ ...male, serum_creatinine_mg_dl: 0.5 }).value, 124.3);
  assert.equal(ckdEpi2021(female).unit, 'mL/min/1.73 m²');
});

test('missing, assumed, non-numeric or unsupported inputs fail closed', () => {
  for (const partial of [
    { age_years: undefined }, { age_years: 17 }, { age_years: 140 }, { age_years: '50' },
    { equation_sex: undefined }, { equation_sex: 'unknown' },
    { serum_creatinine_mg_dl: 0 }, { serum_creatinine_mg_dl: -1 }, { serum_creatinine_mg_dl: NaN },
    { serum_creatinine_mg_dl: '1' }, { weight_for_cg_kg: undefined }, { weight_for_cg_kg: 0 },
    { weight_for_cg_kg: Infinity }, { weight_basis: undefined }, { weight_basis: 'guessed' },
  ]) assert.throws(() => cockcroftGault({ ...male, ...partial }), InputError, JSON.stringify(partial));
  assert.throws(() => ckdEpi2021({ ...male, age_years: 17 }), InputError);
  assert.throws(() => ckdEpi2021({ ...male, equation_sex: null }), InputError);
  assert.throws(() => ckdEpi2021({ ...male, serum_creatinine_mg_dl: undefined }), InputError);
  assert.throws(() => cockcroftGault(null), InputError);
});

test('no height, weight choice, units or missing lab are inferred', () => {
  assert.throws(() => cockcroftGault({ age_years: 50, equation_sex: 'male', serum_creatinine_mg_dl: 1 }), InputError);
  assert.throws(() => ckdEpi2021({ age_years: 50, equation_sex: 'male', serum_creatinine_umol_l: 88.4 }), InputError);
});
