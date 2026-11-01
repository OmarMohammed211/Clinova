// n8n Code node: "Extract Feedback Record" (Run Once for All Items)
// GET pharmacist_feedback?id=eq.<id> → pending state + copy of the proposal.
const first = $input.first().json;
const cb = $('Decode Callback Intent').first().json;

let row = null;
let dbError = '';
if (first && first.error !== undefined) {
  dbError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
} else if (first && first.data !== undefined) {
  const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
  try {
    const parsed = JSON.parse(body);
    row = Array.isArray(parsed) && parsed.length ? parsed[0] : null;
    if (!row && parsed && typeof parsed === 'object' && parsed.message) dbError = String(parsed.message);
  } catch (err) {
    dbError = 'Supabase response was not JSON';
  }
}

const pending = Boolean(row && row.review_status === 'pending');
const wantsApprove = cb.action_type === 'kfa';
const wantsReject = cb.action_type === 'kfr';

let reviewState = 'proceed';
let statusText = '';
if (dbError) {
  reviewState = 'error';
  statusText = 'Database error: ' + dbError;
} else if (!row) {
  reviewState = 'not_found';
  statusText = 'Feedback row not found.';
} else if (!pending) {
  reviewState = 'already_reviewed';
  statusText = 'Feedback already reviewed (' + row.review_status + (row.reviewed_at ? ' at ' + row.reviewed_at : '') + '); no change made.';
}

return [{
  json: {
    ...first,
    feedback_record: row,
    review_state: reviewState,
    wants_approve: wantsApprove && pending,
    wants_reject: wantsReject && pending,
    review_status_text: statusText,
  },
}];
