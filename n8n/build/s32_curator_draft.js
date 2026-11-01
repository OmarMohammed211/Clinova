// n8n Code node: "Extract Curated Draft" (Run Once for All Items)
// GET clinical_drugs by rxcui for the curator path.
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

return [{
  json: {
    ...first,
    record: row,
    record_found: Boolean(row),
    db_error: dbError,
    db_error_present: dbError.length > 0,
    record_verification_status: row ? String(row.verification_status || '') : '',
    row_is_draft: Boolean(row && row.verification_status === 'draft'),
    row_is_verified: Boolean(row && row.verification_status === 'verified'),
  },
}];
