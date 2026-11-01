// generator.mjs — assembles the importable n8n workflow JSON for Clinova.
// Code-node bodies come from sXX_*.js files verbatim (independently testable).
// Node parameter shapes follow verified n8n sources:
//   telegramTrigger 1.1, telegram 1.2, if 2.2, switch 3, code 2, httpRequest 4.2
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const DIR = '.';
const OUT = 'D:\\Clinova\\n8n\\clinova-workflow.json';
const CERTAIN_FILES = readdirSync(DIR).filter((f) => /^s\d\d_.*\.js$/.test(f)).sort();
const code = {};
for (const f of CERTAIN_FILES) code[f.replace(/\.js$/, '')] = readFileSync(join(DIR, f), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- helpers ---
const nodes = [];
const named = {};
const audit = [];
const id = () => randomUUID();

function N(name, opts) {
  if (named[name]) throw new Error('duplicate node name: ' + name);
  const node = {
    id: id(),
    name,
    type: opts.type,
    typeVersion: opts.tv,
    position: opts.position,
    parameters: opts.parameters || {},
  };
  if (opts.onError) node.onError = 'continueRegularOutput';
  if (opts.retry) { node.retryOnFail = true; node.maxTries = opts.tryCount || 2; node.waitBetweenTries = opts.waitMs || 2000; }
  if (opts.webhookId) node.webhookId = opts.webhookId;
  if (opts.notes) node.notes = opts.notes;
  if (opts.credentials) node.credentials = opts.credentials;
  nodes.push(node);
  named[name] = node;
  return node;
}

const codeNode = (name, pos, snippet, notes, credentials) => {
  if (!code[snippet]) throw new Error('missing snippet: ' + snippet);
  return N(name, {
    type: 'n8n-nodes-base.code', tv: 2, position: pos, credentials,
    parameters: { mode: 'runOnceForAllItems', jsCode: code[snippet] },
    notes: notes || '',
  });
};

const ex = (s) => '={{ ' + s + ' }}';
const CHAT_ID = "$('Decode Incoming Update').first().json.chat_id";
const CBQ_ID = "$('Decode Callback Intent').first().json.callback_query_id";

const opener = (left, right) => ({ id: id(), leftValue: left, rightValue: right ?? '', operator: { type: 'string', operation: 'equals' } });
const boolIf = (left, booleanValue) => ({ id: id(), leftValue: left, rightValue: '', operator: { type: 'boolean', operation: booleanValue ? 'true' : 'false' } });

function If(name, pos, conditions, combinator, notes) {
  return N(name, {
    type: 'n8n-nodes-base.if', tv: 2.2, position: pos, notes,
    parameters: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions,
      combinator: combinator || 'and',
    },
  });
}

function Switch(name, pos, values, notes) {
  return N(name, {
    type: 'n8n-nodes-base.switch', tv: 3, position: pos, notes,
    parameters: {
      mode: 'rules',
      rules: { values: values.map((r) => ({ conditions: r[0], renameOutput: true, outputKey: r[1] })) },
      options: { fallbackOutput: 'extra' },
    },
  });
}

function authHeaders(authNode) {
  return {
    sendHeaders: true,
    headerParameters: {
      parameters: [
        { name: 'Authorization', value: ex(`'Bearer ' + $('${authNode}').first().json.pharmacist_jwt`) },
        { name: 'apikey', value: ex(`$('${authNode}').first().json.supabase_anon_key`) },
      ],
    },
  };
}

function supaHttp(name, pos, { authNode, url, method = 'GET', body, prefer, jsonOut = false, auth = true }, opts = {}) {
  const parameters = { method, url };
  if (auth) {
    const headers = authHeaders(authNode);
    if (prefer) headers.headerParameters.parameters.push({ name: 'Prefer', value: prefer });
    Object.assign(parameters, headers);
  }
  if (body) {
    parameters.sendBody = true;
    parameters.contentType = 'json';
    parameters.specifyBody = 'json';
    parameters.jsonBody = body;
  }
  parameters.options = jsonOut
    ? { response: { response: { responseFormat: 'json' } } }
    : { response: { response: { responseFormat: 'text' } } };
  return N(name, {
    type: 'n8n-nodes-base.httpRequest', tv: 4.2, position: pos,
    parameters,
    onError: true,
    retry: !opts.noRetry, tryCount: 2, waitMs: 1500,
  });
}

function openAiHttp(name, pos, { bodyExpr, timeout }) {
  return N(name, {
    type: 'n8n-nodes-base.httpRequest', tv: 4.2, position: pos,
    credentials: { openAiApi: { id: 'REPLACE_ME_OPENAI_CREDENTIAL', name: 'Clinova OpenAI account (select your credential)' } },
    parameters: {
      method: 'POST',
      url: 'https://api.openai.com/v1/chat/completions',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'openAiApi',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: bodyExpr,
      options: {
        response: { response: { responseFormat: 'json' } },
        timeout,
      },
    },
    onError: true,
    retry: true, tryCount: 2, waitMs: 2500,
  });
}

function sendMsg(name, pos, { textExpr, staticText, parseMode = 'HTML', keyboard, notes }) {
  const additionalFields = { appendAttribution: false };
  if (parseMode) additionalFields.parse_mode = parseMode;
  const parameters = { chatId: ex(CHAT_ID), additionalFields };
  if (keyboard) {
    parameters.replyMarkup = 'inlineKeyboard';
    parameters.inlineKeyboard = keyboard;
  } else {
    parameters.replyMarkup = 'none';
  }
  parameters.text = staticText !== undefined ? staticText : textExpr;
  return N(name, {
    type: 'n8n-nodes-base.telegram', tv: 1.2, position: pos, notes,
    credentials: { telegramApi: { id: 'REPLACE_ME_TELEGRAM_CREDENTIAL', name: 'Clinova Telegram Bot (select your credential)' } },
    parameters,
    onError: true,
  });
}

function answerCb(name, pos, { staticText, textExpr }) {
  return N(name, {
    type: 'n8n-nodes-base.telegram', tv: 1.2, position: pos,
    credentials: { telegramApi: { id: 'REPLACE_ME_TELEGRAM_CREDENTIAL', name: 'Clinova Telegram Bot (select your credential)' } },
    parameters: {
      resource: 'callback',
      operation: 'answerQuery',
      queryId: ex(CBQ_ID),
      text: staticText !== undefined ? staticText : textExpr,
      additionalFields: {},
    },
    onError: true,
  });
}

// ================================================================ entry =====
N('Telegram Trigger', {
  type: 'n8n-nodes-base.telegramTrigger', tv: 1.1, webhookId: 'clinova-telegram-main', position: [-1040, 360],
  credentials: { telegramApi: { id: 'REPLACE_ME_TELEGRAM_CREDENTIAL', name: 'Clinova Telegram Bot (select your credential)' } },
  parameters: { updates: ['message', 'callback_query'], additionalFields: {} },
  notes: 'Receives message + callback_query updates. Uses the Clinova bot token credential; webhook activated with the workflow.',
});
codeNode('Decode Incoming Update', [-820, 360], 's01_route_incoming', 'Deduplicates updates, applies Telegram-ID access control (fail-closed).');
If('Is Callback Query?', [-600, 360], [boolIf(ex("$json.update_kind === 'callback'"), true)]);

// ---- callback branch ----
codeNode('Decode Callback Intent', [-160, 1120], 's03_parse_callback', 'Parses qa/kfa/kfr callback conventions; kfa/kfr are pharmacist-gated.');
Switch('Split Callback Action', [60, 1120], [
  [[opener(ex('$json.action_type'), 'qa_ok')], 'vote_ok'],
  [[opener(ex('$json.action_type'), 'qa_fix')], 'vote_fix'],
  [[opener(ex('$json.action_type'), 'kfa')], 'approve_feedback'],
  [[opener(ex('$json.action_type'), 'kfr')], 'reject_feedback'],
], 'Routes the four callback conventions; unknown/blocked callbacks fall to the extra output.');

// ---- message branch ----
If('Access Denied?', [-380, 200], [boolIf(ex('$json.access_denied === true'), true)]);
codeNode('Build Access Refusal Reply', [-160, 200], 's02_deploy_reply');
sendMsg('Send Access Refusal', [60, 200], { textExpr: ex('$json.reply_html') });
If('Command Detected?', [-380, 360], [boolIf(ex('$json.is_command === true'), true)]);
codeNode('Build Command Reply', [-160, 360], 's04_command_reply');
sendMsg('Send Command Reply', [60, 360], { textExpr: ex('$json.reply_html') });
If('Voice Message?', [-380, 520], [boolIf(ex('$json.has_voice === true'), true)]);
N('Download Voice File', {
  type: 'n8n-nodes-base.telegram', tv: 1.2, position: [-160, 700],
  credentials: { telegramApi: { id: 'REPLACE_ME_TELEGRAM_CREDENTIAL', name: 'Clinova Telegram Bot (select your credential)' } },
  parameters: { resource: 'file', operation: 'get', fileId: ex('$json.voice_file_id'), additionalFields: {} },
  onError: true, retry: true, tryCount: 2,
});
N('Transcribe Voice Audio', {
  type: 'n8n-nodes-base.httpRequest', tv: 4.2, position: [60, 700],
  credentials: { openAiApi: { id: 'REPLACE_ME_OPENAI_CREDENTIAL', name: 'Clinova OpenAI account (select your credential)' } },
  parameters: {
    method: 'POST',
    url: 'https://api.openai.com/v1/audio/transcriptions',
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'openAiApi',
    sendBody: true,
    contentType: 'multipart-form-data',
    bodyParameters: {
      parameters: [
        { parameterType: 'formData', name: 'model', value: ex("$env.CLINOVA_TRANSCRIBE_MODEL || 'whisper-1'") },
        { parameterType: 'formBinaryData', name: 'file', inputDataFieldName: 'data' },
      ],
    },
    options: { response: { response: { responseFormat: 'json' } }, timeout: 90000 },
  },
  onError: true, retry: true, tryCount: 2, waitMs: 2000,
});
If('Voice Transcript Ready?', [280, 700], [boolIf(ex("(typeof $json.text === 'string') && $json.text.length > 0"), true)]);
codeNode('Include Voice Transcript', [500, 620], 's05_build_voice_text');
sendMsg('Send Voice Failure', [500, 780], { staticText: '⚠️ Voice transcription failed for that voice message. Please send your question as text so nothing is misheard.', notes: 'Static failure notice; router never sees empty input.' });

codeNode('Build Router AI Request', [720, 520], 's09_router_request', 'Assembles the strict-schema triage/extraction request.');
openAiHttp('AI Router & Extractor', [940, 520], { bodyExpr: ex('JSON.stringify($json.router_request_body)'), timeout: 60000 });
codeNode('Parse Router Output', [1160, 520], 's10_router_parse');
codeNode('Validate Patient Information', [1380, 520], 's11_validate_patient', 'Verbatim patient validation; missing critical info fail-closes to clarification.');
Switch('Route By Intent', [1600, 520], [
  [
    [opener(ex('$json.intent'), 'clinical_query'), opener(ex("$json.patient_validation.validation_status"), 'parsed')],
    'clinical_query',
  ],
  [[opener(ex('$json.intent'), 'knowledge_update')], 'knowledge_update'],
], 'clinical_query+parsed → Branch A; knowledge_update → Branch B; else clarification.');

codeNode('Build Clarification Reply', [1820, 680], 's37_clarification');
sendMsg('Send Clarification', [2040, 680], { textExpr: ex('$json.reply_html'), notes: 'Shared sender for unsupported intents and curator refusals.' });

// ==================================================== branch A: clinical ====
codeNode('Renal Function Assessment', [1820, 80], 's06_renalc', 'CG + CKD-EPI 2021 port; fail-closed gates; no dose recommendations.');
codeNode('RxNorm Normalizer', [2040, 80], 's07_rxnorm', 'Exact RxNorm first; approximate never auto-selected; built-in retries.');
If('Target Identity Exact?', [2260, 80], [opener(ex('$json.rxnorm.target_status'), 'normalized')]);
codeNode('Identity Notice Builder', [2480, -60], 's38_identity_notice');
sendMsg('Send Identity Notice', [2700, -60], { textExpr: ex('$json.reply_html') });

codeNode('Auth Session (Clinical)', [2480, 80], 's08_auth_session', 'Supabase password-grant session with refresh-token maintenance in static data.');
If('Supabase Session OK? (Clinical)', [2700, 80], [boolIf(ex('$json.auth_failed'), false)]);

supaHttp('Get Stored Drug Record', [2920, 80], {
  authNode: 'Auth Session (Clinical)',
  url: ex("$json.supabase_url + '/rest/v1/clinical_drugs?rxcui=eq.' + $json.rxnorm.target_rxcui + '&select=*&order=version.desc&limit=1'"),
});
codeNode('Extract Stored Drug Draft', [3140, 80], 's16_extract_stored_draft', 'Shared PostgREST-body parser (cache lookup instance).');
If('Database Read Failed?', [3360, 80], [boolIf(ex('$json.db_error_present === true'), true)]);
codeNode('System Error Builder (Flow)', [3580, -60], 's41_system_error');
sendMsg('Send System Error', [3800, -60], { textExpr: ex('$json.reply_html'), notes: 'Generic fail-closed notice; shared sender.' });
If('Stored Draft Available?', [3580, 80], [boolIf(ex('$json.record_found === true'), true)]);

codeNode('Prepare Label Context', [5560, 400], 's12_label_context', 'Unifies OpenFDA/DailyMed provenance and bounded excerpts.');
supaHttp('Query Stored Interactions', [8240, 240], {
  authNode: 'Auth Session (Clinical)',
  url: ex(
    "$('RxNorm Normalizer').first().json.interactions.pair_count > 0"
    + " ? ($('Auth Session (Clinical)').first().json.supabase_url + '/rest/v1/drug_interactions?select='"
    + " + encodeURIComponent('drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name,severity,lexi_grade,mechanism,clinical_management,source,source_reference,verification_status,version')"
    + " + '&or=' + encodeURIComponent($('RxNorm Normalizer').first().json.interactions.or_filter_raw))"
    + " : ($('Auth Session (Clinical)').first().json.supabase_url + '/rest/v1/drug_interactions?select=' + encodeURIComponent('id') + '&limit=1')"
  ),
});
codeNode('Map Interaction Results', [8460, 240], 's18_map_interactions', 'Fail-closed interaction report; grades never self-declared.');

supaHttp('OpenFDA Label Search', [3800, 240], {
  authNode: 'Auth Session (Clinical)',
  url: ex("$('RxNorm Normalizer').first().json.openfda_url_primary"),
  jsonOut: true,
  auth: false,
}, { noRetry: false });
If('FDA Label Found?', [4020, 240], [boolIf(ex('Array.isArray($json.results) && $json.results.length > 0'), true)]);
supaHttp('OpenFDA Generic-Name Fallback', [4240, 400], {
  authNode: 'Auth Session (Clinical)',
  url: ex("$('RxNorm Normalizer').first().json.openfda_url_generic"),
  jsonOut: true,
  auth: false,
});
If('FDA Generic Fallback Found?', [4460, 400], [boolIf(ex('Array.isArray($json.results) && $json.results.length > 0'), true)]);
supaHttp('DailyMed SPL Search', [4680, 560], {
  authNode: 'Auth Session (Clinical)',
  url: ex("$('RxNorm Normalizer').first().json.dailymed_url"),
  jsonOut: true,
  auth: false,
});
If('DailyMed SPL Found?', [4900, 560], [boolIf(ex('Array.isArray($json.data) && $json.data.length > 0'), true)]);
N('Retrieve DailyMed SPL Document', {
  type: 'n8n-nodes-base.httpRequest', tv: 4.2, position: [5120, 560],
  parameters: {
    method: 'GET',
    url: ex(
      "Array.isArray($json.data) && $json.data[0] && $json.data[0].set_id"
      + " ? 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/' + encodeURIComponent($json.data[0].set_id) + '.xml'"
      + " : 'https://dailymed.nlm.nih.gov/dailymed/'"
    ),
    options: { response: { response: { responseFormat: 'text' } }, timeout: 30000 },
  },
  onError: true, retry: true, tryCount: 2,
});
codeNode('DailyMed SPL Text', [5340, 560], 's13_dailymed_text', 'Extracts bounded SPL sections from raw XML.');
codeNode('Label Gap Builder', [5560, 720], 's39_label_gap');
sendMsg('Send Label Gap', [5780, 720], { textExpr: ex('$json.reply_html') });

codeNode('Build Structuring AI Request', [5780, 400], 's14_structuring_request');
openAiHttp('AI Structuring Agent', [6000, 400], { bodyExpr: ex('JSON.stringify($json.structuring_request_body)'), timeout: 120000 });
codeNode('Validate Structured Record', [6220, 400], 's15_validate_structured');
If('Structured Record Valid?', [6440, 400], [boolIf(ex('$json.structured_invalid === false'), true)]);

supaHttp('Store AI Generated Draft', [6660, 400], {
  authNode: 'Auth Session (Clinical)',
  method: 'POST',
  url: ex("$('Auth Session (Clinical)').first().json.supabase_url + '/rest/v1/clinical_drugs'"),
  body: ex('JSON.stringify($json.structured_record)'),
  prefer: 'resolution=ignore-duplicates,return=representation',
}, { noRetry: true });
supaHttp('Retrieve Fresh Record', [6880, 400], {
  authNode: 'Auth Session (Clinical)',
  url: ex("$('Auth Session (Clinical)').first().json.supabase_url + '/rest/v1/clinical_drugs?rxcui=eq.' + $('RxNorm Normalizer').first().json.rxnorm.target_rxcui + '&select=*&order=version.desc&limit=1'"),
});
codeNode('Extract Fresh Stored Draft', [7100, 400], 's16_extract_stored_draft', 'Shared PostgREST-body parser (post-insert fresh read instance).');
If('Fresh Draft Stored?', [7320, 400], [boolIf(ex('$json.record_found === true'), true)]);
If('Snapshot Needed?', [7540, 400], [boolIf(ex('$json.insertion_path === true'), true)]);
supaHttp('Log AI Source Snapshot', [7760, 320], {
  authNode: 'Auth Session (Clinical)',
  method: 'POST',
  url: ex("$('Auth Session (Clinical)').first().json.supabase_url + '/rest/v1/drug_source_records'"),
  body: ex('JSON.stringify({'
    + ' drug_id: $json.record.id,'
    + " source_name: $('Prepare Label Context').first().json.label_source,"
    + " source_identifier: $('Prepare Label Context').first().json.label.source_reference,"
    + " source_version: $('Prepare Label Context').first().json.label.source_version || '',"
    + " source_url: $('Prepare Label Context').first().json.label.source_url,"
    + ' raw_content: { excerpts: $(\'Prepare Label Context\').first().json.label.excerpts, records: $(\'Prepare Label Context\').first().json.label.records },'
    + " retrieved_at: $('Prepare Label Context').first().json.label.fetched_at"
    + ' })'),
}, { noRetry: true });

codeNode('Prepare Clinical Context', [8020, 240], 's17_prepare_context', 'Badge + verbatim dose gate + record snapshot for the decision agent.');
codeNode('Build Decision AI Request', [8680, 240], 's19_decision_request');
openAiHttp('Clinical Decision Agent', [8900, 240], { bodyExpr: ex('JSON.stringify($json.decision_request_body)'), timeout: 120000 });
codeNode('Assemble Final Response', [9120, 240], 's20_assemble_final', 'Self-check enforcement; deterministic fail-closed fallback.');
sendMsg('Send Clinical Response', [9340, 240], { textExpr: ex('$json.reply_html') });

codeNode('Build Clinical Query Log', [9560, 240], 's21_query_log');
codeNode('Auth Session (Logging)', [9780, 240], 's08_auth_session');
If('Supabase Session OK? (Logging)', [10000, 240], [boolIf(ex('$json.auth_failed'), false)]);
supaHttp('Store Clinical Query Log', [10220, 240], {
  authNode: 'Auth Session (Logging)',
  method: 'POST',
  url: ex("$('Auth Session (Logging)').first().json.supabase_url + '/rest/v1/clinical_queries'"),
  body: ex('JSON.stringify($json.query_log_body)'),
  prefer: 'return=representation',
}, { noRetry: true });
codeNode('Extract Logged Query Id', [10440, 240], 's22_extract_query_id');
If('Feedback Buttons Allowed?', [10660, 240], [boolIf(ex('$json.feedback_buttons_allowed === true'), true)]);
sendMsg('Send Feedback Buttons', [10880, 240], {
  textExpr: ex("('Was this response accurate for your case? (query <code>' + $json.logged_query_id + '</code>)')"),
  keyboard: { rows: [{ row: { buttons: [
    { text: '✅ Correct', additionalFields: { callback_data: ex('"qa:" + $json.logged_query_id + ":" + $json.feedback_drug_id + ":ok"') } },
    { text: '✏️ Needs correction', additionalFields: { callback_data: ex('"qa:" + $json.logged_query_id + ":" + $json.feedback_drug_id + ":fix"') } },
  ] } }] },
},);

// =============================================== branch B: knowledge edit ===
If('Curator Authorized?', [1820, 1000], [boolIf(ex('$json.is_pharmacist === true'), true)]);
codeNode('Build Curator Refusal', [2040, 1160], 's42_curator_refusal');
codeNode('Auth Session (Curator)', [2040, 1000], 's08_auth_session');
If('Supabase Session OK? (Curator)', [2260, 1000], [boolIf(ex('$json.auth_failed'), false)]);
codeNode('Identify Correction Drug', [2480, 1000], 's31_correction_identity');
If('Correction Identity Exact?', [2700, 1000], [opener(ex('$json.correction_drug.status'), 'normalized')]);
codeNode('Curator Block Builder', [2920, 1160], 's40_curator_block');
sendMsg('Send Curator Block', [3140, 1160], { textExpr: ex('$json.reply_html') });

supaHttp('Get Current Drug Record', [2920, 1000], {
  authNode: 'Auth Session (Curator)',
  url: ex("$('Auth Session (Curator)').first().json.supabase_url + '/rest/v1/clinical_drugs?rxcui=eq.' + $('Identify Correction Drug').first().json.correction_drug.rxcui + '&select=*&order=version.desc&limit=1'"),
});
codeNode('Extract Curated Draft', [3140, 1000], 's32_curator_draft');
If('Record Exists?', [3360, 1000], [boolIf(ex('$json.record_found === true'), true)]);
If('Record Is Curatable Draft?', [3580, 1000], [boolIf(ex('$json.row_is_draft === true'), true)]);
codeNode('Build Curator AI Request', [3800, 1000], 's33_curator_request');
openAiHttp('AI Knowledge Curator', [4020, 1000], { bodyExpr: ex('JSON.stringify($json.curator_request_body)'), timeout: 120000 });
codeNode('Validate Curator Output', [4240, 1000], 's34_curator_validate', 'Rejects identity/verification mutations; full-object proposals only.');
If('Curation Valid?', [4460, 1000], [boolIf(ex('$json.curation_valid === true'), true)]);
codeNode('Build Feedback Proposal', [4680, 1000], 's35_feedback_proposal');
supaHttp('Store Pharmacist Feedback', [4900, 1000], {
  authNode: 'Auth Session (Curator)',
  method: 'POST',
  url: ex("$('Auth Session (Curator)').first().json.supabase_url + '/rest/v1/pharmacist_feedback'"),
  body: ex('JSON.stringify($json.feedback_body_v2)'),
  prefer: 'return=representation',
}, { noRetry: true });
codeNode('Extract Stored Feedback Id', [5120, 1000], 's36_feedback_extract');
sendMsg('Telegram Knowledge Update Confirmation', [5340, 1000], {
  textExpr: ex('$json.ack_html'),
  keyboard: { rows: [{ row: { buttons: [
    { text: '✅ Approve & publish', additionalFields: { callback_data: ex('"kfa:" + $json.stored_feedback_id') } },
    { text: '🚫 Reject / clarify', additionalFields: { callback_data: ex('"kfr:" + $json.stored_feedback_id') } },
  ] } }] },
},);

// ==================================================== vote callback (qa) ====
codeNode('Build Feedback Vote', [-380, 1400], 's23_feedback_vote');
codeNode('Auth Session (Feedback)', [-160, 1400], 's08_auth_session');
If('Supabase Session OK? (Vote)', [60, 1400], [boolIf(ex('$json.auth_failed'), false)]);
supaHttp('Store Pharmacist Vote', [280, 1400], {
  authNode: 'Auth Session (Feedback)',
  method: 'POST',
  url: ex("$('Auth Session (Feedback)').first().json.supabase_url + '/rest/v1/pharmacist_feedback'"),
  body: ex('JSON.stringify($json.feedback_vote_body)'),
  prefer: 'return=representation',
}, { noRetry: true });
codeNode('Build Feedback Report', [500, 1400], 's24_feedback_report');
answerCb('Answer Vote Callback', [720, 1400], { textExpr: ex('$json.answer_text') });
answerCb('Answer Correction Nudge', [-380, 1560], { staticText: 'Got it — the response was flagged.' });
sendMsg('Send Correction Guidance', [-160, 1560], { staticText: '✏️ Reply to the bot message you want to correct and write the exact corrected content (values verbatim from Lexicomp / Trissel\'s / your hospital protocol work best). A pharmacist must approve it before publication.', notes: 'Guidance shown after the correction nudge is answered.' });
answerCb('Answer Refused Callback', [-380, 1720], { staticText: '⛔ Action not available for your account.' });
answerCb('Answer Vote Callback (Error)', [280, 1560], { staticText: '⚠️ Could not store feedback: the authenticated database session was unavailable. Nothing was changed.' });

// ================================================= review callbacks (kf) ====
codeNode('Auth Session (Review)', [-380, 1880], 's08_auth_session');
If('Supabase Session OK? (Review)', [-160, 1880], [boolIf(ex('$json.auth_failed'), false)]);
codeNode('System Error Builder (Review)', [60, 1880], 's41_system_error');
sendMsg('Send System Error (Review)', [280, 1880], { textExpr: ex('$json.reply_html') });
answerCb('Answer Review Callback (Error)', [500, 1880], { staticText: '⚠️ Review failed: the authenticated database session was unavailable. Nothing was changed.' });

supaHttp('Get Feedback Record', [60, 2040], {
  authNode: 'Auth Session (Review)',
  url: ex("$json.supabase_url + '/rest/v1/pharmacist_feedback?id=eq.' + $('Decode Callback Intent').first().json.feedback_id + '&select=*'"),
});
codeNode('Extract Feedback Record', [280, 2040], 's25_extract_feedback_record');
If('Feedback Processable?', [500, 2040], [opener(ex('$json.review_state'), 'proceed')]);
If('Is Approve Action?', [720, 2040], [boolIf(ex('$json.wants_approve === true'), true)]);

supaHttp('Get Drug Draft For Review', [940, 2040], {
  authNode: 'Auth Session (Review)',
  url: ex("$json.supabase_url + '/rest/v1/clinical_drugs?id=eq.' + $('Extract Feedback Record').first().json.feedback_record.drug_id + '&select=*'"),
});
codeNode('Extract Approval Draft', [1160, 2040], 's27_extract_approval_draft');
If('Draft Applicable?', [1380, 2040], [boolIf(ex('$json.draft_ok === true'), true)]);
codeNode('Merge Curation Into Draft', [1600, 2040], 's26_merge_curation', 'Whitelist-only merge; keeps updated_at verbatim for the conflict-checked RPC.');
If('Patch Ready?', [1820, 2040], [boolIf(ex('$json.patch_applicable === true'), true)]);
supaHttp('Apply Approved Curated Changes', [2040, 2040], {
  authNode: 'Auth Session (Review)',
  method: 'PATCH',
  url: ex('$json.patch_href'),
  body: ex('JSON.stringify($json.patch_body)'),
  prefer: 'return=representation',
}, { noRetry: true });
supaHttp('Get Fresh Draft', [2260, 2040], {
  authNode: 'Auth Session (Review)',
  url: ex("$('Auth Session (Review)').first().json.supabase_url + '/rest/v1/clinical_drugs?id=eq.' + $('Extract Approval Draft').first().json.drug_draft.id + '&select=*'"),
});
codeNode('Extract Patched And Fresh Draft', [2480, 2040], 's28_extract_patched_draft');
If('Patch Applied?', [2700, 2040], [boolIf(ex('$json.patch_round_trip_ok === true'), true)]);

supaHttp('Confirm Draft Verification', [2920, 2040], {
  authNode: 'Auth Session (Review)',
  method: 'POST',
  url: ex("$('Auth Session (Review)').first().json.supabase_url + '/rest/v1/rpc/confirm_clinical_record'"),
  body: ex('JSON.stringify({'
    + " p_entity_type: 'clinical_drugs',"
    + " p_id: $('Extract Approval Draft').first().json.drug_draft.id,"
    + ' p_expected_updated_at: $json.fresh_updated_at,'
    + ' p_confirm: true,'
    + " p_review_note: String($('Extract Feedback Record').first().json.feedback_record.pharmacist_comment || '').slice(0, 500)"
    + ' })'),
}, { noRetry: true });
supaHttp('Mark Feedback Accepted', [3140, 2040], {
  authNode: 'Auth Session (Review)',
  method: 'POST',
  url: ex("$('Auth Session (Review)').first().json.supabase_url + '/rest/v1/rpc/review_pharmacist_feedback'"),
  body: ex('JSON.stringify({ p_id: $(\'Decode Callback Intent\').first().json.feedback_id, p_decision: \'accepted\', p_confirm: true })'),
}, { noRetry: true });
supaHttp('Mark Feedback Rejected', [940, 2200], {
  authNode: 'Auth Session (Review)',
  method: 'POST',
  url: ex("$('Auth Session (Review)').first().json.supabase_url + '/rest/v1/rpc/review_pharmacist_feedback'"),
  body: ex('JSON.stringify({ p_id: $(\'Decode Callback Intent\').first().json.feedback_id, p_decision: \'rejected\', p_confirm: true })'),
}, { noRetry: true });
codeNode('Build Review Outcome Reply', [3360, 2040], 's29_review_outcome');
answerCb('Answer Review Callback', [3580, 1960], { textExpr: ex('$json.answer_text') });
sendMsg('Notify Pharmacist Review', [3580, 2120], { textExpr: ex('$json.notify_html') });
codeNode('Review Blocked Builder', [1600, 2200], 's30_review_blocked');
sendMsg('Notify Pharmacist Review Blocked', [1820, 2360], { textExpr: ex('$json.notify_html') });
answerCb('Send Review Blocked Answer', [1820, 2200], { textExpr: ex('$json.answer_text') });

// ============================================================= wiring =======
const W = {
  'Telegram Trigger': [['Decode Incoming Update']],
  'Decode Incoming Update': [['Is Callback Query?']],
  'Is Callback Query?': [['Decode Callback Intent'], ['Access Denied?']],
  'Access Denied?': [['Build Access Refusal Reply'], ['Command Detected?']],
  'Command Detected?': [['Build Command Reply'], ['Voice Message?']],
  'Build Command Reply': [['Send Command Reply']],
  'Voice Message?': [['Download Voice File'], ['Build Router AI Request']],
  'Download Voice File': [['Transcribe Voice Audio']],
  'Transcribe Voice Audio': [['Voice Transcript Ready?']],
  'Voice Transcript Ready?': [['Include Voice Transcript'], ['Send Voice Failure']],
  'Include Voice Transcript': [['Build Router AI Request']],
  'Build Router AI Request': [['AI Router & Extractor']],
  'AI Router & Extractor': [['Parse Router Output']],
  'Parse Router Output': [['Validate Patient Information']],
  'Validate Patient Information': [['Route By Intent']],
  'Route By Intent': [['Renal Function Assessment'], ['Curator Authorized?'], ['Build Clarification Reply']],
  'Build Clarification Reply': [['Send Clarification']],
  'Build Curator Refusal': [['Send Clarification']],
  'Build Access Refusal Reply': [['Send Access Refusal']],
  'Send Access Refusal': [],
  'Send Command Reply': [],
  'Send Voice Failure': [],
  'Send Clarification': [],

  'Decode Callback Intent': [['Split Callback Action']],
  'Split Callback Action': [
    ['Build Feedback Vote'],
    ['Answer Correction Nudge'],
    ['Auth Session (Review)'],
    ['Auth Session (Review)'],
    ['Answer Refused Callback'],
  ],
  'Answer Correction Nudge': [['Send Correction Guidance']],
  'Send Correction Guidance': [],
  'Answer Refused Callback': [],

  'Build Feedback Vote': [['Auth Session (Feedback)']],
  'Auth Session (Feedback)': [['Supabase Session OK? (Vote)']],
  'Supabase Session OK? (Vote)': [['Store Pharmacist Vote'], ['Answer Vote Callback (Error)']],
  'Store Pharmacist Vote': [['Build Feedback Report']],
  'Build Feedback Report': [['Answer Vote Callback']],
  'Answer Vote Callback': [],
  'Answer Vote Callback (Error)': [],

  'Auth Session (Review)': [['Supabase Session OK? (Review)']],
  'Supabase Session OK? (Review)': [['Get Feedback Record'], ['System Error Builder (Review)']],
  'System Error Builder (Review)': [['Send System Error (Review)']],
  'Send System Error (Review)': [['Answer Review Callback (Error)']],
  'Answer Review Callback (Error)': [],
  'Get Feedback Record': [['Extract Feedback Record']],
  'Extract Feedback Record': [['Feedback Processable?']],
  'Feedback Processable?': [['Is Approve Action?'], ['Review Blocked Builder']],
  'Is Approve Action?': [['Get Drug Draft For Review'], ['Mark Feedback Rejected']],
  'Get Drug Draft For Review': [['Extract Approval Draft']],
  'Extract Approval Draft': [['Draft Applicable?']],
  'Draft Applicable?': [['Merge Curation Into Draft'], ['Review Blocked Builder']],
  'Merge Curation Into Draft': [['Patch Ready?']],
  'Patch Ready?': [['Apply Approved Curated Changes'], ['Review Blocked Builder']],
  'Apply Approved Curated Changes': [['Get Fresh Draft']],
  'Get Fresh Draft': [['Extract Patched And Fresh Draft']],
  'Extract Patched And Fresh Draft': [['Patch Applied?']],
  'Patch Applied?': [['Confirm Draft Verification'], ['Review Blocked Builder']],
  'Confirm Draft Verification': [['Mark Feedback Accepted']],
  'Mark Feedback Accepted': [['Build Review Outcome Reply']],
  'Mark Feedback Rejected': [['Build Review Outcome Reply']],
  'Build Review Outcome Reply': [['Answer Review Callback'], ['Notify Pharmacist Review']],
  'Answer Review Callback': [],
  'Notify Pharmacist Review': [],
  'Review Blocked Builder': [['Notify Pharmacist Review Blocked'], ['Send Review Blocked Answer']],
  'Notify Pharmacist Review Blocked': [],
  'Send Review Blocked Answer': [],

  'Renal Function Assessment': [['RxNorm Normalizer']],
  'RxNorm Normalizer': [['Target Identity Exact?']],
  'Target Identity Exact?': [['Auth Session (Clinical)'], ['Identity Notice Builder']],
  'Identity Notice Builder': [['Send Identity Notice']],
  'Send Identity Notice': [],
  'Auth Session (Clinical)': [['Supabase Session OK? (Clinical)']],
  'Supabase Session OK? (Clinical)': [['Get Stored Drug Record'], ['System Error Builder (Flow)']],
  'Get Stored Drug Record': [['Extract Stored Drug Draft']],
  'Extract Stored Drug Draft': [['Database Read Failed?']],
  'Database Read Failed?': [['System Error Builder (Flow)'], ['Stored Draft Available?']],
  'System Error Builder (Flow)': [['Send System Error']],
  'Send System Error': [],
  'Stored Draft Available?': [['Prepare Clinical Context'], ['OpenFDA Label Search']],
  'OpenFDA Label Search': [['FDA Label Found?']],
  'FDA Label Found?': [['Prepare Label Context'], ['OpenFDA Generic-Name Fallback']],
  'OpenFDA Generic-Name Fallback': [['FDA Generic Fallback Found?']],
  'FDA Generic Fallback Found?': [['Prepare Label Context'], ['DailyMed SPL Search']],
  'DailyMed SPL Search': [['DailyMed SPL Found?']],
  'DailyMed SPL Found?': [['Retrieve DailyMed SPL Document'], ['Label Gap Builder']],
  'Retrieve DailyMed SPL Document': [['DailyMed SPL Text']],
  'DailyMed SPL Text': [['Prepare Label Context']],
  'Prepare Label Context': [['Build Structuring AI Request']],
  'Build Structuring AI Request': [['AI Structuring Agent']],
  'AI Structuring Agent': [['Validate Structured Record']],
  'Validate Structured Record': [['Structured Record Valid?']],
  'Structured Record Valid?': [['Store AI Generated Draft'], ['Label Gap Builder']],
  'Label Gap Builder': [['Send Label Gap']],
  'Send Label Gap': [],
  'Store AI Generated Draft': [['Retrieve Fresh Record']],
  'Retrieve Fresh Record': [['Extract Fresh Stored Draft']],
  'Extract Fresh Stored Draft': [['Fresh Draft Stored?']],
  'Fresh Draft Stored?': [['Snapshot Needed?'], ['System Error Builder (Flow)']],
  'Snapshot Needed?': [['Log AI Source Snapshot'], ['Prepare Clinical Context']],
  'Log AI Source Snapshot': [['Prepare Clinical Context']],
  'Prepare Clinical Context': [['Query Stored Interactions']],
  'Query Stored Interactions': [['Map Interaction Results']],
  'Map Interaction Results': [['Build Decision AI Request']],
  'Build Decision AI Request': [['Clinical Decision Agent']],
  'Clinical Decision Agent': [['Assemble Final Response']],
  'Assemble Final Response': [['Send Clinical Response']],
  'Send Clinical Response': [['Build Clinical Query Log']],
  'Build Clinical Query Log': [['Auth Session (Logging)']],
  'Auth Session (Logging)': [['Supabase Session OK? (Logging)']],
  'Supabase Session OK? (Logging)': [['Store Clinical Query Log'], []],
  'Store Clinical Query Log': [['Extract Logged Query Id']],
  'Extract Logged Query Id': [['Feedback Buttons Allowed?']],
  'Feedback Buttons Allowed?': [['Send Feedback Buttons'], []],
  'Send Feedback Buttons': [],

  'Curator Authorized?': [['Auth Session (Curator)'], ['Build Curator Refusal']],
  'Auth Session (Curator)': [['Supabase Session OK? (Curator)']],
  'Supabase Session OK? (Curator)': [['Identify Correction Drug'], ['System Error Builder (Flow)']],
  'Identify Correction Drug': [['Correction Identity Exact?']],
  'Correction Identity Exact?': [['Get Current Drug Record'], ['Curator Block Builder']],
  'Get Current Drug Record': [['Extract Curated Draft']],
  'Extract Curated Draft': [['Record Exists?']],
  'Record Exists?': [['Record Is Curatable Draft?'], ['Curator Block Builder']],
  'Record Is Curatable Draft?': [['Build Curator AI Request'], ['Curator Block Builder']],
  'Build Curator AI Request': [['AI Knowledge Curator']],
  'AI Knowledge Curator': [['Validate Curator Output']],
  'Validate Curator Output': [['Curation Valid?']],
  'Curation Valid?': [['Build Feedback Proposal'], ['Curator Block Builder']],
  'Build Feedback Proposal': [['Store Pharmacist Feedback']],
  'Store Pharmacist Feedback': [['Extract Stored Feedback Id']],
  'Extract Stored Feedback Id': [['Telegram Knowledge Update Confirmation']],
  'Telegram Knowledge Update Confirmation': [],
  'Curator Block Builder': [['Send Curator Block']],
  'Send Curator Block': [],
};

// ---------------------------------------------------------------- audit -----
const connections = {};
for (const [from, branches, ] of Object.entries(W)) {
  if (!named[from]) audit.push('wire-from-missing: ' + from);
  connections[from] = { main: branches.map((b) => (b || []).map((n) => ({ node: n, type: 'main', index: 0 }))) };
  for (const b of branches) for (const n of b || []) if (!named[n]) audit.push('wire-to-missing: ' + from + ' -> ' + n);
}

// dangling node check (no inbound, no outbound, not trigger) — critical
const inbound = new Set();
for (const { main } of Object.values(connections)) for (const b of main) for (const c of b || []) inbound.add(c.node);
for (const node of nodes) {
  if (node.type === 'n8n-nodes-base.telegramTrigger') continue;
  if (!inbound.has(node.name) && !node.__skipInboundCheck) {
    audit.push('no-inbound: ' + node.name);
  }
}

// cross-reference scan: every $('X') in every jsCode must exist as a node name
const refsWanted = new Map();
for (const node of nodes) {
  const js = node.parameters && node.parameters.jsCode;
  if (!js) continue;
  for (const m of js.matchAll(/\$\('([^']+)'\)/g)) {
    refsWanted.set(m[1], node.name);
  }
}
for (const [ref, usedBy] of refsWanted) {
  if (!named[ref]) audit.push('dangling-$(' + ref + ') in ' + usedBy);
}

// output axis check: switch outputs used == rules + extra
for (const [from, branches] of Object.entries(W)) {
  const node = named[from];
  if (node && (node.type === 'n8n-nodes-base.switch' || node.type === 'n8n-nodes-base.if')) {
    const rulesCount = node.type === 'n8n-nodes-base.switch' ? node.parameters.rules.values.length + 1 : 2;
    if (branches.length > rulesCount) audit.push('too-many-outputs wired: ' + from);
  }
}

if (audit.length) {
  console.log('AUDIT FAILURES:');
  for (const a of audit) console.log('  - ' + a);
  process.exit(1);
}

// placeholder credential audit
const placeholders = nodes.filter((n) => n.credentials && Object.values(n.credentials).some((c) => String(c.id || '').startsWith('REPLACE_ME'))).length;

const workflow = {
  name: 'Clinova Clinical Pharmacy Assistant',
  nodes,
  connections,
  settings: { executionOrder: 'v1' },
  pinData: {},
  meta: {
    description: 'Invite-only Telegram bot for clinical pharmacists: strict identity, fail-closed renal dosing gates, RxNorm/OpenFDA/DailyMed sources, Supabase hand-verified knowledge base, pharmacist review loop.',
  },
  active: false,
  tags: [{ name: 'clinova' }],
};

if (!existsSync('D:\\Clinova\\n8n')) mkdirSync('D:\\Clinova\\n8n', { recursive: true });
writeFileSync(OUT, JSON.stringify(workflow, null, 2), 'utf8');
writeFileSync(join(DIR, 'workflow-snapshot.json'), JSON.stringify(workflow, null, 2), 'utf8');

console.log('NODES: ' + nodes.length);
console.log('CONNECTIONS: ' + Object.keys(connections).length);
console.log('PLACEHOLDER CREDENTIAL NODES: ' + placeholders);
console.log('WROTE: ' + OUT);

