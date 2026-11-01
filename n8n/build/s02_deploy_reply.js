// n8n Code node: "Build Access Refusal Reply" (Run Once for All Items)
// Fail-closed response for unauthorized Telegram users. No clinical data is
// revealed to unauthorized users and no AI call is made for them.
const first = $input.first().json;
const reply = [
  '⛔ <b>Access denied</b>',
  '',
  'This assistant is restricted to the Clinova clinical pharmacy team.',
  'Your Telegram account is not on the authorized user list.',
  '',
  'If you believe you should have access, contact the workflow administrator.',
].join('\n');
return [{ json: { ...first, reply_html: reply, escalation_note: 'Unauthorized request ignored; no processing performed.' } }];
