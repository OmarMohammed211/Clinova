// n8n Code node: "Include Voice Transcript" (Run Once for All Items)
// Merges the Whisper transcript with the (already caption-merged) Telegram
// message text so the router sees one unified message. No fields invented.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;
const transcript = String(first.text || '').trim();
if (!transcript) {
  return [{ json: { ...base, transcription_failed: true, reply_html: '⚠️ Voice transcription failed. Please send your question as text so nothing is misheard.' } }];
}
const text = [String(base.text || '').trim(), transcript].filter(Boolean).join('\n');
return [{ json: { ...base, text, voice_transcribed: true, transcription_length: transcript.length } }];
