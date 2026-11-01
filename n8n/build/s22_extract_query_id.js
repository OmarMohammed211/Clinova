// n8n Code node: "Extract Logged Query Id" (Run Once for All Items)
// Parses the clinical_queries insert response (rows as text) and prepares the
// feedback button payload. The drug record and pharmacist flag come from
// exclusive node references.
const first = $input.first().json;
const ctx = $('Prepare Clinical Context').first().json.clinical_context;
const base = $('Decode Incoming Update').first().json;

let queryId = '';
let insertError = '';
const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
try {
  const parsed = JSON.parse(body);
  if (Array.isArray(parsed) && parsed.length && parsed[0].id) queryId = String(parsed[0].id);
  else if (parsed && typeof parsed === 'object' && parsed.message) insertError = String(parsed.message || 'Insert rejected') + (parsed.code ? ' (' + parsed.code + ')' : '');
} catch (err) {
  insertError = 'Insert response not JSON: ' + String((err && err.message) || err);
}
if (first && first.error !== undefined && !insertError) {
  insertError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
}

const feedbackAllowed = Boolean(queryId) && Boolean(ctx && ctx.drug_record && ctx.drug_record.id) && Boolean(base.is_pharmacist);

return [{
  json: {
    ...first,
    logged_query_id: queryId,
    query_log_error: insertError,
    feedback_buttons_allowed: feedbackAllowed,
    feedback_drug_id: ctx && ctx.drug_record ? ctx.drug_record.id : '',
  },
}];
