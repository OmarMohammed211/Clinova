// n8n Code node: "Extract Stored Feedback Id" (Run Once for All Items)
// Parses the pharmacist_feedback INSERT response and assembles the
// Approve/Reject button payload for the pharmacist.
const first = $input.first().json;

let feedbackId = '';
let insertError = '';
if (first && first.error !== undefined) {
  insertError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
} else {
  const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
  try {
    const parsed = JSON.parse(body);
    if (Array.isArray(parsed) && parsed.length && parsed[0].id) feedbackId = String(parsed[0].id);
    else if (parsed && typeof parsed === 'object' && parsed.message) insertError = String(parsed.message) + (parsed.code ? ' (' + parsed.code + ')' : '');
  } catch (err) {
    insertError = 'Insert response not JSON: ' + String((err && err.message) || err);
  }
}

const isPharmacist = $('Decode Incoming Update').first().json.is_pharmacist;
const changeSummary = String($('Validate Curator Output').first().json.change_summary || '');

return [{
  json: {
    ...first,
    stored_feedback_id: feedbackId,
    feedback_insert_error: insertError,
    ack_html: insertError
      ? '⚠️ <b>Your correction could not be stored</b> (' + insertError.slice(0, 200) + '). Nothing was saved; please retry.'
      : [
          '📝 <b>Knowledge update received</b> (feedback <code>' + feedbackId + '</code>)',
          '',
          changeSummary,
          '',
          isPharmacist
            ? 'Approve/Reject below applies ONLY through your explicit review. The proposed changes are pending and NOT live until you approve them.'
            : 'The correction is stored as pending pharmacist feedback.',
        ].join('\n'),
  },
}];
