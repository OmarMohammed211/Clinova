import { PATIENT_OBSERVATION_FIELDS } from '../prompts/patient-extraction.js';

const fields = new Set(PATIENT_OBSERVATION_FIELDS);
const listFields = new Set(['clinical_condition','allergies','current_medications']);
const numberFields = new Set(['age_years','weight_kg','height_cm','scr']);
const unitPatterns = {
  age_years: /\b(?:years?|yrs?|y\/?o)\b|(?<=\d)\s*(?:y|yo)\b|سنة|سنوات/i,
  weight_kg: /(?:\b|(?<=\d))(?:kg|kilograms?|kgs)\b|كجم|كيلو(?:غرام)?/i,
  height_cm: /(?:\b|(?<=\d))(?:cm|centimeters?|centimetres?)\b|سم|سنتيمتر/i,
  'mg/dL': /(?:\b|(?<=\d))mg\s*\/\s*d[lL]\b/i,
  'umol/L': /(?:u|µ|μ)mol\s*\/\s*l\b/i,
};
const enums = {
  sex: { male: 'male', female: 'female', 'ذكر': 'male', 'أنثى': 'female', 'انثى': 'female' },
  dialysis_status: { hd: 'HD', hemodialysis: 'HD', haemodialysis: 'HD', crrt: 'CRRT', pd: 'PD', 'peritoneal dialysis': 'PD', none: 'none', 'no dialysis': 'none', 'not on dialysis': 'none' },
  pregnancy_status: { pregnant: 'pregnant', 'not pregnant': 'not_pregnant', 'no pregnancy': 'not_pregnant' },
  renal_function_stability: { stable: 'stable', unstable: 'unstable', 'non-steady-state': 'non_steady_state', 'non steady state': 'non_steady_state' },
  allergy_status: { nkda: 'none_reported', 'no known allergies': 'none_reported', 'no known drug allergies': 'none_reported', 'allergies present': 'reported' },
};
const basePatient = () => ({ age_years: null, sex: null, weight_kg: null, height_cm: null,
  scr: { value: null, unit: null }, clinical_condition: [], hepatic_status: null, dialysis_status: null,
  allergies: [], current_medications: [], target_drug: null, indication: null, requested_route: null,
  pregnancy_status: null, renal_function_stability: null, allergy_status: null });
export class ExtractionValidationError extends Error {
  constructor(message = 'Invalid extraction data') { super(message); this.name = 'ExtractionValidationError'; }
}
export function validatePatientMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 30) throw new ExtractionValidationError('Provide 1–30 messages');
  const ids = new Set(); let size = 0;
  return messages.map(message => {
    if (!message || typeof message !== 'object' || Array.isArray(message) || typeof message.id !== 'string' || !message.id.trim() || message.id.length > 100 || typeof message.text !== 'string' || !message.text.trim() || message.text.length > 4000 || ids.has(message.id)) throw new ExtractionValidationError('Invalid or duplicate message');
    ids.add(message.id); size += message.text.length;
    if (size > 20000) throw new ExtractionValidationError('Messages exceed the size limit');
    return { id: message.id, text: message.text };
  });
}
function containsWhole(text, value, numeric = false) {
  let start = text.indexOf(value);
  while (start !== -1) {
    const before = text[start - 1] ?? '', after = text[start + value.length] ?? '';
    const boundary = numeric ? /[\p{N}.]/u : /[\p{L}\p{N}_.]/u;
    if (!boundary.test(before) && !boundary.test(after)) return true;
    start = text.indexOf(value, start + 1);
  }
  return false;
}
function parseObservation(o, messageMap) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !['field','value','unit','quote','message_id'].includes(k)) || !fields.has(o.field) || typeof o.value !== 'string' || !o.value.trim() || o.value.length > 500 || typeof o.unit !== 'string' || typeof o.quote !== 'string' || !o.quote.trim() || o.quote.length > 1000 || typeof o.message_id !== 'string') throw new ExtractionValidationError();
  const message = messageMap.get(o.message_id);
  if (!message || !message.includes(o.quote) || !containsWhole(o.quote, o.value, numberFields.has(o.field))) throw new ExtractionValidationError('Observation lacks exact message evidence');
  let value = o.value;
  if (numberFields.has(o.field)) {
    if (!/^\d+(?:\.\d+)?$/.test(value)) throw new ExtractionValidationError('Numeric observations must be verbatim decimal numbers');
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || (o.field === 'age_years' ? parsed < 0 : parsed <= 0)) throw new ExtractionValidationError('Invalid numeric observation');
    if (o.field === 'scr') {
      const unit = ['umol/L','µmol/L','μmol/L'].includes(o.unit) ? 'umol/L' : o.unit;
      if (!['mg/dL','umol/L'].includes(unit) || !unitPatterns[unit].test(o.quote)) throw new ExtractionValidationError('Explicit creatinine unit required');
      value = { value: parsed, unit };
    } else {
      const expected = { age_years: 'years', weight_kg: 'kg', height_cm: 'cm' }[o.field];
      if (o.unit !== expected || !unitPatterns[o.field].test(o.quote)) throw new ExtractionValidationError('Explicit measurement unit required');
      value = parsed;
    }
  } else {
    if (o.unit !== '') throw new ExtractionValidationError('Unexpected unit');
    if (enums[o.field]) value = enums[o.field][o.value.trim().toLowerCase()] ?? null;
  }
  return { field: o.field, value, raw_value: o.value, evidence: { message_id: o.message_id, quote: o.quote } };
}

/** Validate provenance and merge observations without silently replacing conflicts.
 * Evidence matching does not establish meaning or accuracy; pharmacist review is mandatory. */
export function validateAndMergePatientObservations(messages, modelOutput) {
  const safeMessages = validatePatientMessages(messages);
  if (!modelOutput || typeof modelOutput !== 'object' || Array.isArray(modelOutput) || Object.keys(modelOutput).some(k => k !== 'observations') || !Array.isArray(modelOutput.observations) || modelOutput.observations.length > 200) throw new ExtractionValidationError();
  const messageMap = new Map(safeMessages.map(m => [m.id, m.text]));
  const observations = modelOutput.observations.map(o => parseObservation(o, messageMap));
  const patient = basePatient(), evidence = {}, conflicts = [], unresolved = [];
  for (const field of fields) {
    const items = observations.filter(o => o.field === field);
    if (!items.length) continue;
    evidence[field] = items.map(({ evidence: source, raw_value }) => ({ ...source, raw_value }));
    const usable = items.filter(o => o.value !== null);
    for (const o of items.filter(o => o.value === null)) unresolved.push({ field, value: o.raw_value, evidence: o.evidence });
    const byValue = new Map();
    for (const o of usable) {
      const key = typeof o.value === 'string' ? o.value.trim().toLowerCase() : JSON.stringify(o.value);
      if (!byValue.has(key)) byValue.set(key, o.value);
    }
    const values = [...byValue.values()];
    if (listFields.has(field)) patient[field] = values;
    else if (values.length === 1 && usable.length === items.length) patient[field] = values[0];
    else if (values.length > 1 || (values.length && usable.length !== items.length)) conflicts.push({ field, values, evidence: evidence[field] });
  }
  if (patient.allergy_status === 'none_reported' && patient.allergies.length) {
    conflicts.push({ field: 'allergy_status', values: ['none_reported', 'allergy_observations_present'], evidence: [...(evidence.allergy_status ?? []), ...(evidence.allergies ?? [])] });
    patient.allergy_status = null;
  }
  return { patient, evidence, conflicts, unresolved, verification_status: 'unverified_ai_extraction', requires_clinician_confirmation: true,
    warnings: ['Source quotes establish provenance, not correctness. Clinician review is required.', 'Empty lists may mean unknown; medication and allergy lists require reconciliation.', 'Conflicting values are not automatically resolved.'] };
}

/** One in-memory instance per authenticated chat and patient case; no persistence. */
export function createPatientExtractionSession({ extractor } = {}) {
  if (typeof extractor !== 'function') throw new TypeError('An extraction function is required');
  const messages = [];
  let revision = 0;
  return Object.freeze({
    addMessage(message) {
      if (!message || typeof message !== 'object') throw new ExtractionValidationError('Invalid message');
      const existing = messages.find(m => m.id === message.id);
      if (existing) {
        if (existing.text !== message.text) throw new ExtractionValidationError('Conflicting duplicate message ID');
        return; // idempotent Telegram update delivery
      }
      const validated = validatePatientMessages([...messages, message]);
      messages.push(validated.at(-1));
      revision++;
    },
    async extract() {
      const safe = validatePatientMessages(messages);
      const expectedRevision = revision;
      let output;
      try { output = await extractor(structuredClone(safe)); } catch { throw new ExtractionValidationError('Extraction provider unavailable'); }
      if (revision !== expectedRevision) throw new ExtractionValidationError('Conversation changed; retry extraction');
      return { ...validateAndMergePatientObservations(safe, output), session_revision: revision };
    },
    clear() { messages.length = 0; revision++; },
  });
}
