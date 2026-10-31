/**
 * Adult creatinine-based estimates, NOT dosing recommendations.
 * Inputs must be explicitly supplied in the units in each property name.
 * Equation sex and the weight for Cockcroft-Gault must be selected by a clinician;
 * no patient parameter, weight-selection rule, or creatinine rounding is assumed.
 */
class InputError extends Error {
  constructor(message) { super(message); this.name = 'InputError'; }
}

function validateCommon(input, maxAge) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Patient inputs are required');
  const { age_years, equation_sex, serum_creatinine_mg_dl } = input;
  if (!Number.isFinite(age_years) || age_years < 18 || (maxAge && age_years >= maxAge)) {
    throw new InputError(maxAge ? 'age_years must be a number from 18 to less than 140' : 'age_years must be a number of at least 18');
  }
  if (equation_sex !== 'female' && equation_sex !== 'male') throw new InputError('equation_sex must be explicitly selected as female or male');
  if (!Number.isFinite(serum_creatinine_mg_dl) || serum_creatinine_mg_dl <= 0) throw new InputError('serum_creatinine_mg_dl must be a positive number');
}

function rounded(value) {
  if (!Number.isFinite(value) || value <= 0) throw new InputError('Inputs cannot produce a valid estimate');
  const result = Number(value.toFixed(1));
  if (!Number.isFinite(result) || result <= 0) throw new InputError('Estimate is outside the representable range');
  return result;
}

export function cockcroftGaultUnrounded(input) {
  validateCommon(input, 140);
  const { age_years, equation_sex, serum_creatinine_mg_dl, weight_for_cg_kg, weight_basis } = input;
  if (!Number.isFinite(weight_for_cg_kg) || weight_for_cg_kg <= 0) throw new InputError('weight_for_cg_kg must be a positive number');
  if (!['actual', 'ideal', 'adjusted', 'other_clinician_selected'].includes(weight_basis)) throw new InputError('weight_basis must be explicitly selected');
  const value = ((140 - age_years) * weight_for_cg_kg / (72 * serum_creatinine_mg_dl)) * (equation_sex === 'female' ? 0.85 : 1);
  if (!Number.isFinite(value) || value <= 0) throw new InputError('Inputs cannot produce a valid estimate');
  return value;
}

export function cockcroftGault(input) {
  const value = cockcroftGaultUnrounded(input);
  const { age_years, equation_sex, serum_creatinine_mg_dl, weight_for_cg_kg, weight_basis } = input;
  return { method: 'Cockcroft-Gault', value: rounded(value), unit: 'mL/min', inputs: { age_years, equation_sex, serum_creatinine_mg_dl, weight_for_cg_kg, weight_basis }, limitations: 'Estimate only; the clinician must assess applicability, including kidney function stability and weight selection. Not a dose recommendation.' };
}

export function ckdEpi2021Unrounded(input) {
  validateCommon(input);
  const { age_years, equation_sex, serum_creatinine_mg_dl } = input;
  const female = equation_sex === 'female';
  const k = female ? 0.7 : 0.9;
  const alpha = female ? -0.241 : -0.302;
  const ratio = serum_creatinine_mg_dl / k;
  const value = 142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.2) * Math.pow(0.9938, age_years) * (female ? 1.012 : 1);
  if (!Number.isFinite(value) || value <= 0) throw new InputError('Inputs cannot produce a valid estimate');
  return value;
}

export function ckdEpi2021(input) {
  const value = ckdEpi2021Unrounded(input);
  const { age_years, equation_sex, serum_creatinine_mg_dl } = input;
  return { method: 'CKD-EPI 2021 creatinine', value: rounded(value), unit: 'mL/min/1.73 m²', inputs: { age_years, equation_sex, serum_creatinine_mg_dl }, limitations: 'Adult indexed estimate only; clinician must assess applicability. Not interchangeable with Cockcroft-Gault for dosing and not a dose recommendation.' };
}

export { InputError };
