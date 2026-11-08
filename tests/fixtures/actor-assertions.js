// PUBLIC synthetic test data. Never use these tokens/keys in a deployment.
import { createHmac } from 'node:crypto';
import { createActorAssertionVerifier, createMemoryReplayStore } from '../../src/security/actor-assertion.js';

export const PUBLIC_TEST_KEY = 'public-synthetic-actor-key-never-use-in-deployment';
export const PUBLIC_TEST_TOKEN = 'synthetic-token-0123456789-abcdefghijklmnopqrstuvwxyz';
export const FIXED_NOW = 1794096000000;
export const FIXED_TIMESTAMP = '1794096000';
export const CANONICAL_BYTES = Buffer.from('clinova-actor-v1\n111\n111\n1\n1794096000\n  /case_new\r\n🧪 café e\u0301\n', 'utf8');
export const FIXTURE_BODY = Object.freeze({ actor: { user_id: '111', chat_id: '111' }, message: { id: '1', text: '  /case_new\r\n🧪 café e\u0301\n' } });

// Intentionally independent of the production canonical function. Raw override
// fields permit negative tests; they must never relax production normalization.
export function signedHeaders(body, {
  secret = PUBLIC_TEST_KEY, timestamp = FIXED_TIMESTAMP,
  userId = body?.actor?.user_id, chatId = body?.actor?.chat_id, messageId = body?.message?.id,
} = {}) {
  const bytes = `clinova-actor-v1\n${userId}\n${chatId}\n${messageId}\n${timestamp}\n${body?.message?.text}`;
  return {
    authorization: `Bearer ${PUBLIC_TEST_TOKEN}`, 'content-type': 'application/json',
    'x-clinova-actor-user': userId, 'x-clinova-actor-chat': chatId,
    'x-clinova-actor-message': messageId, 'x-clinova-actor-timestamp': timestamp,
    'x-clinova-actor-signature': createHmac('sha256', secret).update(bytes, 'utf8').digest('hex'),
  };
}
export function requestFor(body, options) { return { method: 'POST', headers: signedHeaders(body, options), body: JSON.stringify(body) }; }
export function testVerifier({ now = () => FIXED_NOW, maxEntries = 10000, ...options } = {}) {
  return createActorAssertionVerifier({ secret: PUBLIC_TEST_KEY, maxSkewSeconds: 60, now, replayStore: createMemoryReplayStore({ maxEntries, now }), ...options });
}
export function messageIds() {
  const counters = new Map();
  return actor => { const value = (counters.get(actor) ?? 0) + 1; counters.set(actor, value); return String(value); };
}
export function syntheticEnv(overrides = {}) {
  return {
    CLINOVA_SAFETY_API_TOKEN: PUBLIC_TEST_TOKEN,
    CLINOVA_ACTOR_ASSERTION_SECRET: PUBLIC_TEST_KEY,
    CLINOVA_SAFETY_ALLOWED_USER_IDS: '111,222',
    CLINOVA_DB_HOST: '127.0.0.1', CLINOVA_DB_NAME: 'postgres', CLINOVA_DB_USER: 'clinova_runtime',
    CLINOVA_DB_PASSWORD: 'public-synthetic-database-password-never-deploy',
    CLINOVA_DB_SSL_MODE: 'disable', ...overrides,
  };
}
