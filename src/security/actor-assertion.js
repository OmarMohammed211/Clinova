import { createHmac, timingSafeEqual } from 'node:crypto';

const ID = /^[1-9][0-9]{0,19}$/;
const MESSAGE_ID = /^[1-9][0-9]{0,29}$/;
const TIMESTAMP = /^[1-9][0-9]{0,11}$/;
const SIGNATURE = /^[0-9a-f]{64}$/;
const statuses = Object.freeze({
  assertion_missing: 401,
  assertion_malformed: 401,
  assertion_stale: 401,
  assertion_invalid: 401,
  assertion_replay: 401,
  assertion_capacity: 503,
  actor_not_private: 400,
  assertion_body_mismatch: 401,
  assertion_body_invalid: 401,
});
export const ACTOR_ASSERTION_HEADERS = Object.freeze([
  'x-clinova-actor-user', 'x-clinova-actor-chat', 'x-clinova-actor-message',
  'x-clinova-actor-timestamp', 'x-clinova-actor-signature',
]);

// Comparing the full match also rejects a terminal LF (JavaScript's $ permits it).
const matches = (pattern, value) => typeof value === 'string' && pattern.exec(value)?.[0] === value;
export const isCanonicalActor = value => matches(ID, value);

export function hasUnpairedSurrogate(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

export class ActorAssertionError extends Error {
  constructor(code) {
    if (!Object.hasOwn(statuses, code)) throw new TypeError('Unknown assertion error code');
    super('Actor assertion rejected');
    this.name = 'ActorAssertionError';
    Object.defineProperties(this, {
      code: { value: code, enumerable: true },
      httpStatus: { value: statuses[code], enumerable: true },
    });
  }
}
const fail = code => { throw new ActorAssertionError(code); };

function validSecret(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret) >= 32 &&
    Buffer.byteLength(secret) <= 512 && !hasUnpairedSurrogate(secret) &&
    !/^(?:sb_secret_|sb_publishable_|sbp_)/i.test(secret) && !/^\s*Bearer\s/i.test(secret) &&
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(secret);
}

export function readActorAssertionConfig(env = process.env) {
  const secret = env.CLINOVA_ACTOR_ASSERTION_SECRET;
  const reused = Object.entries(env).some(([name, value]) =>
    (name === 'CLINOVA_SAFETY_API_TOKEN' || /PHARMACIST.*PASSWORD|PASSWORD.*PHARMACIST/i.test(name)) &&
    typeof value === 'string' && value.length > 0 && value === secret);
  if (!validSecret(secret) || reused) {
    throw new TypeError('CLINOVA_ACTOR_ASSERTION_SECRET must be an independent 32–512 byte signing key');
  }
  const raw = env.CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS ?? '60';
  const maxSkewSeconds = Number(raw);
  if (!matches(/^[0-9]+$/, raw) || !Number.isInteger(maxSkewSeconds) || maxSkewSeconds < 5 || maxSkewSeconds > 300) {
    throw new TypeError('CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS must be a decimal integer from 5 to 300');
  }
  const config = { maxSkewSeconds };
  Object.defineProperty(config, 'secret', { value: secret });
  return Object.freeze(config);
}

export function canonicalActorPayload({ userId, chatId, messageId, timestamp, text } = {}) {
  if (!isCanonicalActor(userId) || !isCanonicalActor(chatId) || !matches(MESSAGE_ID, messageId) || !matches(TIMESTAMP, timestamp)) fail('assertion_malformed');
  if (chatId !== userId) fail('actor_not_private');
  if (typeof text !== 'string' || text.length > 1000 || hasUnpairedSurrogate(text)) fail('assertion_body_invalid');
  return ['clinova-actor-v1', userId, chatId, messageId, timestamp, text].join('\n');
}

export function createMemoryReplayStore({ maxEntries = 10000, now = Date.now } = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 10000 || typeof now !== 'function') throw new TypeError('Invalid replay store configuration');
  const entries = new Map();
  return Object.freeze({
    // No await: purge, duplicate detection and insertion are one atomic JS turn.
    checkAndRecord(key, finalAcceptedSecond, nowSeconds = Math.floor(now() / 1000)) {
      if (typeof key !== 'string' || !matches(/^[1-9][0-9]{0,19}:[1-9][0-9]{0,29}$/, key) ||
          !Number.isSafeInteger(finalAcceptedSecond) || !Number.isSafeInteger(nowSeconds) || finalAcceptedSecond < nowSeconds) throw new TypeError('Invalid replay admission');
      for (const [savedKey, expiry] of entries) if (nowSeconds > expiry) entries.delete(savedKey);
      if (entries.has(key)) return 'replay';
      if (entries.size >= maxEntries) return 'full';
      entries.set(key, finalAcceptedSecond);
      return 'accepted';
    },
  });
}

export function createActorAssertionVerifier({ secret, maxSkewSeconds = 60, now = Date.now, replayStore } = {}) {
  if (!validSecret(secret) || !Number.isInteger(maxSkewSeconds) || maxSkewSeconds < 5 || maxSkewSeconds > 300 || typeof now !== 'function' || typeof replayStore?.checkAndRecord !== 'function') throw new TypeError('Invalid actor assertion verifier configuration');
  // Not exposed by the returned verifier, its errors or its verified identity.
  const key = Buffer.from(secret, 'utf8');
  return Object.freeze({
    verify(headers, body) {
      const selected = new Map();
      for (const [name, value] of Object.entries(headers ?? {})) {
        const lower = name.toLowerCase();
        if (!ACTOR_ASSERTION_HEADERS.includes(lower)) continue;
        if (selected.has(lower)) fail('assertion_malformed');
        selected.set(lower, value);
      }
      const values = ACTOR_ASSERTION_HEADERS.map(name => selected.get(name));
      if (values.some(value => value === undefined || value === null || value === '')) fail('assertion_missing');
      const [userId, chatId, messageId, timestamp, signature] = values;
      if (!isCanonicalActor(userId) || !isCanonicalActor(chatId) || !matches(MESSAGE_ID, messageId) || !matches(TIMESTAMP, timestamp) || !matches(SIGNATURE, signature)) fail('assertion_malformed');
      if (chatId !== userId) fail('actor_not_private');
      const snapshot = now();
      if (!Number.isFinite(snapshot)) throw new TypeError('Assertion clock unavailable');
      const nowSeconds = Math.floor(snapshot / 1000);
      if (Math.abs(nowSeconds - Number(timestamp)) > maxSkewSeconds) fail('assertion_stale');
      const actor = body?.actor, message = body?.message;
      if (!actor || Array.isArray(actor) || !message || Array.isArray(message) ||
          typeof actor.user_id !== 'string' || typeof actor.chat_id !== 'string' || typeof message.id !== 'string' ||
          typeof message.text !== 'string' || message.text.length > 1000 || hasUnpairedSurrogate(message.text)) fail('assertion_body_invalid');
      // Well-typed but different identities retain the explicit table mapping.
      if (actor.user_id !== userId || actor.chat_id !== chatId || message.id !== messageId) fail('assertion_body_mismatch');
      const canonical = canonicalActorPayload({ userId, chatId, messageId, timestamp, text: message.text });
      const expected = createHmac('sha256', key).update(canonical, 'utf8').digest();
      const supplied = Buffer.from(signature, 'hex');
      if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) fail('assertion_invalid');
      const admission = replayStore.checkAndRecord(`${userId}:${messageId}`, Number(timestamp) + maxSkewSeconds, nowSeconds);
      if (admission === 'replay') fail('assertion_replay');
      if (admission === 'full') fail('assertion_capacity');
      if (admission !== 'accepted') throw new TypeError('Replay store unavailable');
      return Object.freeze({ userId, chatId, messageId, timestamp });
    },
  });
}
