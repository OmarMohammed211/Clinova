// Build a Cloud deployment from the current seven-node export. Only credential
// references are copied from the downloaded workflow; its legacy nodes are not.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ACTOR_CREDENTIAL_PLACEHOLDER, ASSERTION_HEADERS, validateWorkflow } from './generator.mjs';

const canonicalPath = fileURLToPath(new URL('../clinova-workflow.json', import.meta.url));
const defaultOutput = fileURLToPath(new URL('../cloud-ready-workflow.json', import.meta.url));

function ids(value) {
  if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || /^[1-9][0-9]{0,19}$/.exec(id)?.[0] !== id)) {
    throw new TypeError('Allowlist entries must be positive numeric Telegram user ID strings');
  }
  return [...new Set(value)].join(',');
}

function credentialReference(value) {
  if (!value || typeof value.id !== 'string' || !value.id.trim() || typeof value.name !== 'string' || !value.name.trim()) {
    throw new TypeError('A credential ID and name are required');
  }
  return { id: value.id, name: value.name };
}

function uniqueCredential(nodes, type) {
  const references = new Map();
  for (const node of nodes) {
    const ref = node.credentials?.[type];
    if (!ref) continue;
    if (type === 'crypto' && isActorPlaceholder(ref)) continue;
    if (type !== 'crypto' && (typeof ref.id !== 'string' || !ref.id.trim() || ref.id.startsWith('REPLACE_ME'))) continue;
    const selected = credentialReference(ref);
    references.set(selected.id + '\0' + selected.name, selected);
  }
  if (references.size > 1) throw new TypeError(`Source contains multiple distinct ${type} credentials; use an export with an unambiguous selection`);
  return references.values().next().value;
}

function isActorPlaceholder(ref) {
  const exact = ref?.id === ACTOR_CREDENTIAL_PLACEHOLDER.id && ref?.name === ACTOR_CREDENTIAL_PLACEHOLDER.name;
  if (!exact && (String(ref?.id).startsWith('REPLACE_ME') || String(ref?.name).startsWith('REPLACE_ME'))) throw new TypeError('Invalid actor credential placeholder');
  return exact;
}

export function sourceCredentials(workflow) {
  if (!Array.isArray(workflow?.nodes)) throw new TypeError('Source must be an n8n workflow export');
  return {
    telegramCredential: uniqueCredential(workflow.nodes.filter(node => node.type === 'n8n-nodes-base.telegramTrigger'), 'telegramApi'),
    // Importing into an occupied canvas adds suffixed copies. The original
    // unsuffixed API node can still have no credential while the new one does.
    apiCredential: uniqueCredential(workflow.nodes.filter(node =>
      node.type === 'n8n-nodes-base.httpRequest' &&
      node.parameters?.authentication === 'genericCredentialType' &&
      node.parameters?.genericAuthType === 'httpHeaderAuth' &&
      (node.name.startsWith('Call Phase 1 Safety API') || String(node.parameters.url).includes('/v1/workflow/events'))
    ), 'httpHeaderAuth'),
    actorCredential: uniqueCredential(workflow.nodes.filter(node =>
      node.type === 'n8n-nodes-base.crypto' && node.typeVersion === 2 &&
      node.parameters?.action === 'hmac' && node.parameters?.type === 'SHA256' &&
      node.parameters?.binaryData === false &&
      node.parameters?.encoding === 'hex' && node.parameters?.value === '={{ $json.actor_canonical }}' &&
      node.parameters?.dataPropertyName === 'actor_signature'
    ), 'crypto'),
  };
}

function endpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError('Backend base URL must be HTTPS'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new TypeError('Backend base URL must be HTTPS without credentials, query or fragment');
  }
  return url.href.replace(/\/+$/, '') + '/v1/workflow/events';
}

export function createCloudWorkflow(canonical, {
  pharmacistIds = [], queryIds = [], telegramCredential,
  backendUrl = 'https://clinova-backend.invalid',
  apiCredential = { id: 'REPLACE_ME_SAFETY_API_CREDENTIAL', name: 'Clinova Safety API (Header Auth)' },
  actorCredential = ACTOR_CREDENTIAL_PLACEHOLDER,
} = {}) {
  if (validateWorkflow(canonical).length) {
    throw new TypeError('Build from the current validated seven-node Phase 1 export');
  }
  const pharmacists = ids(pharmacistIds), queryUsers = ids(queryIds);
  const telegram = credentialReference(telegramCredential);
  const api = credentialReference(apiCredential);
  const actor = credentialReference(actorCredential);
  const unconfiguredActorCredential = isActorPlaceholder(actor);
  const workflow = structuredClone(canonical);
  const node = name => workflow.nodes.find(item => item.name === name);
  const decode = node('Decode Incoming Update');
  const reader = /function getenv\(name\) \{[\s\S]*?\n\}/g;
  if ([...decode.parameters.jsCode.matchAll(reader)].length !== 1) {
    throw new TypeError('Expected one access-list configuration reader');
  }
  decode.parameters.jsCode = decode.parameters.jsCode
    .replace('applies access control via env,', 'applies configured access control,')
    .replace(reader, [
      'function getenv(name) {',
      '  // Non-secret, administrator-configured Cloud allowlists.',
      '  // Edit these lists here; no Cloud Variables subscription is required.',
      `  if (name === 'PHARMACIST_TELEGRAM_IDS') return ${JSON.stringify(pharmacists)};`,
      `  if (name === 'CLINOVA_QUERY_TELEGRAM_IDS') return ${JSON.stringify(queryUsers)};`,
      "  return '';",
      '}',
    ].join('\n'));
  decode.notes = 'Cloud access lists are configured in getenv() in this node. Only explicitly listed private senders reach the safety API.';

  const http = node('Call Phase 1 Safety API');
  http.parameters.url = endpoint(backendUrl);
  http.parameters.authentication = 'genericCredentialType';
  http.parameters.genericAuthType = 'httpHeaderAuth';
  http.parameters.sendHeaders = true;
  http.parameters.headerParameters = { parameters: canonical.nodes.find(item => item.name === http.name).parameters.headerParameters.parameters.filter(header =>
    ASSERTION_HEADERS.some(expected => expected.name === header.name && expected.value === header.value)
  ).map(header => ({ ...header })) };
  http.credentials = { httpHeaderAuth: api };
  http.notes = 'Set the reachable HTTPS safety API URL and select a Header Auth credential: Name Authorization; Value Bearer <the same token configured on the backend>. The .invalid default is a setup placeholder.';
  node('Sign Actor Assertion').credentials = { crypto: actor };
  for (const item of workflow.nodes) {
    if (item.credentials?.telegramApi) item.credentials.telegramApi = { ...telegram };
  }
  workflow.name = 'Clinova Phase 1 Cloud';
  workflow.active = false;
  workflow.pinData = {};
  workflow.meta = { description: 'Seven-node inactive Cloud foundation: credential-backed HMAC and Bearer authentication, restricted status replies. Publication requires separate operator approval.', unconfiguredActorCredential };
  if (validateWorkflow(workflow, { cloud: true }).length) throw new TypeError('Cloud workflow validation failed');
  return workflow;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
  const { values } = parseArgs({ options: {
    source: { type: 'string' },
    'pharmacist-ids': { type: 'string' },
    'query-ids': { type: 'string', default: '' },
    'backend-url': { type: 'string' },
    output: { type: 'string', default: defaultOutput },
    'expect-unconfigured-actor': { type: 'boolean', default: false },
  } });
  if (!values.source || values['pharmacist-ids'] === undefined) {
    throw new TypeError('Required: --source <downloaded workflow.json> --pharmacist-ids <comma-separated numeric IDs>');
  }
  const output = resolve(values.output), source = resolve(values.source);
  if ([source, canonicalPath].some(file => file.toLowerCase() === output.toLowerCase())) {
    throw new TypeError('Output must not overwrite the source or canonical workflow');
  }
  if (existsSync(output)) throw new TypeError('Output must be a new file; existing exports are read-only');
  const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const downloaded = read(source);
  const { telegramCredential, apiCredential, actorCredential } = sourceCredentials(downloaded);
  const csv = value => value.split(',').map(id => id.trim()).filter(Boolean);
  const workflow = createCloudWorkflow(read(canonicalPath), {
    telegramCredential, apiCredential, actorCredential,
    pharmacistIds: csv(values['pharmacist-ids']), queryIds: csv(values['query-ids']),
    backendUrl: values['backend-url'],
  });
  writeFileSync(output, JSON.stringify(workflow, null, 2) + '\n', { flag: 'wx' });
  if (workflow.meta.unconfiguredActorCredential) console.log('actor-assertion-credential-unconfigured');
  console.log('cloud-seven-node-artifact-written inactive');
  if (workflow.meta.unconfiguredActorCredential !== values['expect-unconfigured-actor']) process.exitCode = 2;
  } catch { console.error('cloud_export_failed'); process.exitCode = 1; }
}
