import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { canonicalActorPayload, createActorAssertionVerifier, createMemoryReplayStore, readActorAssertionConfig, ActorAssertionError } from '../src/security/actor-assertion.js';
import { PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN, FIXED_NOW, FIXED_TIMESTAMP, CANONICAL_BYTES, FIXTURE_BODY, signedHeaders, testVerifier, syntheticEnv } from './fixtures/actor-assertions.js';

const bodyFor = (id = '1', user = '111', text = '/case_new') => ({ actor: { user_id: user, chat_id: user }, message: { id, text } });
function rejected(headers, body, code, verifier = testVerifier()) {
  assert.throws(() => verifier.verify(headers, body), cause => {
    assert.equal(cause instanceof ActorAssertionError, true, 'typed assertion rejection');
    assert.equal(cause.code, code);
    for (const value of [PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN, headers?.['x-clinova-actor-signature']]) {
      if (typeof value === 'string' && value.length > 20) assert.equal(String(cause).includes(value), false, 'no sensitive error value');
    }
    return true;
  });
}

test('ASSERT-01 independent canonical bytes, Unicode, whitespace and HMAC known input', () => {
  const canonical = canonicalActorPayload({ userId: '111', chatId: '111', messageId: '1', timestamp: FIXED_TIMESTAMP, text: FIXTURE_BODY.message.text });
  assert.equal(Buffer.from(canonical).equals(CANONICAL_BYTES), true, 'canonical byte fixture');
  const headers = signedHeaders(FIXTURE_BODY);
  const known = createHmac('sha256', PUBLIC_TEST_KEY).update(CANONICAL_BYTES).digest('hex');
  assert.equal(headers['x-clinova-actor-signature'] === known, true, 'independent HMAC fixture equality');
  assert.deepEqual(testVerifier().verify(headers, FIXTURE_BODY), { userId: '111', chatId: '111', messageId: '1', timestamp: FIXED_TIMESTAMP });
  for (const text of ['', 'café', 'e\u0301', '🧪', ' \t/case_new  ', 'a\nb', 'a\r\nb', 'a\n', 'a'.repeat(1000), '🧪'.repeat(500)]) {
    const body = bodyFor('1', '111', text);
    assert.equal(testVerifier().verify(signedHeaders(body), body).userId, '111');
    const payload = canonicalActorPayload({ userId: '111', chatId: '111', messageId: '1', timestamp: FIXED_TIMESTAMP, text });
    assert.equal(payload === `clinova-actor-v1\n111\n111\n1\n${FIXED_TIMESTAMP}\n${text}`, true, 'no added delimiter or normalization');
  }
});

test('ASSERT-02 decoder parity uses signing clock, never delayed Telegram message time', async () => {
  const source = await readFile(new URL('../n8n/build/s01_route_incoming.js', import.meta.url), 'utf8');
  class FixedDate extends Date { static now() { return FIXED_NOW + 999; } }
  const update = { update_id: 100, message: { date: 100, message_id: 1, chat: { id: 111, type: 'private' }, from: { id: 111 }, text: FIXTURE_BODY.message.text } };
  const decode = new Function('$input', '$env', '$vars', 'process', '$getWorkflowStaticData', 'Date', 'return (async()=>{' + source + '})();');
  const [item] = await decode({ all: () => [{ json: update }] }, { PHARMACIST_TELEGRAM_IDS: '111' }, {}, { env: {} }, () => ({}), FixedDate);
  assert.equal(item.json.actor_assertion_ready, true);
  assert.equal(item.json.assertion_timestamp, FIXED_TIMESTAMP);
  assert.equal(Buffer.from(item.json.actor_canonical).equals(CANONICAL_BYTES), true, 'decoder byte fixture');
  assert.equal(item.json.actor_signature, undefined);
});

test('ASSERT-03 header normalization is strict, case-insensitive names only', () => {
  const body = bodyFor(), headers = signedHeaders(body);
  const mixed = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toUpperCase(), value]));
  assert.equal(testVerifier().verify(mixed, body).userId, '111');
  for (const name of Object.keys(headers).filter(name => name.startsWith('x-clinova'))) {
    const missing = { ...headers }; delete missing[name]; rejected(missing, body, 'assertion_missing');
    for (const value of [[headers[name]], headers[name] + ',' + headers[name], ' ' + headers[name], headers[name] + '\n']) {
      rejected({ ...headers, [name]: value }, body, 'assertion_malformed');
    }
    rejected({ ...headers, [name.toUpperCase()]: headers[name] }, body, 'assertion_malformed');
  }
  for (const name of ['user', 'chat', 'message', 'timestamp']) {
    const field = 'x-clinova-actor-' + name;
    const bound = name === 'message' ? 30 : name === 'timestamp' ? 12 : 20;
    for (const value of ['0', '01', '+1', '-1', '1.0', '1e2', '1 000', '1'.repeat(bound + 1), 111]) rejected({ ...headers, [field]: value }, body, 'assertion_malformed');
  }
  for (const value of ['A'.repeat(64), 'f'.repeat(63), 'f'.repeat(65), 'g'.repeat(64)]) rejected({ ...headers, 'x-clinova-actor-signature': value }, body, 'assertion_malformed');
});

test('ASSERT-04 body types, text integrity and private identity map to closed errors', () => {
  const body = bodyFor(), headers = signedHeaders(body);
  for (const altered of [null, {}, { ...body, actor: {} }, { ...body, actor: { user_id: 111, chat_id: '111' } }, { ...body, message: { id: 1, text: '/case_new' } }, { ...body, message: { id: '1' } }]) rejected(headers, altered, 'assertion_body_invalid');
  for (const text of [null, 1, {}, 'x'.repeat(1001), '\ud800', '\udc00', 'x\ud800y']) rejected(headers, bodyFor('1', '111', text), 'assertion_body_invalid');
  rejected(headers, bodyFor('2'), 'assertion_body_mismatch');
  rejected(headers, bodyFor('1', '222'), 'assertion_body_mismatch');
  rejected(headers, bodyFor('1', '111', '/case altered'), 'assertion_invalid');
  rejected(signedHeaders(body, { secret: 'different-public-synthetic-key-never-deploy' }), body, 'assertion_invalid');
  rejected({ ...headers, 'x-clinova-actor-chat': '222' }, body, 'actor_not_private');
});

test('ASSERT-05 inclusive skew boundaries and one shared wall-clock snapshot', () => {
  const body = bodyFor();
  for (const delta of [-60, 60]) {
    let clocks = 0, observed;
    const verifier = testVerifier({ now: () => { clocks++; return FIXED_NOW; }, replayStore: { checkAndRecord: (...args) => { observed = args; return 'accepted'; } } });
    verifier.verify(signedHeaders(body, { timestamp: String(Number(FIXED_TIMESTAMP) + delta) }), body);
    assert.equal(clocks, 1);
    assert.equal(observed[2], FIXED_NOW / 1000);
    assert.equal(observed[1], Number(FIXED_TIMESTAMP) + delta + 60);
  }
  for (const delta of [-61, 61]) rejected(signedHeaders(body, { timestamp: String(Number(FIXED_TIMESTAMP) + delta) }), body, 'assertion_stale');
});

test('ASSERT-06 atomic replay, re-signing, actor separation and no invalid consumption', async () => {
  const verifier = testVerifier(), body = bodyFor(), headers = signedHeaders(body);
  rejected(signedHeaders(body, { secret: 'different-public-synthetic-key-never-deploy' }), body, 'assertion_invalid', verifier);
  const copies = await Promise.allSettled([Promise.resolve().then(() => verifier.verify(headers, body)), Promise.resolve().then(() => verifier.verify(headers, body))]);
  assert.deepEqual(copies.map(item => item.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(copies.find(item => item.status === 'rejected').reason.code, 'assertion_replay');
  rejected(signedHeaders(body, { timestamp: String(Number(FIXED_TIMESTAMP) + 1) }), body, 'assertion_replay', verifier);
  const other = bodyFor('1', '222'); assert.equal(verifier.verify(signedHeaders(other), other).userId, '222');
  assert.equal(testVerifier().verify(headers, body).userId, '111', 'a fresh process store has NO restart protection');
});

test('ASSERT-07 full cache retains live duplicates, scans unordered expiry and final valid second', () => {
  const store = createMemoryReplayStore({ maxEntries: 2, now: () => 100000 });
  assert.equal(store.checkAndRecord('111:1', 200), 'accepted');
  assert.equal(store.checkAndRecord('111:2', 110), 'accepted');
  assert.equal(store.checkAndRecord('111:3', 300, 110), 'full');
  assert.equal(store.checkAndRecord('111:2', 300, 110), 'replay');
  assert.equal(store.checkAndRecord('111:3', 300, 111), 'accepted');
  assert.equal(store.checkAndRecord('111:1', 300, 111), 'replay');
  const verifier = testVerifier({ maxEntries: 1 });
  const one = bodyFor(), two = bodyFor('2');
  verifier.verify(signedHeaders(one), one);
  rejected(signedHeaders(two), two, 'assertion_capacity', verifier);
  rejected(signedHeaders(one), one, 'assertion_replay', verifier);
});

test('ASSERT-08 construction/configuration fail closed without value-bearing errors', () => {
  for (const args of [{}, { secret: PUBLIC_TEST_KEY }, { secret: PUBLIC_TEST_KEY, replayStore: {} }, { secret: PUBLIC_TEST_KEY, replayStore: createMemoryReplayStore(), maxSkewSeconds: 4 }, { secret: PUBLIC_TEST_KEY, replayStore: createMemoryReplayStore(), now: null }]) assert.throws(() => createActorAssertionVerifier(args), TypeError);
  for (const maxEntries of [0, 10001, 1.2]) assert.throws(() => createMemoryReplayStore({ maxEntries }), TypeError);
  for (const value of ['', 'short', 'x'.repeat(513), 'sb_secret_' + 'x'.repeat(40), 'sbp_' + 'x'.repeat(40), PUBLIC_TEST_TOKEN]) {
    assert.throws(() => readActorAssertionConfig(syntheticEnv({ CLINOVA_ACTOR_ASSERTION_SECRET: value })), cause => {
      assert.equal(value.length > 20 && String(cause).includes(value), false, 'configuration redacts rejected key'); return true;
    });
  }
  for (const raw of ['4', '301', '60s', '6e1', '60.0', '', '60\n']) assert.throws(() => readActorAssertionConfig(syntheticEnv({ CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS: raw })));
  for (const raw of ['5', '300']) assert.equal(readActorAssertionConfig(syntheticEnv({ CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS: raw })).maxSkewSeconds, Number(raw));
  assert.equal(readActorAssertionConfig(syntheticEnv()).maxSkewSeconds, 60);
  assert.throws(() => readActorAssertionConfig(syntheticEnv({ SUPABASE_PHARMACIST_PASSWORD: PUBLIC_TEST_KEY })));
  assert.throws(() => new ActorAssertionError('unlisted'));
});
