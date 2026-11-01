// n8n Code node: "Extract Approval Draft" (Run Once for All Items)
// GET clinical_drugs?id=eq.<id> → the exact draft row to be curated.
const first = $input.first().json;

let row = null;
let dbError = '';
if (first && first.error !== undefined) {
  dbError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
} else if (first && first.data !== undefined) {
  const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
  try {
    const parsed = JSON.parse(body);
    row = Array.isArray(parsed) && parsed.length ? parsed[0] : null;
    if (!row && parsed && typeof parsed === 'object' && parsed.message) dbError = String(parsed.message) + (parsed.code ? ' (' + parsed.code + ')' : '');
  } catch (err) {
    dbError = 'Supabase response was not JSON';
  }
}

const isDraft = Boolean(row && row.verification_status === 'draft' && row.updated_at && row.id);

return [{
  json: {
    ...first,
    drug_draft: row,
    draft_ok: Boolean(isDraft),
    draft_error: dbError,
    draft_error_present: dbError.length > 0,
    draft_updated_at_before: row ? String(row.updated_at) : '',
  },
}];
