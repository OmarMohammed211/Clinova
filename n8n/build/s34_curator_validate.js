// n8n Code node: "Validate Curator Output" (Run Once for All Items)
const first = $input.first().json;

function failure(reason) { return [{ json: { ...first, curation_invalid: true, curation_invalid_reason: reason } }]; }

if (first && first.error !== undefined) return failure('Curator AI call failed: ' + String((first.error && (first.error.message || JSON.stringify(first.error))) || 'request error'));
const content = first.choices && first.choices[0] && first.choices[0].message && first.choices[0].message.content;
if (!content) return failure('Curator AI returned no content.');
let parsed;
try { parsed = JSON.parse(content); } catch (err) { return failure('Curator AI content was not valid JSON.'); }

const FORBIDDEN_KEYS = ['verification_status', 'verified_by', 'verified_at', 'source', 'source_reference', 'rxcui', 'generic_name'];
const proposed = parsed.proposed_changes && typeof parsed.proposed_changes === 'object' ? parsed.proposed_changes : {};
const ALLOWED_OBJ_KEYS = ['dosage_data', 'preparation_dilution', 'stability_data', 'renal_hepatic_adjustment', 'contraindications'];

const errors = [];
for (const k of Object.keys(proposed)) {
  if (!ALLOWED_OBJ_KEYS.includes(k)) errors.push('Unexpected proposed field: ' + k);
}
for (const k of ALLOWED_OBJ_KEYS) {
  const v = proposed[k];
  if (v !== null && v !== undefined && typeof v !== 'object') errors.push(k + ' must be an object or null');
  if (v && typeof v === 'object' && Object.keys(v).length === 0) errors.push(k + ' is an empty object — leave null instead');
}
for (const k of FORBIDDEN_KEYS) {
  if (typeof (parsed[k]) !== 'undefined') errors.push('Forbidden top-level field: ' + k);
}
if (typeof parsed.change_summary !== 'string' || parsed.change_summary.trim().length < 3) errors.push('change_summary required');

const changedCount = ALLOWED_OBJ_KEYS.filter((k) => proposed[k] !== null && proposed[k] !== undefined && proposed[k] !== '').length;
const notesAppend = (typeof parsed.clinical_notes_append === 'string' && parsed.clinical_notes_append.trim().length > 0) ? parsed.clinical_notes_append.trim() : '';
if (changedCount === 0 && !notesAppend) errors.push('No proposed changes and no note to append — nothing to save.');

if (errors.length) return failure(errors.join('; '));

const suggested = {};
for (const k of ALLOWED_OBJ_KEYS) {
  if (proposed[k] !== null && proposed[k] !== undefined) suggested[k] = proposed[k];
}
if (notesAppend) suggested.clinical_notes_append = notesAppend;

return [{
  json: {
    ...first,
    curation_valid: true,
    change_summary: String(parsed.change_summary).trim(),
    suggested_changes: suggested,
    clinical_notes_append: notesAppend,
  },
}];
