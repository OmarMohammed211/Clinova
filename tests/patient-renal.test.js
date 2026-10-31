import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePatientRenal } from '../src/calculations/patient-renal.js';
import { InputError } from '../src/calculations/renal.js';

const adult = { age_years: 50, weight_kg: 70, height_cm: 170, scr: { value: 1, unit: 'mg/dL' }, pregnancy_status: 'not_pregnant', renal_function_stability: 'stable', dialysis_status: 'none' };
const options = { clinician_confirmed: true, equation_sex: 'male', weight_policy: { method: 'actual', reason: 'Explicit test selection' } };

test('adult male reference calculations include indexed and de-indexed estimates', () => {
  const x = calculatePatientRenal(adult, options);
  assert.equal(x.calculation_status, 'complete'); assert.equal(x.ibw_kg, 65.9); assert.equal(x.adj_bw_kg, 67.6);
  assert.equal(x.dosing_weight_kg, 70); assert.equal(x.dosing_weight_method, 'actual');
  assert.equal(x.dosing_weight_reason, 'Explicit test selection'); assert.equal(x.cockcroft_gault_crcl_ml_min, 87.5);
  assert.equal(x.ckd_epi_2021_egfr_ml_min_1_73m2, 91.7); assert.equal(Number(x.body_surface_area_m2.toFixed(3)), 1.818);
  assert.equal(x.body_surface_area_method, 'Mosteller_actual_weight');
  assert.equal(x.ckd_epi_2021_absolute_egfr_ml_min, 96.4); assert.deepEqual(x.missing_parameters, []);
});

test('adult female and five-foot boundary Devine and adjusted weights', () => {
  const x = calculatePatientRenal({ ...adult, height_cm: 152.4 }, { ...options, equation_sex: 'female' });
  assert.equal(x.ibw_kg, 45.5); assert.equal(x.adj_bw_kg, 55.3);
  assert.equal(x.cockcroft_gault_crcl_ml_min, 74.4); assert.equal(x.ckd_epi_2021_egfr_ml_min_1_73m2, 68.6);
  const y = calculatePatientRenal({ ...adult, height_cm: 177.8, weight_kg: 100 }, options);
  assert.equal(y.ibw_kg, 73); assert.equal(y.adj_bw_kg, 83.8);
});

test('weight choice is explicit and each policy is separately traceable', () => {
  const run = method => calculatePatientRenal(adult, { ...options, weight_policy: { method, reason: 'Selected by clinician' } });
  assert.equal(run('actual').cockcroft_gault_crcl_ml_min, 87.5);
  assert.equal(run('ideal').cockcroft_gault_crcl_ml_min, 82.4);
  assert.equal(run('adjusted').cockcroft_gault_crcl_ml_min, 84.5);
  const custom = calculatePatientRenal(adult, { ...options, weight_policy: { method: 'clinician_selected', selected_weight_kg: 60, reason: 'Clinician supplied' } });
  assert.equal(custom.dosing_weight_kg, 60); assert.equal(custom.cockcroft_gault_crcl_ml_min, 75);
  const unspecified = calculatePatientRenal(adult, { clinician_confirmed: true, equation_sex: 'male' });
  assert.equal(unspecified.calculation_status, 'incomplete'); assert.equal(unspecified.cockcroft_gault_crcl_ml_min, null);
  assert.ok(unspecified.missing_parameters.includes('weight_policy.method'));
  assert.equal(unspecified.ckd_epi_2021_egfr_ml_min_1_73m2, 91.7);
});

test('SCr conversion only occurs with explicit unit and no prior rounding', () => {
  const converted = calculatePatientRenal({ ...adult, scr: { value: 88.4, unit: 'µmol/L' } }, options);
  assert.equal(converted.serum_creatinine_used_mg_dl, 1); assert.equal(converted.cockcroft_gault_crcl_ml_min, 87.5);
  assert.equal(converted.serum_creatinine_original.unit, 'µmol/L');
  const missing = calculatePatientRenal({ ...adult, scr: { value: 88.4, unit: null } }, options);
  assert.equal(missing.calculation_status, 'incomplete'); assert.ok(missing.missing_parameters.includes('scr.unit'));
  assert.equal(missing.cockcroft_gault_crcl_ml_min, null); assert.equal(missing.ckd_epi_2021_egfr_ml_min_1_73m2, null);
});

test('missing height does not assume height or prevent independent adult estimates', () => {
  const x = calculatePatientRenal({ ...adult, height_cm: null }, options);
  assert.equal(x.calculation_status, 'incomplete'); assert.equal(x.ibw_kg, null); assert.equal(x.adj_bw_kg, null);
  assert.equal(x.body_surface_area_m2, null); assert.equal(x.ckd_epi_2021_absolute_egfr_ml_min, null);
  assert.equal(x.cockcroft_gault_crcl_ml_min, 87.5); assert.ok(x.missing_parameters.includes('height_cm'));
  const y = calculatePatientRenal({ ...adult, height_cm: 152.3 }, { ...options, weight_policy: { method: 'ideal', reason: 'test' } });
  assert.equal(y.calculation_status, 'incomplete'); assert.equal(y.ibw_kg, null); assert.equal(y.cockcroft_gault_crcl_ml_min, null);
  assert.ok(y.warnings.some(w => w.includes('below 5 feet')));
});

test('special populations or unstable renal function block adult estimates', () => {
  for (const overrides of [{ age_years: 17 }, { age_years: 140 }, { pregnancy_status: 'pregnant' }, { dialysis_status: 'HD' }, { dialysis_status: 'CRRT' }, { dialysis_status: 'PD' }, { renal_function_stability: 'unstable' }, { renal_function_stability: 'non_steady_state' }]) {
    const x = calculatePatientRenal({ ...adult, ...overrides }, options);
    assert.equal(x.calculation_status, 'special_population', JSON.stringify(overrides));
    assert.equal(x.ibw_kg, null); assert.equal(x.cockcroft_gault_crcl_ml_min, null); assert.equal(x.ckd_epi_2021_egfr_ml_min_1_73m2, null);
  }
  for (const field of ['pregnancy_status','dialysis_status','renal_function_stability']) {
    const x = calculatePatientRenal({ ...adult, [field]: null }, options);
    assert.equal(x.calculation_status, 'incomplete'); assert.ok(x.missing_parameters.includes(field));
    assert.equal(x.cockcroft_gault_crcl_ml_min, null);
  }
});

test('confirmation and explicit equation sex are required', () => {
  const x = calculatePatientRenal(adult, { ...options, clinician_confirmed: false });
  assert.equal(x.calculation_status, 'requires_confirmation'); assert.equal(x.ibw_kg, null);
  const y = calculatePatientRenal({ ...adult, sex: 'female' }, { ...options, equation_sex: null });
  assert.equal(y.calculation_status, 'incomplete'); assert.ok(y.missing_parameters.includes('equation_sex')); assert.equal(y.ckd_epi_2021_egfr_ml_min_1_73m2, null);
});

test('invalid units, numbers and policy options are rejected', () => {
  for (const change of [{ age_years: -1 }, { age_years: NaN }, { weight_kg: 0 }, { height_cm: -1 }, { scr: { value: -1, unit: 'mg/dL' } }, { scr: { value: 1, unit: 'unknown' } }, { dialysis_status: 'normal' }]) {
    assert.throws(() => calculatePatientRenal({ ...adult, ...change }, options), InputError);
  }
  for (const option of [{ ...options, equation_sex: 'other' }, { ...options, weight_policy: { method: 'auto', reason: 'test' } }, { ...options, weight_policy: { method: 'actual', reason: 'test', selected_weight_kg: 70 } }]) assert.throws(() => calculatePatientRenal(adult, option), InputError);
});

test('adult age boundaries and exact chosen weight remain explicit', () => {
  const start = calculatePatientRenal({ ...adult, age_years: 18 }, options);
  assert.equal(start.calculation_status, 'complete');
  const near = calculatePatientRenal({ ...adult, age_years: 139 }, options);
  assert.equal(near.calculation_status, 'complete'); assert.equal(near.cockcroft_gault_crcl_ml_min, 1);
  const chosen = calculatePatientRenal(adult, { ...options, weight_policy: { method: 'clinician_selected', selected_weight_kg: 70.045, reason: 'Synthetic selection' } });
  assert.equal(chosen.dosing_weight_kg, 70.045);
});

test('unknown status or unconfirmed missing inputs never turn into normal assumptions', () => {
  const x = calculatePatientRenal({ ...adult, dialysis_status: 'unknown' }, options);
  assert.equal(x.calculation_status, 'incomplete'); assert.equal(x.ckd_epi_2021_egfr_ml_min_1_73m2, null);
  const y = calculatePatientRenal({}, {});
  assert.equal(y.calculation_status, 'requires_confirmation'); assert.ok(y.missing_parameters.includes('scr.unit'));
  assert.ok(y.missing_parameters.includes('dialysis_status')); assert.equal(y.dosing_weight_kg, null);
});


test('explicit reviewed BSA can de-index eGFR even when height is unavailable', () => {
  const x = calculatePatientRenal({ ...adult, height_cm: null, body_surface_area_m2: 2.0 }, options);
  assert.equal(x.calculation_status, 'incomplete'); assert.equal(x.ibw_kg, null);
  assert.equal(x.body_surface_area_m2, 2.0); assert.equal(x.body_surface_area_method, 'clinician_confirmed_input');
  assert.equal(x.ckd_epi_2021_absolute_egfr_ml_min, 106.0);
  assert.throws(() => calculatePatientRenal({ ...adult, body_surface_area_m2: -1 }, options), InputError);
});
