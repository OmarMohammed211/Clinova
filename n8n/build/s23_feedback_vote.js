// n8n Code node: "Build Feedback Vote" (Run Once for All Items)
// The pharmacist pressed "Confirmed correct" / "Report correction" on a query.
// Votes are stored as pharmacist_feedback rows (type comment/correction); the
// clinical_queries log itself stays immutable.
const first = $input.first().json;
const payload = {
  pharmacist_telegram_id: String(first.telegram_user_id || ''),
  drug_id: String(first.drug_id || ''),
  feedback_type: first.action_type === 'qa_fix' ? 'correction' : 'comment',
  original_data: {
    clinical_query_id: first.query_id,
    vote: first.action_type === 'qa_fix' ? 'requests_correction' : 'confirms_correct',
    pressed_at: new Date().toISOString(),
  },
  suggested_changes: null,
  pharmacist_comment:
    first.action_type === 'qa_fix'
      ? 'Response flagged for correction; a reply message with the actual correction was requested.'
      : 'Pharmacist confirmed the bot response as correct.',
  source_reference: 'telegram:vote:' + (first.query_id || 'unknown'),
};
return [{ json: { ...first, feedback_vote_body: payload } }];
