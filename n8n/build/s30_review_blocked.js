// n8n Code node: "Build Review Blocked Reply" (Run Once for All Items)
// Explains why no approval/rejection was applied (already reviewed, draft
// missing/verified, merge conflict, patch failure). Nothing is altered.
const first = $input.first().json;
let reviewText = first.review_status_text || '';
let patchAppliedNote = '';
try {
  if (!reviewText) reviewText = $('Extract Feedback Record').first().json.review_status_text || '';
} catch (err) { /* feedback record not executed yet */ }
try {
  const patched = $('Extract Patched And Fresh Draft').first().json;
  if (patched && patched.patch_round_trip_ok) patchAppliedNote = '\n⚠️ Note: the drafted changes WERE already merged into the draft before this block. The draft now contains the proposed update but is still unverified.';
} catch (err) { /* patch flow not executed */ }

const reason = reviewText
  || first.draft_not_applicable_reason
  || first.draft_error
  || first.fresh_get_error
  || 'Unknown blocking reason.';

return [{
  json: {
    ...first,
    answer_text: 'Review blocked: ' + String(reason).slice(0, 150),
    notify_html: ('⚠️ <b>Review blocked</b>\n' + String(reason) + '\nNothing was verified or published.' + patchAppliedNote),
  },
}];
