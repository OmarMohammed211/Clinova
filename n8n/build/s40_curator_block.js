// n8n Code node: "Build Curator Block Reply" (Run Once for All Items)
// Knowledge-update flow cannot proceed: identity unresolved, no stored record,
// record verified (immutable), DB error, or curator output invalid.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;

let op = 'unknown';
if (first.curation_invalid === true) op = 'curated_invalid';
else if (first.db_error_present === true) op = 'db_error';
else if (first.record_found === false) op = 'not_found';
else if (first.row_is_verified === true) op = 'record_verified';
else if (first.correction_drug && first.correction_drug.status !== 'normalized') op = 'identity_unresolved';
else if (String(first.curator_block_reason || '')) op = String(first.curator_block_reason);

const drug = first.correction_drug || {};

const DIAG = {
  identity_unresolved: 'The corrected drug could not be resolved to an exact RxNorm concept. Reply with the exact ingredient/product name (plus formulation/route).',
  not_found: 'No stored record exists for this drug yet. Ask a clinical question about it first so the automatic pipeline can create a draft, then reply to that message with your correction.',
  record_verified: 'The current record is <b>verified</b> and immutable. Corrections require the new-version flow (create draft → confirm), which is not enabled in this bot iteration.',
  db_error: 'Database error: ' + String(first.db_error || ''),
  curated_invalid: 'The generated proposal failed validation (' + String(first.curation_invalid_reason || '') + ') and was NOT stored.',
  unauthorized: 'Knowledge updates are restricted to pharmacist accounts.',
};

const reason = DIAG[op] || String(op);

const lines = ['🛑 <b>Correction not saved</b>', '', reason];
if (op === 'identity_unresolved' && Array.isArray(drug.candidates) && drug.candidates.length) {
  lines.push('', '<b>Candidates:</b>');
  for (const c of drug.candidates.slice(0, 6)) lines.push('• <code>' + c.rxcui + '</code> — ' + String(c.name || ''));
}
lines.push('', 'Nothing was written to the database.');

return [{ json: { ...base, reply_html: lines.join('\n') } }];
