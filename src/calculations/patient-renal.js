import { InputError, cockcroftGaultUnrounded, ckdEpi2021Unrounded } from './renal.js';

const present = v => v !== null && v !== undefined;
const fixed = (n, places = 1) => {
  if (!Number.isFinite(n) || n <= 0) throw new InputError('Inputs cannot produce a valid positive estimate');
  const value = Number(n.toFixed(places));
  if (value <= 0) throw new InputError('Estimate is outside the representable range');
  return value;
};
function positive(value, name, allowZero = false) {
  if (present(value) && (typeof value !== 'number' || !Number.isFinite(value) || (allowZero ? value < 0 : value <= 0))) throw new InputError(`${name} must be a valid ${allowZero ? 'non-negative' : 'positive'} number`);
}
function checkEnum(value, allowed, name) {
  if (present(value) && !allowed.includes(value)) throw new InputError(`Unsupported ${name}`);
}

/**
 * Clinician-confirmed adult mathematical estimates only, never dosing advice.
 * No policy, equation sex, clinical status, unit, height or weight is assumed.
 * A boolean is NOT an authentication mechanism: caller must implement review.
 */
export function calculatePatientRenal(patient, options = {}) {
  if (!patient || typeof patient !== 'object' || Array.isArray(patient) || !options || typeof options !== 'object' || Array.isArray(options)) throw new InputError('Patient and options must be objects');
  const { age_years, weight_kg, height_cm, body_surface_area_m2, scr, pregnancy_status, renal_function_stability, dialysis_status } = patient;
  const { equation_sex, weight_policy, clinician_confirmed } = options;
  positive(age_years, 'age_years', true); positive(weight_kg, 'weight_kg'); positive(height_cm, 'height_cm'); positive(body_surface_area_m2, 'body_surface_area_m2');
  if (present(scr) && (typeof scr !== 'object' || Array.isArray(scr))) throw new InputError('scr must be an object');
  if (scr) { positive(scr.value, 'scr.value'); checkEnum(scr.unit, ['mg/dL', 'umol/L', 'µmol/L', 'μmol/L'], 'scr.unit'); }
  // Conservative input-error guardrails, not clinical normal ranges. Extreme
  // values require separate review rather than producing misleading estimates.
  if (present(weight_kg) && (weight_kg < 10 || weight_kg > 500)) throw new InputError('weight_kg exceeds supported range');
  if (present(height_cm) && (height_cm < 50 || height_cm > 250)) throw new InputError('height_cm exceeds supported range');
  if (present(body_surface_area_m2) && (body_surface_area_m2 < 0.3 || body_surface_area_m2 > 5)) throw new InputError('body_surface_area_m2 exceeds supported range');
  if (scr && present(scr.value) && scr.unit) {
    const mgdl = scr.unit === 'mg/dL' ? scr.value : scr.value / 88.4;
    if (mgdl < 0.05 || mgdl > 30) throw new InputError('scr exceeds supported range; review value and unit');
  }
  checkEnum(equation_sex, ['male', 'female'], 'equation_sex');
  checkEnum(pregnancy_status, ['pregnant', 'not_pregnant', 'unknown'], 'pregnancy_status');
  checkEnum(renal_function_stability, ['stable', 'unstable', 'non_steady_state', 'unknown'], 'renal_function_stability');
  checkEnum(dialysis_status, ['none', 'HD', 'CRRT', 'PD', 'unknown'], 'dialysis_status');
  if (present(clinician_confirmed) && typeof clinician_confirmed !== 'boolean') throw new InputError('clinician_confirmed must be boolean');
  if (present(weight_policy)) {
    if (typeof weight_policy !== 'object' || Array.isArray(weight_policy)) throw new InputError('weight_policy must be an object');
    checkEnum(weight_policy.method, ['actual', 'ideal', 'adjusted', 'clinician_selected'], 'weight_policy.method');
    if (present(weight_policy.reason) && (typeof weight_policy.reason !== 'string' || !weight_policy.reason.trim() || weight_policy.reason.length > 500)) throw new InputError('weight_policy.reason must be a non-empty string');
    positive(weight_policy.selected_weight_kg, 'weight_policy.selected_weight_kg');
    if (present(weight_policy.selected_weight_kg) && (weight_policy.selected_weight_kg < 10 || weight_policy.selected_weight_kg > 500)) throw new InputError('selected_weight_kg exceeds supported range');
    if (present(weight_policy.selected_weight_kg) && weight_policy.method !== 'clinician_selected') throw new InputError('selected_weight_kg is only allowed with clinician_selected');
  }
  const result = { calculation_status: 'incomplete', ibw_kg: null, adj_bw_kg: null, dosing_weight_kg: null,
    dosing_weight_method: null, dosing_weight_reason: null, cockcroft_gault_crcl_ml_min: null,
    ckd_epi_2021_egfr_ml_min_1_73m2: null, body_surface_area_m2: null, body_surface_area_method: null, ckd_epi_2021_absolute_egfr_ml_min: null,
    warnings: ['Estimates only; not a patient-specific dose recommendation.', 'Indexed CKD-EPI eGFR and Cockcroft–Gault CrCl are not interchangeable for drug dosing.'], missing_parameters: [] };
  const missing = name => { if (!result.missing_parameters.includes(name)) result.missing_parameters.push(name); };
  if (!present(age_years)) missing('age_years');
  if (!present(equation_sex)) missing('equation_sex');
  if (!present(weight_kg)) missing('weight_kg');
  if (!present(height_cm)) missing('height_cm');
  if (!scr || !present(scr.value)) missing('scr.value');
  if (!scr || !present(scr.unit)) missing('scr.unit');
  if (!pregnancy_status || pregnancy_status === 'unknown') missing('pregnancy_status');
  if (!renal_function_stability || renal_function_stability === 'unknown') missing('renal_function_stability');
  if (!dialysis_status || dialysis_status === 'unknown') missing('dialysis_status');
  if (!weight_policy || !weight_policy.method) missing('weight_policy.method');
  if (!weight_policy || !weight_policy.reason) missing('weight_policy.reason');
  if (weight_policy?.method === 'clinician_selected' && !present(weight_policy.selected_weight_kg)) missing('weight_policy.selected_weight_kg');
  if (clinician_confirmed !== true) { result.calculation_status = 'requires_confirmation'; result.warnings.push('A clinician must confirm all inputs and choices before calculation.'); return result; }

  let special = false;
  if (present(age_years) && age_years < 18) { special = true; result.warnings.push('Pediatric patient: separate validated pediatric pathway required.'); }
  if (present(age_years) && age_years >= 140) { special = true; result.warnings.push('Cockcroft–Gault is not supported for age 140 years or greater.'); }
  if (pregnancy_status === 'pregnant') { special = true; result.warnings.push('Pregnancy: separate validated pregnancy pathway required.'); }
  if (['unstable','non_steady_state'].includes(renal_function_stability)) { special = true; result.warnings.push('Unstable serum creatinine or non-steady-state renal function: standard estimates may be misleading.'); }
  if (['HD','CRRT','PD'].includes(dialysis_status)) { special = true; result.warnings.push(`${dialysis_status}: separate dialysis-specific assessment is required; these estimates are not a dialysis dosing pathway.`); }
  if (special) { result.calculation_status = 'special_population'; return result; }
  // Do not calculate before ruling out pediatric, pregnancy, dialysis or unstable renal function.
  if (!present(age_years) || !pregnancy_status || pregnancy_status === 'unknown' || !dialysis_status || dialysis_status === 'unknown' || !renal_function_stability || renal_function_stability === 'unknown') {
    result.warnings.push('Age and explicit pregnancy, dialysis and kidney-function stability assessments are required before estimates.');
    return result;
  }
  let ibw;
  if (present(height_cm) && present(equation_sex)) {
    if (height_cm < 152.4) { missing('validated_ibw_method_for_height_below_152.4_cm'); result.warnings.push('Devine extrapolation below 5 feet is not supported here; obtain a separately validated method.'); }
    else {
      ibw = (equation_sex === 'female' ? 45.5 : 50) + 2.3 * (height_cm / 2.54 - 60);
      result.ibw_kg = fixed(ibw);
      if (present(weight_kg)) {
        result.adj_bw_kg = fixed(ibw + 0.4 * (weight_kg - ibw));
        if (weight_kg < ibw) result.warnings.push('Actual weight is below calculated IBW; assess whether an adjusted-weight method is appropriate.');
      }
    }
  }
  let doseWeight;
  if (weight_policy?.method && weight_policy.reason) {
    if (weight_policy.method === 'actual' && present(weight_kg)) doseWeight = weight_kg;
    if (weight_policy.method === 'ideal' && present(ibw)) doseWeight = ibw;
    if (weight_policy.method === 'adjusted' && present(ibw) && present(weight_kg)) doseWeight = ibw + 0.4 * (weight_kg - ibw);
    if (weight_policy.method === 'clinician_selected' && present(weight_policy.selected_weight_kg)) doseWeight = weight_policy.selected_weight_kg;
    if (present(doseWeight)) {
      result.dosing_weight_kg = doseWeight; // Exact unrounded weight used by Cockcroft–Gault.
      result.dosing_weight_method = weight_policy.method;
      result.dosing_weight_reason = weight_policy.reason;
    }
  }
  let creatinine;
  if (scr && present(scr.value) && present(scr.unit)) {
    creatinine = scr.unit === 'mg/dL' ? scr.value : scr.value / 88.4;
    if (!Number.isFinite(creatinine) || creatinine <= 0) throw new InputError('Invalid converted creatinine');
    result.serum_creatinine_used_mg_dl = creatinine; // Not rounded before equations.
    result.serum_creatinine_original = { value: scr.value, unit: scr.unit };
  }
  if (present(creatinine) && present(equation_sex)) {
    const common = { age_years, equation_sex, serum_creatinine_mg_dl: creatinine };
    const indexed = ckdEpi2021Unrounded(common);
    result.ckd_epi_2021_egfr_ml_min_1_73m2 = fixed(indexed);
    if (present(doseWeight)) result.cockcroft_gault_crcl_ml_min = fixed(cockcroftGaultUnrounded({ ...common, weight_for_cg_kg: doseWeight, weight_basis: weight_policy.method === 'clinician_selected' ? 'other_clinician_selected' : weight_policy.method }));
    let bsa;
    if (present(body_surface_area_m2)) {
      bsa = body_surface_area_m2;
      result.body_surface_area_method = 'clinician_confirmed_input';
      result.warnings.push('Absolute CKD-EPI eGFR uses the clinician-confirmed BSA input; check its source and applicability.');
    } else if (present(height_cm) && present(weight_kg)) {
      bsa = Math.sqrt(height_cm * weight_kg / 3600);
      result.body_surface_area_method = 'Mosteller_actual_weight';
      result.warnings.push('Absolute CKD-EPI eGFR uses Mosteller BSA and actual weight; applicability to drug dosing requires clinical review.');
    }
    if (present(bsa)) {
      result.body_surface_area_m2 = bsa; // Preserve exact BSA used for de-indexing.
      result.ckd_epi_2021_absolute_egfr_ml_min = fixed(indexed * bsa / 1.73);
    }
  }
  if (!result.missing_parameters.length && result.ibw_kg !== null && result.adj_bw_kg !== null && result.dosing_weight_kg !== null && result.cockcroft_gault_crcl_ml_min !== null && result.ckd_epi_2021_egfr_ml_min_1_73m2 !== null) result.calculation_status = 'complete';
  return result;
}
