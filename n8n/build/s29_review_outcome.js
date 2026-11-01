// n8n Code node: "Build Review Outcome Reply" (Run Once for All Items)
// Produces the callback answer + pharmacist notification for the approve /
// reject decision chain, strictly based on which steps actually succeeded.
// Durable fields come from exclusive node references because HTTP nodes on
// both branches replace the item payload.
const first = $input.first().json;
const cb = $('Decode Callback Intent').first().json;

const feedbackData = (() => {
  try { return $('Extract Feedback Record').first().json; } catch (err) { return {}; }
})();
const patchedDraft = (() => {
  try { return ($('Extract Patched And Fresh Draft').first().json || {}).patched_draft || null; } catch (err) { return null; }
})();
const draftNotApplicable = (() => {
  try { return $('Merge Curation Into Draft').first().json.draft_not_applicable_reason || ''; } catch (err) { return ''; }
})();

let reviewError = feedbackData.review_status_text || '';
let confirmed = false;
let rejected = false;
let feedbackClosedFailed = '';
try {
  const rejectRpc = $('Mark Feedback Rejected').first().json;
  if (rejectRpc && rejectRpc.error !== undefined) reviewError = ('feedback RPC: ' + JSON.stringify(rejectRpc.error)).slice(0, 300);
  else rejected = true;
} catch (err) {
  // rejection path not executed
}
try {
  const confirmRpc = $('Confirm Draft Verification').first().json;
  if (confirmRpc && confirmRpc.error !== undefined) reviewError = ('confirmation RPC: ' + JSON.stringify(confirmRpc.error)).slice(0, 300);
  else confirmed = true;
} catch (err) {
  // confirmation path not executed
}
try {
  const closeRpc = $('Mark Feedback Accepted').first().json;
  if (closeRpc && closeRpc.error !== undefined) feedbackClosedFailed = JSON.stringify(closeRpc.error).slice(0, 300);
} catch (err) {
  // closure RPC not executed
}

let answer;
let message;
if (cb.action_type === 'kfr' && rejected) {
  answer = 'Rejected. Feedback stays recorded; nothing was published.';
  message = '🚫 <b>Feedback rejected</b> (' + String((feedbackData.feedback_record || {}).id || '') + ')\nThe proposed changes were NOT applied to the database. To provide the clarification you intended, simply reply to the relevant bot message with the corrected text.';
} else if (cb.action_type === 'kfa' && confirmed) {
  answer = 'Approved: draft merged and marked verified. Audit trail recorded.';
  message = [
    '✅ <b>Verified monograph published</b>',
    '',
    '• Drug record: <code>' + String(patchedDraft ? patchedDraft.id : '') + '</code>',
    '• verification_status → verified (via confirm_clinical_record RPC)',
    '• pharmacist confirmation snapshot stored in clinical_confirmations',
    '• audit log captured the change automatically',
    feedbackClosedFailed ? '• ⚠️ feedback closure RPC failed: <code>' + feedbackClosedFailed + '</code> (fix manually)' : '• feedback closed as accepted',
  ].join('\n');
} else if (reviewError) {
  answer = 'Review blocked: ' + reviewError.slice(0, 140);
  message = '⚠️ <b>Review action failed</b>\n<code>' + reviewError.slice(0, 400) + '</code>\nNothing was published.' + (patchedDraft ? '\nThe merge PATCH already applied — resolve manually before confirming.' : '');
} else if (!confirmed && !rejected) {
  answer = 'Approval did not complete (draft flow stopped earlier).';
  message = '⚠️ <b>Approval not applied</b>\n' + String(draftNotApplicable || feedbackData.review_status_text || feedbackData.db_note || 'The draft could not be reviewed at this state.');
} else {
  answer = 'Unknown review state.';
  message = '⚠️ Review state unrecognized; nothing changed.';
}

return [{ json: { ...first, answer_text: answer, notify_html: message } }];
