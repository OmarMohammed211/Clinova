// n8n Code node: "Decode Incoming Update" (Run Once for All Items)
// Parses Telegram updates, deduplicates them, applies access control via env,
// and normalizes message/callback payloads for the rest of the workflow.
const st = $getWorkflowStaticData('global');
const seen = st.routeInboundSeen || (st.routeInboundSeen = []);

function getenv(name) {
  try { if ($env && typeof $env[name] === 'string') return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
}

function csvIds(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function markSeen(id) {
  if (seen.includes(id)) return false;
  seen.push(id);
  if (seen.length > 200) seen.splice(0, seen.length - 200);
  return true;
}

const pharmacistIds = csvIds(getenv('PHARMACIST_TELEGRAM_IDS'));
const queryIds = csvIds(getenv('CLINOVA_QUERY_TELEGRAM_IDS'));

function classifyUser(userId) {
  if (pharmacistIds.includes(userId)) return 'pharmacist';
  if (queryIds.includes(userId)) return 'query_only';
  return 'denied';
}

const out = [];
for (const input of $input.all()) {
  const update = input.json || {};
  try {
    if (update.callback_query) {
      const cb = update.callback_query;
      const unique = String(cb.id || 'cb_' + cb.message?.message_id + '_' + cb.from?.id);
      if (!markSeen(unique)) continue;
      const chat = cb.message ? cb.message.chat : {};
      out.push({
        json: {
          update_kind: 'callback',
          update_id: String(unique),
          callback_query_id: cb.id,
          callback_data: String(cb.data || ''),
          chat_id: String(chat.id || ''),
          message_id: String((cb.message && cb.message.message_id) || ''),
          telegram_user_id: String(cb.from && cb.from.id || ''),
          telegram_username: (cb.from && cb.from.username) || '',
          is_pharmacist: pharmacistIds.includes(String(cb.from && cb.from.id || '')),
          access_denied: false,
          received_at: new Date().toISOString(),
        },
      });
      continue;
    }
    const message = update.message || update.edited_message || update.channel_post || update.edited_channel_post;
    if (!message || !message.chat) continue;
    const unique = String(update.update_id || message.message_id);
    if (!markSeen('m_' + unique)) continue;
    if (!message.from) continue;
    const userId = String(message.from.id);
    const access = classifyUser(userId);
    const text = String(message.text || '');
    const textCombined = [message.caption, text].filter(Boolean).join('\n');
    const voiceFileId =
      (message.voice && message.voice.file_id) ||
      (message.audio && message.audio.file_id) ||
      (message.document && /ogg|audio|mp3|m4a|wav/i.test(String(message.document.file_name || message.document.mime_type || '')) ? message.document.file_id : '') ||
      '';
    const isCommand = /^\/[a-zA-Z_]+/.test(text);
    const reply = message.reply_to_message || null;
    out.push({
      json: {
        update_kind: 'message',
        update_id: unique,
        chat_id: String(message.chat.id),
        message_id: String(message.message_id),
        telegram_user_id: userId,
        telegram_username: message.from.username || '',
        telegram_display_name: [message.from.first_name, message.from.last_name].filter(Boolean).join(' '),
        is_pharmacist: access === 'pharmacist',
        access_level: access,
        access_denied: access === 'denied',
        is_command: isCommand,
        command: isCommand ? text.split(/[\s@]/)[0] : '',
        text: textCombined,
        has_voice: Boolean(voiceFileId),
        voice_file_id: voiceFileId,
        reply_is_bot: Boolean(reply && reply.from && reply.from.is_bot),
        original_bot_message_id: reply && reply.from && reply.from.is_bot ? String(reply.message_id) : '',
        original_bot_message_text: reply && reply.from && reply.from.is_bot ? String(reply.text || reply.caption || '') : '',
        received_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    out.push({
      json: {
        update_kind: 'unparseable',
        malformed_reason: String(err && err.message || err),
        received_at: new Date().toISOString(),
      },
    });
  }
}
return out;
