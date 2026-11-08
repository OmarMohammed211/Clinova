import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCloudWorkflow, sourceCredentials } from '../n8n/build/cloud-export.mjs';
import { ACTOR_CREDENTIAL_PLACEHOLDER, ASSERTION_HEADERS, validateWorkflow } from '../n8n/build/generator.mjs';

const canonical = JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json', import.meta.url), 'utf8'));
const telegramCredential = { id: 'synthetic-telegram', name: 'Synthetic Telegram' };
const blocked = new Proxy({}, { get() { throw new Error('Environment access is blocked'); } });
const byName = (workflow, name) => workflow.nodes.find(node => node.name === name);

async function route(workflow, { user = 111, chat = user, voice = false, callback = false, kind = 'message', text = '/case_new', chatType = chat < 0 ? 'group' : 'private', messageId = 1, extra = {} } = {}, staticData = {}) {
  const message = { message_id: messageId, from: { id: user }, chat: { id: chat, type: chatType }, text, ...extra };
  if (voice) message.voice = { file_id: 'synthetic-voice' };
  const update = callback ? { callback_query: { id: 'synthetic-callback', from: { id: user }, message, data: 'synthetic' } } : { update_id: 1, [kind]: message };
  const decode = new Function('$input', '$getWorkflowStaticData', '$env', 'process', '$vars', 'return async function(){' + byName(workflow, 'Decode Incoming Update').parameters.jsCode + '}');
  const [item] = await decode({ all: () => [{ json: update }] }, () => staticData, blocked, blocked, blocked)();
  if (!item) return { suppressed: true, allowed: false };
  const condition = byName(workflow, 'Private Authorized Message?').parameters.conditions.conditions[0];
  const evaluate = new Function('$json', 'return (' + condition.leftValue.match(/^=\{\{([\s\S]*)\}\}$/)[1] + ');');
  return { allowed: evaluate(item.json), decoded: item.json };
}

test('Cloud allowlists admit only configured private senders with all environment access blocked', async () => {
  const workflow = createCloudWorkflow(canonical, { telegramCredential, pharmacistIds: ['111'], queryIds: ['333'] });
  for (const [input, allowed] of [
    [{ user: 111 }, true], [{ user: 333 }, true], [{ user: 222 }, false],
    [{ chat: -777 }, false], [{ chat: 222 }, false], [{ voice: true }, false],
    [{ callback: true }, false], [{ user: 0 }, false],
  ]) assert.equal((await route(workflow, input)).allowed, allowed, JSON.stringify(input));
  const query = await route(workflow, { user: 333 });
  assert.equal(query.decoded.is_pharmacist, false);
  assert.equal(query.decoded.access_level, 'query_only');
  const closed = createCloudWorkflow(canonical, { telegramCredential });
  assert.equal((await route(closed)).allowed, false);
});

test('Cloud export keeps the restricted graph and uses credential references without token expressions', () => {
  const original = structuredClone(canonical);
  const workflow = createCloudWorkflow(canonical, {
    pharmacistIds: ['111'], backendUrl: 'https://safety.example.test/base/',
    telegramCredential: { ...telegramCredential, data: 'must-not-be-exported' },
    apiCredential: { id: 'synthetic-api', name: 'Synthetic API', token: 'must-not-be-exported' },
  });
  const http = byName(workflow, 'Call Phase 1 Safety API');
  assert.equal(http.parameters.url, 'https://safety.example.test/base/v1/workflow/events');
  assert.equal(http.parameters.authentication, 'genericCredentialType');
  assert.equal(http.parameters.genericAuthType, 'httpHeaderAuth');
  assert.deepEqual(http.parameters.headerParameters.parameters, ASSERTION_HEADERS);
  assert.equal(http.parameters.sendHeaders, true);
  assert.deepEqual(http.credentials, { httpHeaderAuth: { id: 'synthetic-api', name: 'Synthetic API' } });
  assert.equal(http.onError, 'continueRegularOutput');
  assert.equal(workflow.nodes.length, 7);
  assert.equal(workflow.active, false);
  assert.deepEqual(workflow.pinData, {});
  assert.deepEqual(workflow.connections, canonical.connections);
  assert.deepEqual(workflow.settings, canonical.settings);
  for (const name of ['Private Authorized Message?', 'Render Restricted Status']) {
    assert.deepEqual(byName(workflow, name).parameters, byName(canonical, name).parameters);
  }
  for (const name of ['Telegram Trigger', 'Send Phase 1 Safety Hold']) {
    assert.deepEqual(byName(workflow, name).credentials.telegramApi, telegramCredential);
  }
  assert.doesNotMatch(JSON.stringify(workflow), /\$env|\$vars|process\.env|CLINOVA_SAFETY_API_TOKEN|must-not-be-exported|Access denied/);
  assert.deepEqual(canonical, original);
});

test('Cloud export rejects invalid configuration and defaults to an unconfigured backend', () => {
  for (const pharmacistIds of [['*'], ['0'], ['-111'], [111], ['111,222']]) {
    assert.throws(() => createCloudWorkflow(canonical, { telegramCredential, pharmacistIds }), /positive numeric/);
  }
  for (const backendUrl of ['http://safety.example.test', 'https://user:password@safety.example.test', 'https://safety.example.test?token=secret', 'https://safety.example.test#token', 'invalid']) {
    assert.throws(() => createCloudWorkflow(canonical, { telegramCredential, backendUrl }), /Backend base URL/);
  }
  assert.throws(() => createCloudWorkflow(canonical), /credential ID and name/);
  assert.throws(() => createCloudWorkflow({ nodes: [] }, { telegramCredential }), /seven-node/);
  const workflow = createCloudWorkflow(canonical, { telegramCredential });
  const http = byName(workflow, 'Call Phase 1 Safety API');
  assert.equal(http.parameters.url, 'https://clinova-backend.invalid/v1/workflow/events');
  assert.equal(http.credentials.httpHeaderAuth.id, 'REPLACE_ME_SAFETY_API_CREDENTIAL');
});

test('Cloud credentials are recovered from suffixed imports without copying the duplicate graph', () => {
  const trigger = byName(canonical, 'Telegram Trigger');
  const api = byName(canonical, 'Call Phase 1 Safety API');
  const selected = { id: 'synthetic-selected-api', name: 'Synthetic selected API' };
  const downloaded = { nodes: [
    { ...trigger, credentials: { telegramApi: telegramCredential } },
    { ...trigger, name: 'Telegram Trigger1', credentials: { telegramApi: telegramCredential } },
    api,
    { ...api, name: 'Call Phase 1 Safety API1' },
    { ...api, name: 'Call Phase 1 Safety API2', parameters: {
      method: 'POST', url: 'https://safety.example.test/v1/workflow/events',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true,
    }, credentials: { httpHeaderAuth: { ...selected, data: 'must-not-be-exported' } } },
  ] };
  const refs = sourceCredentials(downloaded);
  assert.deepEqual(refs, { telegramCredential, apiCredential: selected, actorCredential: undefined });
  const clean = createCloudWorkflow(canonical, { ...refs, pharmacistIds: ['111'], backendUrl: 'https://safety.example.test' });
  assert.equal(clean.nodes.length, 7);
  const rebuilt = byName(clean, 'Call Phase 1 Safety API');
  assert.deepEqual(rebuilt.credentials.httpHeaderAuth, selected);
  assert.equal(rebuilt.parameters.specifyBody, 'json');
  assert.equal(rebuilt.parameters.jsonBody, api.parameters.jsonBody);
  assert.deepEqual(rebuilt.parameters.headerParameters.parameters, ASSERTION_HEADERS);
});

test('Cloud credential selection rejects ambiguity and ignores placeholder references', () => {
  const trigger = byName(canonical, 'Telegram Trigger');
  const api = byName(canonical, 'Call Phase 1 Safety API');
  assert.deepEqual(sourceCredentials({ nodes: [
    trigger,
    { ...trigger, name: 'Telegram Trigger1', credentials: { telegramApi: telegramCredential } },
  ] }), { telegramCredential, apiCredential: undefined, actorCredential: undefined });
  assert.throws(() => sourceCredentials({ nodes: [
    { ...trigger, credentials: { telegramApi: telegramCredential } },
    { ...trigger, name: 'Telegram Trigger1', credentials: { telegramApi: { id: 'another-bot', name: 'Another bot' } } },
  ] }), /multiple distinct telegramApi/);
  const configuredApi = id => ({ ...api, parameters: { ...api.parameters, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' }, credentials: { httpHeaderAuth: { id, name: 'Synthetic API' } } });
  assert.throws(() => sourceCredentials({ nodes: [configuredApi('one'), configuredApi('two')] }), /multiple distinct httpHeaderAuth/);
});

test('Cloud signer is Crypto v2 credential-backed, reference-only, stop-on-error and unconfigured explicitly', () => {
  const signer = byName(canonical, 'Sign Actor Assertion');
  assert.deepEqual(signer.parameters, { action: 'hmac', type: 'SHA256', binaryData: false, encoding: 'hex', value: '={{ $json.actor_canonical }}', dataPropertyName: 'actor_signature' });
  assert.equal(signer.typeVersion, 2); assert.equal(signer.onError, 'stopWorkflow'); assert.equal(signer.retryOnFail, false);
  assert.deepEqual(signer.credentials, { crypto: ACTOR_CREDENTIAL_PLACEHOLDER });
  const unconfigured = createCloudWorkflow(canonical, { telegramCredential });
  assert.equal(unconfigured.meta.unconfiguredActorCredential, true);
  const actorCredential = { id: 'synthetic-actor', name: 'Synthetic Actor' };
  const configured = createCloudWorkflow(canonical, { telegramCredential, actorCredential: { ...actorCredential, data: { hmacSecret: 'must-not-be-exported' } } });
  assert.equal(configured.meta.unconfiguredActorCredential, false);
  assert.deepEqual(byName(configured, 'Sign Actor Assertion').credentials, { crypto: actorCredential });
  assert.equal(JSON.stringify(configured).includes('must-not-be-exported'), false, 'credential data excluded');
  assert.equal(byName(configured, 'Decode Incoming Update').credentials, undefined);
  assert.deepEqual(Object.keys(byName(configured, 'Call Phase 1 Safety API').credentials), ['httpHeaderAuth']);
  assert.equal(byName(configured, 'Call Phase 1 Safety API').retryOnFail, false);
  assert.deepEqual(validateWorkflow(configured, { cloud: true }), []);
  assert.deepEqual(configured.connections['Private Authorized Message?'].main[0].map(edge => edge.node), ['Sign Actor Assertion']);
  assert.deepEqual(configured.connections['Sign Actor Assertion'].main[0].map(edge => edge.node), ['Call Phase 1 Safety API']);
});

test('Cloud signing credentials recover from suffixed imports, reject conflicts and exact-placeholder drift', () => {
  const signer = byName(canonical, 'Sign Actor Assertion'), chosen = { id: 'synthetic-crypto', name: 'Synthetic Crypto' };
  const copy = (ref, name = 'Sign Actor Assertion2') => ({ ...signer, name, credentials: { crypto: ref } });
  const source = { nodes: [signer, copy({ ...chosen, hmacSecret: 'must-not-be-exported' })] };
  const original = structuredClone(source);
  assert.deepEqual(sourceCredentials(source).actorCredential, chosen); assert.deepEqual(source, original);
  for (const conflicting of [{ id: 'different', name: chosen.name }, { id: chosen.id, name: 'Different name' }]) assert.throws(() => sourceCredentials({ nodes: [copy(chosen), copy(conflicting)] }), /multiple distinct crypto/);
  assert.equal(sourceCredentials({ nodes: [signer] }).actorCredential, undefined);
  for (const actorCredential of [{ ...ACTOR_CREDENTIAL_PLACEHOLDER, name: 'Wrong placeholder' }, { id: 'REPLACE_ME_OTHER', name: 'Other' }]) {
    assert.throws(() => createCloudWorkflow(canonical, { telegramCredential, actorCredential }), /placeholder/);
  }
  for (const mutation of [{ typeVersion: 1 }, { parameters: { ...signer.parameters, action: 'hash' } }, { parameters: { ...signer.parameters, binaryData: true } }]) {
    assert.equal(sourceCredentials({ nodes: [{ ...copy(chosen), ...mutation }] }).actorCredential, undefined);
  }
});

test('Cloud decoder rejects non-original/unsafe/malformed updates and truly deduplicates shared static data', async () => {
  const workflow = createCloudWorkflow(canonical, { telegramCredential, pharmacistIds: ['111', '9007199254740991'] });
  for (const scenario of [
    { kind: 'edited_message' }, { kind: 'channel_post' }, { kind: 'edited_channel_post' },
    { chatType: undefined, extra: { chat: { id: 111 } } }, { extra: { caption: 'caption only', text: undefined } },
    { user: Number.MAX_SAFE_INTEGER + 1 }, { chat: Number.MAX_SAFE_INTEGER + 1 }, { messageId: Number.MAX_SAFE_INTEGER + 1 },
    { user: '0111' }, { messageId: '0' }, { messageId: '1'.repeat(31) },
    { text: 123 }, { text: 'x'.repeat(1001) }, { text: '\ud800' }, { text: '\udc00' },
    { voice: true }, { extra: { audio: {} } }, { callback: true },
  ]) {
    const result = await route(workflow, scenario);
    assert.equal(result.allowed, false, 'unsafe update denied');
    assert.equal(result.decoded.actor_assertion_ready, false);
    assert.equal(result.decoded.actor_canonical, undefined); assert.equal(result.decoded.assertion_timestamp, undefined);
  }
  const text = '  /case_new\r\n🧪 é e\u0301';
  const shared = {}, one = await route(workflow, { text }, shared), two = await route(workflow, { text }, shared);
  assert.equal(one.allowed, true); assert.equal(one.decoded.text, text); assert.equal(two.suppressed, true);
  assert.equal(one.decoded.actor_signature, undefined);
  for (const name of ['secret', 'hmacSecret', 'CLINOVA_ACTOR_ASSERTION_SECRET']) assert.equal(Object.hasOwn(one.decoded, name), false);
  const callbacks = {}; await route(workflow, { callback: true }, callbacks);
  assert.equal((await route(workflow, { callback: true }, callbacks)).suppressed, true);
  const maxSafe = await route(workflow, { user: Number.MAX_SAFE_INTEGER }); assert.equal(maxSafe.allowed, true);
});

test('Cloud export rejects tampered graphs, missing headers, retained executions and unsigned error bypass', () => {
  const mutate = fn => { const copy = structuredClone(canonical); fn(copy); assert.throws(() => createCloudWorkflow(copy, { telegramCredential }), /validated seven-node/); };
  mutate(w => { w.connections['Private Authorized Message?'].main[0][0].node = 'Call Phase 1 Safety API'; });
  mutate(w => { byName(w, 'Sign Actor Assertion').continueOnFail = true; });
  mutate(w => { byName(w, 'Call Phase 1 Safety API').retryOnFail = true; });
  mutate(w => { byName(w, 'Call Phase 1 Safety API').parameters.headerParameters.parameters.pop(); });
  mutate(w => { byName(w, 'Sign Actor Assertion').parameters.hmacSecret = 'public-never-export'; });
  mutate(w => { w.settings.saveManualExecutions = true; });
  mutate(w => { w.settings.saveExecutionProgress = true; });
  mutate(w => { w.pinData = { 'Sign Actor Assertion': [{}] }; });
  mutate(w => { w.active = true; });
});

test('Cloud CLI labels expected unconfigured credentials, preserves inputs and refuses overwrites', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const tempRoot = process.platform === 'win32' ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : tmpdir();
  const directory = await mkdtemp(join(tempRoot, 'clinova-cloud-s1-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source.json'), output = join(directory, 'expected.json');
  const input = JSON.stringify({ nodes: [{ ...byName(canonical, 'Telegram Trigger'), credentials: { telegramApi: telegramCredential } }] });
  await writeFile(source, input);
  const script = fileURLToPath(new URL('../n8n/build/cloud-export.mjs', import.meta.url));
  const run = extra => spawnSync(process.execPath, [script, '--source', source, '--pharmacist-ids', '111', ...extra], { encoding: 'utf8' });
  const expected = run(['--output', output, '--expect-unconfigured-actor']);
  assert.equal(expected.status, 0); assert.match(expected.stdout, /^actor-assertion-credential-unconfigured/m);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).meta.unconfiguredActorCredential, true);
  assert.equal(run(['--output', join(directory, 'unexpected.json')]).status, 2);
  assert.equal(run(['--output', source]).status, 1); assert.equal(run(['--output', output]).status, 1);
  assert.equal(run(['--output', join(directory, 'bad.json'), '--hmac-secret', 'synthetic-do-not-accept']).status, 1);
  assert.equal(await readFile(source, 'utf8'), input);
});
