// n8n Code node: "Build System Error Reply" (Run Once for All Items)
// Generic fail-closed wrap for: Supabase auth failure, DB read failure on the
// query path, or decision-assembly gap. Never leaks credentials or stack.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;

const causes = [];
if (first.auth_failed) causes.push('authenticated database session unavailable');
if (first.db_error_present) causes.push('database lookup failed');
if (first.router_failed) causes.push('AI request failed');
if (String(first.system_error_note || '').length) causes.push(String(first.system_error_note));
if (!causes.length) causes.push('the pipeline stopped unexpectedly');

const lines = [
  '🛠️ <b>Service temporarily unavailable</b>',
  '',
  'This assistant failed closed: no clinical answer could be produced safely (' + causes.join('; ') + ').',
  'Nothing was stored or overwritten.',
  '',
  'Try again shortly. If the problem persists, contact the administrator with the approximate time of your message.',
];
return [{ json: { ...base, reply_html: lines.join('\n') } }];
