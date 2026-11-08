// n8n Code node: "Decode Incoming Update" (Run Once for All Items)
// Parses Telegram updates, deduplicates them, applies access control via env,
// and normalizes message/callback payloads for the rest of the workflow.
const st = $getWorkflowStaticData('global');
const seen = st.routeInboundSeen || (st.routeInboundSeen = []);

function getenv(name) {
  try { if ($env && typeof $env[name] === 'string') return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; if (typeof t === 'string') return t; } catch (err) { /* process access blocked */ }
  // n8n Cloud custom variables are a separate configuration source. Only the
  // non-secret access lists use this helper; an explicit env value takes precedence.
  try { if ($vars && typeof $vars[name] === 'string') return $vars[name]; } catch (err) { /* custom variables unavailable */ }
  return '';
}

function csvIds(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function normalizeId(value, digits) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) return '';
    value = String(value);
  }
  const pattern = new RegExp('^[1-9][0-9]{0,' + (digits - 1) + '}$');
  return typeof value === 'string' && pattern.exec(value)?.[0] === value ? value : '';
}

function metadataChatId(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return typeof value === 'string' && /^-?[1-9][0-9]{0,19}$/.exec(value)?.[0] === value ? value : '';
}

function wellFormedText(value) {
  if (typeof value !== 'string' || value.length > 1000) return false;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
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
          actor_assertion_ready: false,
          update_id: String(unique),
          callback_query_id: cb.id,
          callback_data: String(cb.data || ''),
          chat_id: metadataChatId(chat.id),
          message_id: normalizeId(cb.message?.message_id, 30),
          telegram_user_id: normalizeId(cb.from?.id, 20),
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
    const userId = normalizeId(message.from.id, 20);
    const chatId = normalizeId(message.chat.id, 20);
    const messageId = normalizeId(message.message_id, 30);
    const access = classifyUser(userId);
    const text = typeof message.text === 'string' ? message.text : '';
    const voiceFileId =
      (message.voice && message.voice.file_id) ||
      (message.audio && message.audio.file_id) ||
      (message.document && /ogg|audio|mp3|m4a|wav/i.test(String(message.document.file_name || message.document.mime_type || '')) ? message.document.file_id : '') ||
      '';
    const hasVoice = Boolean(message.voice || message.audio || voiceFileId);
    const original = message === update.message && !update.edited_message && !update.channel_post && !update.edited_channel_post;
    const signable = Boolean(original && message.chat.type === 'private' && userId && chatId === userId && messageId && access !== 'denied' && !hasVoice && wellFormedText(message.text));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const assertionReady = signable && /^[1-9][0-9]{0,11}$/.exec(timestamp)?.[0] === timestamp;
    const isCommand = /^\/[a-zA-Z_]+/.test(text);
    const reply = message.reply_to_message || null;
    out.push({
      json: {
        update_kind: 'message',
        actor_assertion_ready: assertionReady,
        ...(assertionReady ? {
          assertion_timestamp: timestamp,
          actor_canonical: ['clinova-actor-v1', userId, chatId, messageId, timestamp, text].join('\n'),
        } : {}),
        update_id: unique,
        chat_id: metadataChatId(message.chat.id),
        message_id: messageId,
        telegram_user_id: userId,
        telegram_username: message.from.username || '',
        telegram_display_name: [message.from.first_name, message.from.last_name].filter(Boolean).join(' '),
        is_pharmacist: access === 'pharmacist',
        access_level: access,
        access_denied: access === 'denied',
        is_command: isCommand,
        command: isCommand ? text.split(/[\s@]/)[0] : '',
        text,
        legacy_caption: typeof message.caption === 'string' ? message.caption : '',
        has_voice: hasVoice,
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
        actor_assertion_ready: false,
        malformed_reason: 'invalid_update',
        received_at: new Date().toISOString(),
      },
    });
  }
}
return out;
