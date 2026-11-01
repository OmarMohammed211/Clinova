// n8n Code node: "Validate Patient Information" (Run Once for All Items)
// Strict validation of the AI-extracted patient object. Values are carried
// verbatim; nothing is rounded or assumed. Poses fail-closed flags that the
// workflow uses to ask for clarification instead of answering.
const first = $input.first().json;
const patientIn = first.patient || {};
const issues = [];
const missing = [];

function num(v) { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return Number.isFinite(n) ? n : null; }
function toNumberOrNull(v) { const n = num(v); return n === null ? null : n; }

// Creatinine domain check is unit-aware: 88.4 umol/L is a normal value, not an
// error. The clinical sanity ceiling (<80 mg/dL equivalent) is applied to the
// unit-derived mg/dL equivalent, never to the raw umol/L magnitude.
const scrIn = typeof patientIn.scr === 'object' && patientIn.scr !== null ? patientIn.scr : {};
const scrUnitIn = ['mg/dL', 'umol/L'].includes(scrIn.unit) ? scrIn.unit : null;
const scrRawIn = typeof scrIn.value === 'number' && scrIn.value > 0 ? scrIn.value : null;
const scrMgDlEquivalent = scrRawIn === null ? null : (scrUnitIn === 'umol/L' ? scrRawIn / 88.4 : scrRawIn);
const scrValid = scrMgDlEquivalent !== null && scrMgDlEquivalent > 0 && scrMgDlEquivalent < 80;

const patient = {
  age_years: (typeof patientIn.age_years === 'number' && patientIn.age_years >= 0 && patientIn.age_years < 140) ? patientIn.age_years : null,
  sex: ['male', 'female'].includes(patientIn.sex) ? patientIn.sex : 'unknown',
  weight_kg: (typeof patientIn.weight_kg === 'number' && patientIn.weight_kg > 0 && patientIn.weight_kg < 500) ? patientIn.weight_kg : null,
  height_cm: (typeof patientIn.height_cm === 'number' && patientIn.height_cm > 0 && patientIn.height_cm < 260) ? patientIn.height_cm : null,
  scr: { value: scrValid ? scrRawIn : null, unit: scrUnitIn },
  clinical_condition: Array.isArray(patientIn.clinical_condition) ? patientIn.clinical_condition.slice(0, 8).map(String) : [],
  hepatic_status: ['normal', 'mild', 'moderate', 'severe', 'Child-Pugh A', 'Child-Pugh B', 'Child-Pugh C', 'unknown'].includes(patientIn.hepatic_status) ? patientIn.hepatic_status : 'unknown',
  dialysis_status: ['none', 'HD', 'CRRT', 'PD'].includes(patientIn.dialysis_status) ? patientIn.dialysis_status : 'unknown',
  pregnancy_status: ['pregnant', 'not_pregnant'].includes(patientIn.pregnancy_status) ? patientIn.pregnancy_status : 'unknown',
  renal_function_stability: ['stable', 'unstable', 'non_steady_state'].includes(patientIn.renal_function_stability) ? patientIn.renal_function_stability : 'unknown',
  allergy_status: patientIn.allergy_status === 'none_reported' ? 'none_reported' : 'not_stated',
  allergies: Array.isArray(patientIn.allergies) ? patientIn.allergies.slice(0, 10).map(String) : [],
};

// µmol/L conversion provided by the router prompt must be applied only when the
// unit was explicitly umol/L (never by magnitude).
if (patient.scr.unit === 'umol/L' && patient.scr.value !== null) {
  patient.scr_converted_mg_dl = Number((patient.scr.value / 88.4).toFixed(3));
} else {
  patient.scr_converted_mg_dl = null;
}
if (patientIn.converted_scr || (typeof patientIn.scr_converted_mg_dl === 'number' && patientIn.scr_converted_mg_dl > 0)) {
  issues.push('Router self-converted creatinine is ignored; explicit-unit rule enforced here.');
}

const medications = first.medications || {};
const target = String(medications.target_drug || '').trim();
const requestedRoute = ['IV', 'IM', 'PO', 'SC'].includes(medications.requested_route) ? medications.requested_route : 'unspecified';
const currents = Array.isArray(medications.current_medications) ? Array.from(new Set(medications.current_medications.map((s) => String(s).trim()).filter(Boolean))) : [];

const intent = first.intent;

// Critical requirement flags (clinical queries)
if (intent === 'clinical_query') {
  if (!target) missing.push('target_drug (the drug you are asking about)');
  if (patient.age_years === null) missing.push('age (years)');
  if (patient.sex === 'unknown') missing.push('sex (needed to select RenalEquation sex)');
  if (patient.scr.value === null || patient.scr.unit === null) missing.push('serum creatinine with explicit unit (mg/dL or umol/L)');
}
if (intent === 'knowledge_update' && !target && !first.pharmacist_correction_text) {
  issues.push('Knowledge update detected but no identifyable drug was provided.');
}

// Backward sanity checks
if (patient.age_years !== null && patient.age_years < 18) issues.push('Paediatric patient — adult estimation engine will stay closed.');
if (patient.dialysis_status !== 'none' && patient.dialysis_status !== 'unknown') issues.push('Dialysis patient recorded (' + patient.dialysis_status + ') — equations will be suppressed.');

const validation = {
  validation_status: missing.length > 0 ? 'needs_more_info' : 'parsed',
  issues,
  missing_critical_info: missing,
  ready_for_research: Boolean(target) && intent === 'clinical_query',
};

return [{ json: { ...first, patient, medications: { target_drug: target, requested_route: currents.length > 0 ? requestedRoute : requestedRoute, current_medications: currents.slice(0, 10) }, patient_validation: validation } }];
