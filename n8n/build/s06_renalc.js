// n8n Code node: "Renal Function Assessment" (Run Once for All Items)
// Faithful port of src/calculations/renal.js (Cockcroft-Gault + CKD-EPI 2021)
// combined with the fail-closed applicability gates of
// src/calculations/patient-renal.js. The code never assumes a height, never
// auto-selects a dosing weight, never converts a value by magnitude, and never
// produces a dose recommendation.
const first = $input.first().json;
const patient = first.patient || {};

const STATUS = {
  ok: 'calculated',
  incomplete: 'incomplete_missing_parameters',
  special: 'special_population_no_adult_estimates',
  pending: 'requires_clinician_confirmation',
};

const warnings = [];
const missing = [];

function num(v) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return Number.isFinite(n) ? n : null;
}

function rounded(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const r = Number(value.toFixed(1));
  return Number.isFinite(r) && r > 0 ? r : null;
}

const age = num(patient.age_years);
const sex = patient.sex === 'male' || patient.sex === 'female' ? patient.sex : null;
const weightKg = num(patient.weight_kg);
const heightCm = num(patient.height_cm);
const scrRaw = patient.scr && num(patient.scr.value);
const scrUnit = String((patient.scr && patient.scr.unit) || '').toLowerCase();

// Explicit-unit conversion only (mg/dL kept verbatim; µmol/L variants / 88.4
// exactly like the tested patient renal engine — no magnitude guessing).
let scrMgDl = null;
let scrConverted = false;
if (scrRaw !== null && scrRaw > 0) {
  if (['mg/dl', 'mg'].includes(scrUnit)) {
    scrMgDl = scrRaw;
  } else if (['umol/l', 'µmol/l', 'μmol/l'].includes(scrUnit)) {
    scrMgDl = scrRaw / 88.4;
    scrConverted = true;
  } else {
    warnings.push('Serum creatinine unit "' + (patient.scr && patient.scr.unit) + '" is not supported; equation not evaluated.');
  }
} else if (patient.scr && patient.scr.value !== null && patient.scr.value !== undefined) {
  warnings.push('Serum creatinine value could not be parsed as a number.');
}

if (sex === null) missing.push('equation_sex (explicit male/female selection)');
if (age === null) missing.push('age_years');
else if (age < 18) { missing.push('adult age (paediatric patients are out of scope)'); }
else if (age >= 140) warnings.push('age_years is implausibly high; equations not evaluated.');
if (age !== null && age >= 18 && age < 140 && sex === null) missing.push('equation_sex');
if (weightKg === null) missing.push('weight_kg (for Cockcroft-Gault)');
if (scrMgDl === null) missing.push('serum_creatinine_mg_dl');

// Fail-closed applicability gates (patient-renal semantics: unknown never
// implies normal).
const pregnancy = String(patient.pregnancy_status || 'unknown');
const dialysis = String(patient.dialysis_status || 'unknown');
const stability = String(patient.renal_function_stability || 'unknown');

let status = STATUS.ok;
let blockedReason = '';

if (age !== null && age < 18) {
  status = STATUS.special;
  blockedReason = 'Paediatric patient: adult equations are not applicable.';
} else if (age !== null && age >= 140) {
  status = STATUS.incomplete;
  blockedReason = 'age_years is outside the supported adult range (<140).';
} else if (sex === null) {
  status = STATUS.incomplete;
  blockedReason = 'Equation sex must be explicitly selected as male or female.';
} else if (pregnancy === 'pregnant') {
  status = STATUS.special;
  blockedReason = 'Pregnancy: estimates reserved for non-pregnant adults; specialist guidance required.';
} else if (pregnancy === 'unknown' && sex === 'female') {
  status = STATUS.incomplete;
  blockedReason = 'Pregnancy status unknown; the engine never assumes non-pregnancy.';
} else if (['HD', 'CRRT', 'PD'].includes(dialysis)) {
  status = STATUS.special;
  blockedReason = 'Patient on dialysis (' + dialysis + '): creatinine-based equations are not interpretable; use the dosing table.';
} else if (dialysis === 'unknown') {
  status = STATUS.incomplete;
  blockedReason = 'Dialysis status unknown; the engine never assumes none.';
} else if (stability === 'unstable' || stability === 'non_steady_state') {
  status = STATUS.incomplete;
  blockedReason = 'Kidney function not in steady state: creatinine-based estimates are not reliable.';
} else if (stability === 'unknown') {
  status = STATUS.incomplete;
  blockedReason = 'Kidney function stability unknown; the engine never assumes stable.';
}

// Inputs themselves incomplete (distinct from the applicability gates above):
// without an adult age and a creatinine with a supported unit neither equation
// can run, so the status must not report "calculated".
if (status === STATUS.ok) {
  if (age === null) {
    status = STATUS.incomplete;
    blockedReason = 'Age is missing; creatinine-based equations were not evaluated.';
  } else if (scrMgDl === null) {
    status = STATUS.incomplete;
    blockedReason = 'Serum creatinine with a supported unit (mg/dL or µmol/L) was not provided; equations were not evaluated.';
  }
}

const assessment = {
  calculation_status: status,
  blocked_reason: blockedReason,
  inputs: {
    age_years: age,
    equation_sex: sex,
    weight_kg: weightKg,
    height_cm: heightCm,
    serum_creatinine_mg_dl: scrMgDl === null ? null : Number(scrMgDl.toFixed(3)),
    serum_creatinine_original: patient.scr || null,
    serum_creatinine_converted_from_umol_l: scrConverted,
    pregnancy_status: pregnancy,
    dialysis_status: dialysis,
    renal_function_stability: stability,
  },
  cockcroft_gault_crcl_ml_min: null,
  ckd_epi_2021_egfr_ml_min_1_73m2: null,
  body_surface_area_m2: null,
  ckd_epi_2021_absolute_egfr_ml_min: null,
  cockcroft_gault_weight_basis: weightKg === null ? null : 'actual',
  weight_selection_note:
    weightKg === null
      ? null
      : 'Actual recorded weight used verbatim; no dosing weight (IBW/AdjBW) was auto-selected and no clinician weight confirmation step exists in this chat.',
  limitations: [],
  warnings,
  missing_parameters: missing.filter((m) => m !== null),
};

const eligibility = age !== null && age >= 18 && age < 140 && sex !== null && scrMgDl !== null &&
  status !== STATUS.special && status !== STATUS.incomplete;

if (age !== null && age >= 18 && age < 140 && sex !== null && scrMgDl !== null && status === STATUS.special) {
  // Blocked for clinical reasons but inputs are mathematically complete:
  // still no numbers, and note why.
  assessment.limitations.push('Adult creatinine-based estimates suppressed by applicability gate: ' + blockedReason);
}

if (eligibility && age !== null && age < 18) {
  assessment.limitations.push('Paediatric patient; no adult estimates produced.');
}

if (eligibility && weightKg !== null) {
  // Cockcroft-Gault, identical arithmetic to src/calculations/renal.js
  const cgRaw = ((140 - age) * weightKg / (72 * scrMgDl)) * (sex === 'female' ? 0.85 : 1);
  const cg = rounded(cgRaw);
  if (cg === null) {
    warnings.push('Cockcroft-Gault inputs did not produce a valid estimate.');
    assessment.limitations.push('Cockcroft-Gault: inputs cannot produce a valid estimate.');
  } else {
    assessment.cockcroft_gault_crcl_ml_min = cg;
    assessment.limitations.push('Cockcroft-Gault: estimate only; the clinician must assess applicability, including kidney function stability and weight selection. Not a dose recommendation.');
  }
}

if (eligibility) {
  // CKD-EPI 2021 creatinine (race-free, indexed to 1.73 m2), identical
  // arithmetic to src/calculations/renal.js
  const female = sex === 'female';
  const k = female ? 0.7 : 0.9;
  const alpha = female ? -0.241 : -0.302;
  const ratio = scrMgDl / k;
  const egfrRaw =
    142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.2) *
    Math.pow(0.9938, age) * (female ? 1.012 : 1);
  const egfr = rounded(egfrRaw);
  if (egfr === null) {
    warnings.push('CKD-EPI 2021 inputs did not produce a valid estimate.');
    assessment.limitations.push('CKD-EPI 2021: inputs cannot produce a valid estimate.');
  } else {
    assessment.ckd_epi_2021_egfr_ml_min_1_73m2 = egfr;
    assessment.limitations.push('CKD-EPI 2021 creatinine: adult indexed estimate only; clinician must assess applicability. Not interchangeable with Cockcroft-Gault for dosing and not a dose recommendation.');
  }
  if (heightCm !== null && weightKg !== null && heightCm > 0) {
    // Mosteller BSA from explicit height and actual weight (patient-renal).
    const bsa = Math.sqrt((heightCm * weightKg) / 3600);
    const bsaR = Number(bsa.toFixed(2));
    if (Number.isFinite(bsaR) && bsaR > 0) {
      assessment.body_surface_area_m2 = bsaR;
      assessment.body_surface_area_method = 'Mosteller_actual_weight';
      if (egfr !== null) {
        const abs = Number(((egfr * bsa) / 1.73).toFixed(1));
        if (Number.isFinite(abs) && abs > 0) {
          assessment.ckd_epi_2021_absolute_egfr_ml_min = abs;
          assessment.limitations.push('Absolute (de-indexed) eGFR derived as indexed eGFR x BSA / 1.73; applicability must be judged by a clinician.');
        }
      }
    }
  }
}

if (assessment.limitations.length === 0) {
  assessment.limitations.push(
    status === STATUS.ok
      ? 'Enough inputs to evaluate, but no clinician confirmation step exists in this chat; treat as tentative estimates only.'
      : 'No adult estimates produced: ' + (blockedReason || 'required inputs were missing.'));
}

return [{ json: { ...first, renal_assessment: assessment } }];
