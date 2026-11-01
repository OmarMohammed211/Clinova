// n8n Code node: "Decode Callback Intent" (Run Once for All Items)
// Callback conventions:
//   qa:{query_id}:{drug_id}:ok / qa:{query_id}:{drug_id}:fix  -> response feedback buttons
//   kfa:{feedback_id}/kfr:{feedback_id}                       -> pharmacist approve/reject of feedback
// Unrecognized data is refused. Approvals/rejections are pharmacist-only even
// before the database RPC enforces the pharmacist role.
const items = $input.all();
function getenv(name) {
  try { if ($env && typeof $env[name] === 'string') return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
}
const pharmacistIds = String(getenv('PHARMACIST_TELEGRAM_IDS') || '')
  .split(',').map((s) => s.trim()).filter(Boolean);
const out = [];
for (const item of items) {
  const d = item.json;
  const data = String(d.callback_data || '');
  const userId = String(d.telegram_user_id || '');
  const isPharmacist = pharmacistIds.includes(userId);
  let actionType = 'unknown';
  let queryId = '';
  let drugId = '';
  let feedbackId = '';
  const qa = data.match(/^qa:([A-Za-z0-9-]+):([A-Za-z0-9-]+):(ok|fix)$/);
  const kf = data.match(/^kf(a|r):([A-Za-z0-9-]+)$/);
  if (qa) {
    actionType = 'qa_' + qa[3];
    queryId = qa[1];
    drugId = qa[2];
  } else if (kf) {
    if (!isPharmacist) {
      actionType = 'blocked';
    } else {
      actionType = kf[1] === 'a' ? 'kfa' : 'kfr';
      feedbackId = kf[2];
    }
  }
  out.push({
    json: {
      ...d,
      action_type: actionType,
      query_id: queryId,
      drug_id: drugId,
      feedback_id: feedbackId,
      is_pharmacist: isPharmacist,
      callback_user_id: userId,
    },
  });
}
return out;
