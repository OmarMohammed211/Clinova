import { PATIENT_EXTRACTION_PROMPT, PATIENT_EXTRACTION_SCHEMA } from '../prompts/patient-extraction.js';
import { validatePatientMessages } from '../patient/extraction.js';

/** Optional external AI adapter. The caller must ensure privacy/consent and
 * provide a secret server-side. This module never logs or stores inputs. */
export function createOpenAIPatientExtractor({ apiKey = process.env.OPENAI_API_KEY, model = process.env.OPENAI_EXTRACTION_MODEL, allowExternalProcessing, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  if (allowExternalProcessing !== true) throw new TypeError('External processing must be explicitly approved');
  if (typeof apiKey !== 'string' || !apiKey.trim() || typeof model !== 'string' || !/^[\w.:-]{1,120}$/.test(model) || typeof fetchImpl !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new TypeError('Invalid OpenAI extractor configuration');
  return async messages => {
    const safeMessages = validatePatientMessages(messages);
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Extraction provider unavailable')); }, timeoutMs); });
      return await Promise.race([(async () => {
        const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
          method: 'POST', redirect: 'error', signal: controller.signal,
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'system', content: PATIENT_EXTRACTION_PROMPT }, { role: 'user', content: JSON.stringify({ messages: safeMessages }) }],
            response_format: { type: 'json_schema', json_schema: { name: 'patient_observations', strict: true, schema: PATIENT_EXTRACTION_SCHEMA } } })
        });
        if (!response.ok) throw new Error('Extraction provider unavailable');
        const body = await response.json();
        const message = body?.choices?.[0]?.message;
        if (message?.refusal || typeof message?.content !== 'string' || message.content.length > 100000) throw new Error('Extraction provider unavailable');
        return JSON.parse(message.content);
      })(), timeout]);
    } catch { throw new Error('Extraction provider unavailable'); }
    finally { clearTimeout(timer); }
  };
}
