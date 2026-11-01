// n8n Code node: "Extract Patched And Fresh Draft" (Run Once for All Items)
// Parses the second GET (after the merge PATCH) to hand the RPC the exact
// fresh updated_at string, plus PATCH round-trip diagnostics.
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

const patchOk = Boolean(row && row.updated_at && row.updated_at !== first.draft_updated_at_before);

return [{
  json: {
    ...first,
    patched_draft: row,
    patch_round_trip_ok: patchOk,
    fresh_updated_at: row ? String(row.updated_at) : '',
    fresh_get_error: dbError,
  },
}];
