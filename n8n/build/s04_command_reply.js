// n8n Code node: "Build Command Reply" (Run Once for All Items)
// Local commands answered WITHOUT any AI call (kept cheap and deterministic).
const first = $input.first().json;
const cmd = String(first.command || '/start');
let reply;
if (cmd === '/start') {
  reply = [
    '🧪 <b>Clinova — Clinical Pharmacy Reference Bot</b>',
    '',
    'I help clinical pharmacists with drug monographs, renal considerations, IV preparation and stability data, and drug–drug interaction lookups.',
    '',
    '<b>Usage tips</b>',
    '• Send a clinical question for a specific drug (brand or generic).',
    '• Optionally include patient facts: age, sex, weight, serum creatinine (with unit), dialysis status, pregnancy, and current medications.',
    '• Every answer is labelled: ✅ pharmacist-verified source, or ⚠️ automatic source that still requires professional verification.',
    '• To correct or extend a monograph (Lexicomp, Trissel\'s, hospital protocol): <b>reply</b> to the bot message with your correction — it is stored for pharmacist review before anything is published.',
    '',
    '<b>Commands</b>',
    '• /start — this message',
    '• /help — same information',
    '',
    '⚠️ Estimates are not dose recommendations. Always verify against your institution\'s protocol.',
  ].join('\n');
} else if (cmd === '/help') {
  reply = [
    '<b>Clinova help</b>',
    '',
    '1) Ask about a drug for your case, including patient parameters when relevant.',
    '2) Answers show a verification badge: ✅ verified source or ⚠️ automatic (OpenFDA/DailyMed) source needing pharmacist review.',
    '3) Interactions are checked against the local Supabase interaction table only — the engine never invents grades.',
    '4) New knowledge is updated through a pharmacist review loop: reply to the bot message with the correction; approve it via the review message.',
    '5) Voice messages are transcribed automatically before routing.',
    '',
    'Commands: /start, /help',
    '⚠️ Not a dosing tool. Patient-specific dosing advice is intentionally out of scope.',
  ].join('\n');
} else {
  reply = 'Unknown command. Use /start or /help.';
}
return [{ json: { ...first, reply_html: reply } }];
