// n8n Code node: "Merge Curation Into Draft" (Run Once for All Items)
// Builds the pessimistic-merge PATCH payload: ONLY whitelisted draft fields
// from the accepted feedback are overlaid onto the current draft. Identity and
// verification columns are never modified here; the DB trigger refuses that
// anyway. `updated_at` is kept VERBATIM (string with microseconds) for the
// conflict-checked RPC.
const first = $input.first().json;

const ALLOWED = ['dosage_data', 'preparation_dilution', 'stability_data', 'renal_hepatic_adjustment', 'dialysis_data', 'contraindications'];
const feedback = $('Extract Feedback Record').first().json.feedback_record || {};
const proposed = (feedback && feedback.suggested_changes && typeof feedback.suggested_changes === 'object') ? feedback.suggested_changes : {};
const notesAppend = typeof proposed.clinical_notes_append === 'string' ? proposed.clinical_notes_append : '';

const draft = first.drug_draft || {};

const patchBody = {};
for (const key of ALLOWED) {
  if (proposed[key] !== undefined && proposed[key] !== null && proposed[key] !== '') {
    patchBody[key] = proposed[key];
  }
}
if (notesAppend.trim().length > 0) {
  const existing = typeof draft.clinical_notes === 'string' ? draft.clinical_notes : '';
  patchBody.clinical_notes = (existing + (existing ? '\n' : '') + '[pharmacist feedback ' + String(feedback.id || 'unknown') + '] ' + notesAppend).slice(0, 10000);
}
// Provenance stays truthful: stamp the pharmacist feedback id onto
// source_reference; the `source` column is left untouched.
if (Object.keys(patchBody).length > 0) {
  const existingRef = typeof draft.source_reference === 'string' ? draft.source_reference : '';
  patchBody.source_reference = (existingRef ? existingRef + ' | ' : '') + 'pharmacist_feedback:' + String(feedback.id || 'unknown');
}

const draftVersionable = Boolean(draft.id && draft.updated_at && draft.verification_status === 'draft');

const supabaseUrlBase = (($('Auth Session (Review)').first().json.supabase_url) || first.supabase_url || '').replace(/\/+$/, '');

return [{
  json: {
    ...first,
    patch_body: patchBody,
    patch_href: supabaseUrlBase + '/rest/v1/clinical_drugs?id=eq.' + String(draft.id || ''),
    patch_applicable: draftVersionable && Object.keys(patchBody).length > 0,
    draft_not_applicable_reason: draftVersionable
      ? (Object.keys(patchBody).length ? '' : 'No whitelist-approved changes inside the feedback.')
      : ('Draft is missing/conflicted (id: ' + String(draft.id || 'none') + ', status: ' + String(draft.verification_status || 'unknown') + ').'),
    draft_updated_at_before: String(draft.updated_at || ''),
  },
}];
