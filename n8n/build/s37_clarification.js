// n8n Code node: "Build Clarification Reply" (Run Once for All Items)
// Covers: unsupported intent, router parse failure, and clinical queries
// missing critical info. Fail-closed: nothing downstream is asked for.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;

const missing = Array.isArray(first.missing_critical_info) ? first.missing_critical_info : [];
const validation = first.patient_validation || {};
const missingFromValidation = Array.isArray(validation.missing_critical_info) ? validation.missing_critical_info : [];

const mergedMissing = [];
for (const m of missing.concat(missingFromValidation)) {
  if (!mergedMissing.includes(m)) mergedMissing.push(m);
}

let head;
if (first.intent === 'knowledge_update' && !base.is_pharmacist) {
  head = '✏️ Knowledge updates are restricted to pharmacist accounts. Your message was not processed.';
} else if (base.is_command === true) {
  head = 'ℹ️';
} else if (String(first.router_raw_error || '').length > 0) {
  head = '⚠️ I could not parse that message reliably (router issue: ' + String(first.router_raw_error).slice(0, 120) + ').';
} else {
  head = '❓ To answer safely I need a bit more information.';
}

const lines = [head];
if (String(first.intent) === 'unsupported' && !first.router_raw_error && String(first.pharmacist_correction_text || '').length === 0) {
  lines.push('Send a clinical question about a specific drug (brand or generic), optionally including patient details (age, sex, weight, serum creatinine with unit, dialysis status, pregnancy, current medications).', '', 'Commands: /start, /help');
} else if (mergedMissing.length > 0 && first.intent === 'clinical_query') {
  lines.push('Please include the following:', '', ...mergedMissing.map((m) => '• ' + m));
  lines.push('');
  lines.push('Note: I provide structured reference information from verified sources and explicit renal-equation estimates with limitations — I deliberately do not produce patient-specific doses.');
}
lines.push('', '⚠️ Estimates are not dose recommendations; always verify with your institution\'s protocol.');

return [{ json: { ...base, reply_html: lines.join('\n') } }];
