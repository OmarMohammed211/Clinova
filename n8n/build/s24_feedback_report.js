// n8n Code node: "Build Feedback Report" (Run Once for All Items)
// Short-lived status text for the inline keyboard acknowledgement. The pressed
// action comes from the callback parser reference (HTTP nodes in between
// replace the item payload).
const first = $input.first().json;
const actionType = String($('Decode Callback Intent').first().json.action_type || '');
let stored = false;
let storedId = '';
let dbError = '';
const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
try {
  const parsed = JSON.parse(body);
  if (Array.isArray(parsed) && parsed.length && parsed[0].id) { stored = true; storedId = String(parsed[0].id); }
  else if (parsed && typeof parsed === 'object' && parsed.message) { dbError = String(parsed.message || 'Rejected') + (parsed.code ? ' (' + parsed.code + ')' : ''); }
} catch (err) {
  dbError = 'Insert response not JSON';
}
if (first && first.error !== undefined && !dbError && !stored) {
  dbError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
}
let answer = '';
if (stored) {
  answer = actionType === 'qa_fix'
    ? 'Flagged for correction — reply to the bot message above with the correction (Lexicomp / hospital protocol wording is ideal).'
    : 'Feedback recorded. Thank you.';
} else {
  answer = 'Could not store feedback (' + dbError.slice(0, 120) + '). Nothing was changed.';
}
return [{ json: { ...first, feedback_vote_ok: stored, feedback_vote_id: storedId, answer_text: answer } }];
