// n8n Code node: "Extract Stored Drug Draft" (Run Once for All Items)
// Shared normalizer for the two places that GET a clinical_drugs row:
//   1. cache lookup for the target rxcui
//   2. fresh retrieval right after the AI-generated insert
// Input item carries the raw PostgREST body as text in $json.data.
const first = $input.first().json;

// Was the fresh-retrieval chain (after an insert) the one that produced this item?
let insertionPath = false;
try {
  if ($('Store AI Generated Draft').first()) insertionPath = true;
} catch (err) {
  insertionPath = false;
}

let rows = null;
let dbError = '';
if (first && first.error !== undefined) {
  dbError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
} else if (first && first.data !== undefined && first.data !== null) {
  const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
  try {
    const parsed = JSON.parse(body);
    if (Array.isArray(parsed)) {
      rows = parsed;
    } else if (parsed && typeof parsed === 'object' && parsed.message) {
      dbError = String(parsed.message || 'Supabase error') + (parsed.code ? ' (' + parsed.code + ')' : '');
    } else if (parsed && typeof parsed === 'object') {
      rows = [parsed];
    }
  } catch (err) {
    dbError = 'Supabase response was not JSON: ' + String((err && err.message) || err);
  }
}

const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;

return [{
  json: {
    ...first,
    record: row,
    record_found: Boolean(row),
    insertion_path: insertionPath,
    db_error: dbError,
    db_error_present: dbError.length > 0,
  },
}];
