// harness.mjs — executes sXX snippets the way the n8n Code node would:
// body wrapped in an async function with $input/$env/$getWorkflowStaticData/$
// injected, `this.helpers.httpRequest` mocked, node-ref registry simulated.
import fs from 'node:fs';
import { join } from 'node:path';

const DIR = '.';
const SNIPPETS = {};
for (const f of fs.readdirSync(DIR).filter((f) => /^s\d\d_.*\.js$/.test(f)).sort()) {
  SNIPPETS[f.replace(/\.js$/, '')] = fs.readFileSync(join(DIR, f), 'utf8').replace(/\r\n/g, '\n');
}

class Sim {
  constructor(env = {}, httpHandler = null) {
    this.env = env;
    this.httpHandler = httpHandler;
    this.staticData = {};
    this.rows = new Map();
    this.httpCalls = [];
  }
  mockHttp(handler) { this.httpHandler = handler; return this; }
  async run(nodeKey, inputItems, boundName) {
    const nodeDisplayName = boundName || nodeKey;
    const body = SNIPPETS[nodeKey];
    if (!body) throw new Error('unknown snippet key: ' + nodeKey);
    const sim = this;
    const $ = (refName) => {
      if (!sim.rows.has(refName)) throw new Error('Referenced node is unexecuted: ' + refName);
      const items = sim.rows.get(refName);
      return {
        first: () => { if (!items.length) throw new Error('no data'); return items[0]; },
        all: () => items,
        item: items[0],
      };
    };
    const envProxy = new Proxy(sim.env, { get: (t, k) => t[String(k)] });
    const staticData = sim.staticData;
    const $input = {
      first: () => { if (!inputItems.length) throw new Error('no items'); return inputItems[0]; },
      all: () => inputItems,
      item: inputItems[0],
    };
    const helpers = {
      httpRequest: async (opts) => {
        sim.httpCalls.push(opts);
        if (!sim.httpHandler) throw new Error('unexpected HTTP request: ' + (opts && opts.url));
        return sim.httpHandler(opts);
      },
    };
    const wrappedFactory = new Function('$input', '$env', '$getWorkflowStaticData', '$', 'process',
      'return async function nodeWrapped() {\n' + body + '\n}');
    const nodeFn = wrappedFactory($input, envProxy, () => staticData, $, { env: sim.env });
    const out = await nodeFn.call({ helpers });
    sim.rows.set(nodeDisplayName, out);
    return out;
  }
}

const T = { name: '', failures: [] };
const ok = (cond, msg) => { if (!cond) T.failures.push(msg); };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), (msg || 'value') + ': got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b));

async function t2(name, fn) {
  T.name = name; T.failures = [];
  try { await fn(); } catch (err) { T.failures.push('threw: ' + err.message + (err.stack ? ' | ' + String(err.stack).split('\n')[1] : '')); }
  console.log((T.failures.length ? 'FAIL ' + name : 'ok   ' + name) + (T.failures.length ? '\n  - ' + T.failures.join('\n  - ') : ''));
  results.push({ name, failures: T.failures });
}
const results = [];

const ENV = { PHARMACIST_TELEGRAM_IDS: '111', CLINOVA_QUERY_TELEGRAM_IDS: '222' };
const envOf = (extra) => Object.assign({}, ENV, extra || {});

const tgBase = (over) => Object.assign({
  chat_id: '777', message_id: '42', telegram_user_id: '111', telegram_username: 'pharm',
  is_pharmacist: true, access_denied: false, access_level: 'pharmacist',
}, over || {});

const validatedPatientFull = {
  age_years: 50, sex: 'male', weight_kg: 70, height_cm: 175,
  scr: { value: 1.0, unit: 'mg/dL' }, scr_converted_mg_dl: null,
  clinical_condition: [], hepatic_status: 'normal', dialysis_status: 'none',
  pregnancy_status: 'not_pregnant', renal_function_stability: 'stable',
  allergy_status: 'none_reported', allergies: [],
};

// =========================================================================
// s01 decode + dedupe + access
await t2('s01 dedupe/access/commands/voice/callback', async () => {
  const sim = new Sim(envOf());
  const upd = { update_id: 10, message: { chat: { id: 111, type: 'private' }, message_id: 5, from: { id: 111, username: 'pharm' }, text: '  /start hi\r\n🧪' } };
  await sim.run('s01_route_incoming', [{ json: upd }], 'Decode');
  const out = sim.rows.get('Decode');
  eq(out.length, 1, 'single update');
  eq(out[0].json.text, upd.message.text, 'exact text preserved');
  eq(out[0].json.actor_assertion_ready, true, 'private original text signable');
  ok(/^[1-9][0-9]{0,11}$/.test(out[0].json.assertion_timestamp), 'signing clock');
  eq(out[0].json.actor_canonical, ['clinova-actor-v1','111','111','5',out[0].json.assertion_timestamp,upd.message.text].join('\n'), 'canonical fields');
  eq(out[0].json.actor_signature, undefined, 'decoder does not sign');

  await sim.run('s01_route_incoming', [{ json: upd }], 'Decode2');
  eq(sim.rows.get('Decode2').length, 0, 'duplicate suppressed');

  const upd2 = { update_id: 11, message: { chat: { id: 222, type: 'private' }, message_id: 6, from: { id: 222 }, text: '/start hi' } };
  await sim.run('s01_route_incoming', [{ json: upd2 }], 'Decode3');
  const o2 = sim.rows.get('Decode3')[0].json;
  eq(o2.access_denied, false, 'query user allowed messaging');
  eq(o2.is_pharmacist, false, 'query user not pharmacist');
  eq(o2.command, '/start', 'command extracted');
  eq(o2.is_command, true, 'is_command true');
  eq(o2.actor_assertion_ready, true, 'query user private text signable');

  const upd3 = { update_id: 12, message: { chat: { id: 999 }, message_id: 7, from: { id: 333 }, text: 'hi' } };
  await sim.run('s01_route_incoming', [{ json: upd3 }], 'Decode4');
  eq(sim.rows.get('Decode4')[0].json.access_denied, true, 'unknown user denied');

  const sim2 = new Sim({ PHARMACIST_TELEGRAM_IDS: '', CLINOVA_QUERY_TELEGRAM_IDS: '' });
  await sim2.run('s01_route_incoming', [{ json: upd3 }], 'D');
  eq(sim2.rows.get('D')[0].json.access_denied, true, 'unset env denies everyone');

  const upd4 = { update_id: 13, message: { chat: { id: 777 }, message_id: 8, from: { id: 111 }, voice: { file_id: 'V1' } } };
  await sim.run('s01_route_incoming', [{ json: upd4 }], 'Decode5');
  const o4 = sim.rows.get('Decode5')[0].json;
  eq(o4.has_voice, true, 'voice detected');
  eq(o4.voice_file_id, 'V1', 'voice file id');
  eq(o4.actor_assertion_ready, false, 'legacy voice metadata is not signing permission');

  const cb = { update_id: 14, callback_query: { id: 'CB1', data: 'qa:Q1:D1:ok', from: { id: 111 }, message: { message_id: 9, chat: { id: 777 } } } };
  await sim.run('s01_route_incoming', [{ json: cb }], 'Decode6');
  const o5 = sim.rows.get('Decode6')[0].json;
  eq(o5.update_kind, 'callback', 'callback kind');
  eq(o5.callback_query_id, 'CB1', 'cb id');
  eq(o5.chat_id, '777', 'cb chat id');
  eq(o5.is_pharmacist, true, 'cb pharmacist flag');
  eq(o5.actor_assertion_ready, false, 'callback classification is not signing permission');
});

// s03 callback intents
await t2('s03 callback qa/kfa/kfr + gating', async () => {
  const sim = new Sim(envOf());
  const mk = (data, user) => ({ json: { update_kind: 'callback', callback_data: data, telegram_user_id: String(user), chat_id: '777', callback_query_id: 'CBX', is_pharmacist: String(user) === '111' } });
  await sim.run('s03_parse_callback', [mk('qa:Q1:D1:ok', 111)], 'cb1');
  eq(sim.rows.get('cb1')[0].json.action_type, 'qa_ok', 'qa_ok');
  await sim.run('s03_parse_callback', [mk('qa:Q1:D1:fix', 222)], 'cb2');
  eq(sim.rows.get('cb2')[0].json.action_type, 'qa_fix', 'qa_fix by query user');
  await sim.run('s03_parse_callback', [mk('kfa:F1', 111)], 'cb3');
  eq(sim.rows.get('cb3')[0].json.action_type, 'kfa', 'kfa pharmacist');
  eq(sim.rows.get('cb3')[0].json.feedback_id, 'F1', 'feedback id parsed');
  await sim.run('s03_parse_callback', [mk('kfr:F1', 222)], 'cb4');
  eq(sim.rows.get('cb4')[0].json.action_type, 'blocked', 'kfr by non-pharmacist blocked');
  await sim.run('s03_parse_callback', [mk('garbage', 111)], 'cb5');
  eq(sim.rows.get('cb5')[0].json.action_type, 'unknown', 'unknown to refused');
});

// s08 supabase session
await t2('s08 auth: password grant / refresh / fail-closed', async () => {
  const s1 = new Sim({ SUPABASE_URL: 'https://xyz.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'anonkey', SUPABASE_PHARMACIST_EMAIL: 'bot@x.com', SUPABASE_PHARMACIST_PASSWORD: 'pw' });
  s1.mockHttp((opts) => {
    if (String(opts.url).includes('grant_type=password')) return { access_token: 'AT1', refresh_token: 'RT1', expires_in: 3600, user: { id: 'u1' } };
    throw new Error('unexpected ' + opts.url);
  });
  await s1.run('s08_auth_session', [{ json: { a: 1 } }], 'Auth1');
  const o1 = s1.rows.get('Auth1')[0].json;
  eq(o1.auth_failed, false, 'success');
  eq(o1.pharmacist_jwt, 'AT1', 'jwt set');
  eq(o1.supabase_url, 'https://xyz.supabase.co', 'url');
  eq(o1.supabase_anon_key, 'anonkey', 'anon key carried for headers');
  eq(s1.staticData.clinovaSessions['https://xyz.supabase.co'].refresh_token, 'RT1', 'refresh stored');

  const before = s1.httpCalls.length;
  await s1.run('s08_auth_session', [{ json: { b: 2 } }], 'Auth2');
  eq(s1.httpCalls.length, before, 'cached token reused without http');
  eq(s1.rows.get('Auth2')[0].json.pharmacist_jwt, 'AT1', 'token reused');

  s1.staticData.clinovaSessions = { 'https://xyz.supabase.co': { access_token: '', refresh_token: 'RT1', expires_at: 0 } };
  const httpUrls = [];
  s1.mockHttp((opts) => { httpUrls.push(String(opts.url)); return { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600, user: { id: 'u1' } }; });
  await s1.run('s08_auth_session', [{ json: {} }], 'Auth3');
  eq(s1.rows.get('Auth3')[0].json.pharmacist_jwt, 'AT2', 'refresh grant used');
  ok(httpUrls[0].includes('grant_type=refresh_token'), 'refresh attempted first');

  const s2 = new Sim({ SUPABASE_URL: 'https://xyz.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'anonkey' });
  await s2.run('s08_auth_session', [{ json: {} }], 'AuthFail');
  const of1 = s2.rows.get('AuthFail')[0].json;
  eq(of1.auth_failed, true, 'fail closed on missing env');
  ok(String(of1.auth_error).toLowerCase().includes('password'), 'error mentions credentials');

  const s3 = new Sim({ SUPABASE_URL: 'https://xyz.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'anonkey', SUPABASE_PHARMACIST_EMAIL: 'e', SUPABASE_PHARMACIST_PASSWORD: 'w' });
  s3.mockHttp(() => { const e = new Error('HTTP 400'); e.status = 400; throw e; });
  await s3.run('s08_auth_session', [{ json: {} }], 'AuthBad');
  eq(s3.rows.get('AuthBad')[0].json.auth_failed, true, 'bad creds fail closed');
});

// s06 renal fixtures
await t2('s06 renal fixtures + fail-closed gates', async () => {
  const sim = new Sim();
  await sim.run('s06_renalc', [{ json: { patient: JSON.parse(JSON.stringify(validatedPatientFull)) } }], 'RenalM');
  const m = sim.rows.get('RenalM')[0].json.renal_assessment;
  eq(m.cockcroft_gault_crcl_ml_min, 87.5, 'CG male fixture');
  eq(m.ckd_epi_2021_egfr_ml_min_1_73m2, 91.7, 'CKD-EPI male fixture');
  eq(m.calculation_status, 'calculated', 'status calculated');

  const simF = new Sim();
  await simF.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { sex: 'female' }) } }], 'RenalF');
  const mf = simF.rows.get('RenalF')[0].json.renal_assessment;
  eq(mf.cockcroft_gault_crcl_ml_min, 74.4, 'CG female fixture');
  eq(mf.ckd_epi_2021_egfr_ml_min_1_73m2, 68.6, 'CKD-EPI female fixture');

  const simU = new Sim();
  await simU.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { scr: { value: 88.4, unit: 'umol/L' } }) } }], 'RenalU');
  const ru = simU.rows.get('RenalU')[0].json.renal_assessment;
  eq(ru.inputs.serum_creatinine_mg_dl, 1, '88.4 umol/L -> 1 mg/dL');
  eq(ru.inputs.serum_creatinine_converted_from_umol_l, true, 'conversion flag');

  const simN = new Sim();
  await simN.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { scr: { value: 1, unit: null } }) } }], 'RenalN');
  const rn = simN.rows.get('RenalN')[0].json.renal_assessment;
  eq(rn.cockcroft_gault_crcl_ml_min, null, 'no equations without explicit unit');
  ok(rn.calculation_status !== 'calculated', 'incomplete without unit');

  const simK = new Sim();
  await simK.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { age_years: 8 }) } }], 'RenalK');
  eq(simK.rows.get('RenalK')[0].json.renal_assessment.calculation_status, 'special_population_no_adult_estimates', 'paediatric blocked');

  const simP = new Sim();
  await simP.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { sex: 'female', pregnancy_status: 'pregnant' }) } }], 'RenalP');
  eq(simP.rows.get('RenalP')[0].json.renal_assessment.calculation_status, 'special_population_no_adult_estimates', 'pregnant blocked');

  const simD = new Sim();
  await simD.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { dialysis_status: 'HD' }) } }], 'RenalD');
  eq(simD.rows.get('RenalD')[0].json.renal_assessment.calculation_status, 'special_population_no_adult_estimates', 'dialysis blocked');

  const simS = new Sim();
  await simS.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { renal_function_stability: 'unknown' }) } }], 'RenalS');
  eq(simS.rows.get('RenalS')[0].json.renal_assessment.calculation_status, 'incomplete_missing_parameters', 'unknown stability blocked');

  const simFP = new Sim();
  await simFP.run('s06_renalc', [{ json: { patient: Object.assign({}, validatedPatientFull, { sex: 'female', pregnancy_status: 'unknown' }) } }], 'RenalFP');
  eq(simFP.rows.get('RenalFP')[0].json.renal_assessment.calculation_status, 'incomplete_missing_parameters', 'female pregnancy-unknown blocked');
});

// s11 validation
await t2('s11 validation + µmol conversion + router self-convert ignored', async () => {
  const sim = new Sim();
  const pEmpty = Object.assign({}, validatedPatientFull, { age_years: null, weight_kg: null, sex: 'unknown', scr: { value: null, unit: null } });
  await sim.run('s11_validate_patient', [{ json: { intent: 'clinical_query', patient: pEmpty, medications: {} } }], 'Val1');
  const o1 = sim.rows.get('Val1')[0].json;
  eq(o1.patient_validation.validation_status, 'needs_more_info', 'needs more info');
  ok(o1.patient_validation.missing_critical_info.indexOf('target_drug (the drug you are asking about)') >= 0, 'target drug missing');
  ok(o1.patient_validation.missing_critical_info.indexOf('age (years)') >= 0, 'age missing');

  const sim2 = new Sim();
  await sim2.run('s11_validate_patient', [{ json: { intent: 'clinical_query', patient: Object.assign({}, validatedPatientFull, { scr: { value: 88.4, unit: 'umol/L' } }), medications: { target_drug: 'x' } } }], 'Val2');
  const o2 = sim2.rows.get('Val2')[0].json;
  eq(o2.patient.scr_converted_mg_dl, 1, 'umol -> mg/dL conversion');
  eq(o2.patient_validation.validation_status, 'parsed', 'complete info parsed');

  const sim3 = new Sim();
  await sim3.run('s11_validate_patient', [{ json: { intent: 'clinical_query', patient: Object.assign({}, validatedPatientFull, { scr_converted_mg_dl: 9.99 }), medications: { target_drug: 'x' } } }], 'Val3');
  const o3 = sim3.rows.get('Val3')[0].json;
  eq(o3.patient.scr_converted_mg_dl, null, 'router self-convert nulled');
  ok(o3.patient_validation.issues.some((i) => String(i).indexOf('ignored') >= 0), 'issue recorded');
});

// s07 rxnorm
await t2('s07 rxnorm exact + approx + pairs/route', async () => {
  const sim = new Sim(envOf({ OPENFDA_API_KEY: 'FDAKEY' }));
  sim.mockHttp((opts) => {
    const url = String(opts.url);
    if (url.indexOf('rxcui.json?name=') >= 0) {
      if (url.indexOf('ceftriaxone') >= 0) return { idGroup: { rxnormId: ['16421'] } };
      return { idGroup: { rxnormId: [] } };
    }
    if (url.indexOf('/properties.json') >= 0) return { properties: { name: 'Ceftriaxone', tty: 'IN' } };
    if (url.indexOf('/related.json') >= 0) return { relatedGroup: { conceptGroup: [
      { tty: 'IN', conceptProperties: [{ rxcui: '16421', name: 'Ceftriaxone' }] },
      { tty: 'SBD', conceptProperties: [{ rxcui: '9999', name: 'Ceftriaxone brand' }] },
      { tty: 'SCD', conceptProperties: [{ rxcui: '16422', name: 'ceftriaxone injection' }] },
    ] } };
    if (url.indexOf('approximateTerm.json') >= 0) return { approximateGroup: { candidate: [{ rxcui: '555', name: 'something close', score: 10, rank: 1 }] } };
    throw new Error('unexpected http ' + url);
  });
  const baseIn = Object.assign(tgBase(), { patient: JSON.parse(JSON.stringify(validatedPatientFull)) });
  await sim.run('s07_rxnorm', [{ json: Object.assign({}, baseIn, { medications: { target_drug: 'ceftriaxone injection', current_medications: [] } }) }], 'Rx1');
  const o1 = sim.rows.get('Rx1')[0].json;
  eq(o1.rxnorm.target_status, 'normalized', 'exact normalized');
  eq(o1.rxnorm.target_rxcui, '16421', 'rxcui');
  eq(o1.interactions.pair_count, 0, 'no pairs single drug');
  ok(String(o1.openfda_url_primary).indexOf('16421') >= 0, 'primary fda url by rxcui');
  ok(String(o1.openfda_url_primary).indexOf('FDAKEY') >= 0, 'API key appended');
  eq(o1.rxnorm.requested_route, 'unspecified', 'route default');

  await sim.run('s07_rxnorm', [{ json: Object.assign({}, baseIn, { medications: { target_drug: 'unknown drug xyz', current_medications: ['warfarin'] } }) }], 'Rx2');
  const o2 = sim.rows.get('Rx2')[0].json;
  eq(o2.rxnorm.target_status, 'ambiguous', 'approx leaves ambiguous');
  eq(o2.rxnorm.target_candidates.length, 1, 'candidates present');

  const sim2 = new Sim(envOf());
  sim2.mockHttp((opts) => {
    const url = String(opts.url);
    if (url.indexOf('rxcui.json?name=') >= 0) {
      if (url.indexOf('warfarin') >= 0) return { idGroup: { rxnormId: ['102'] } };
      if (url.indexOf('aspirin') >= 0) return { idGroup: { rxnormId: ['10'] } };
      return { idGroup: { rxnormId: ['77'] } };
    }
    if (url.indexOf('/properties.json') >= 0) return { properties: { name: 'd', tty: 'IN' } };
    if (url.indexOf('/related.json') >= 0) return { relatedGroup: { conceptGroup: [{ tty: 'IN', conceptProperties: [{ rxcui: 'X', name: 'y' }] }] } };
    return {};
  });
  await sim2.run('s07_rxnorm', [{ json: Object.assign({}, baseIn, { medications: { target_drug: 'aspirin', current_medications: ['warfarin'] } }) }], 'Rx3');
  const o3 = sim2.rows.get('Rx3')[0].json;
  eq(o3.interactions.pair_count, 1, 'one pair');
  eq(o3.interactions.pairs[0].drug_a_rxcui, '10', 'pair ordered low first');
  eq(o3.interactions.pairs[0].drug_b_rxcui, '102', 'pair ordered');
  ok(String(o3.interactions.or_filter_raw).indexOf('and(drug_a_rxcui.eq.10,drug_b_rxcui.eq.102)') === 0, 'or filter built');
  eq(o3.rxnorm.normalized_current_medications.length, 1, 'current med resolved');
});

// s12 label context
await t2('s12 label context (openfda / dailymed refs)', async () => {
  const sim = new Sim();
  sim.rows.set('RxNorm Normalizer', [{ json: { rxnorm: { target_rxcui: '16421', target_generic_name: 'ceftriaxone', target_status: 'normalized', requested_route: 'IV', target: { original_input: 'cef' }, unresolved_current_medications: [] } } }]);
  const in1 = [{ json: { results: [{
    set_id: 'SET1', version: '2',
    openfda: { spl_set_id: ['SET1'], brand_name: ['Rocephin'], generic_name: ['ceftriaxone'], route: ['INTRAVENOUS'], substance_name: ['CEFTRIAXONE SODIUM'], manufacturer_name: ['Gen'], version: '2' },
    dosage_and_administration: 'Adult dose 1-2 g daily.',
    indications_and_usage: 'Infections.',
  }], meta: { results: { total: 1 } } } }];
  await sim.run('s12_label_context', in1, 'L1');
  const o1 = sim.rows.get('L1')[0].json;
  eq(o1.label_source, 'openfda', 'source detected');
  eq(o1.label.excerpts.dosage_and_administration, 'Adult dose 1-2 g daily.', 'excerpt kept');
  eq(o1.label.source_reference, 'OpenFDA/SPL:SET1', 'provenance');
  ok(o1.label.records[0].brand_names.indexOf('Rocephin') >= 0, 'brand recorded');

  const sim2 = new Sim();
  sim2.rows.set('RxNorm Normalizer', sim.rows.get('RxNorm Normalizer'));
  sim2.rows.set('DailyMed SPL Text', [{ json: { excerpts: { dosage_and_administration: 'DM dose text' }, meta_document_url: 'https://dailymed.nlm.nih.gov/doc' } }]);
  await sim2.run('s12_label_context', [{ json: { data: [{ set_id: 'DM1', title: 'Ceftriaxone for injection', spl_version: '1', published_date: '2020-01-01', source_url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=DM1' }], metadata: { total_elements: 1 } } }], 'L2');
  const o2 = sim2.rows.get('L2')[0].json;
  eq(o2.label_source, 'dailymed', 'source dailymed');
  eq(o2.label.excerpts.dosage_and_administration, 'DM dose text', 'SPL excerpts merged');
  eq(o2.label.source_reference, 'DailyMed/SPL:DM1', 'provenance DM');
});

// s13
await t2('s13 dailymed XML sections + tables', async () => {
  const xml = '<document><body><section><content><section display="DOSAGE AND ADMINISTRATION SECTION"><content><para>Adult dose 1-2 g daily IV.</para><table><tr><td>CrCl 50</td><td>250 mg</td></tr></table></content></section></content></section></body></document>';
  const sim = new Sim();
  await sim.run('s13_dailymed_text', [{ json: { data: xml } }], 'DMT');
  const o = sim.rows.get('DMT')[0].json;
  ok(String(o.excerpts.dosage_and_administration).indexOf('Adult dose 1-2 g daily') >= 0, 'section extracted');
  ok(String(o.excerpts.dosage_and_administration).indexOf('[TABLE]') >= 0, 'table flagged');
  ok(!/<[a-z]+>/.test(o.excerpts.dosage_and_administration), 'tags stripped');
});

// s15
await t2('s15 structured validation + identity enforcement', async () => {
  const sim = new Sim();
  sim.rows.set('RxNorm Normalizer', [{ json: { rxnorm: { target_rxcui: '16421', target_generic_name: 'ceftriaxone' } } }]);
  const good = {
    generic_name: 'whatever the label said',
    brand_names: ['Rocephin'], routes: ['intravenous'], ingredients: ['ceftriaxone'],
    dosage_data: { standard_adult_dose: '1-2 g daily', max_daily_dose: '4 g', dose_by_indication: [] },
    preparation_dilution: { reconstitution: 'x', compatible_diluents: [], further_dilution_volume: 'y', final_concentration_range: 'z', administration_rate: 'a' },
    stability_data: { reconstituted_vial_stability: 'b', diluted_infusion_room_temp: 'c', diluted_infusion_refrigerated: 'd', light_protection_required: false, incompatibilities: 'e' },
    renal_hepatic_adjustment: { renal_cutoffs: [{ renal_function_statements: 'CrCl<10', adjusted_dose: 'reduce' }], hepatic_adjustment: 'f' },
    dialysis_data: { dosing_notes: 'g' },
    contraindications: { summary: 'h', highlights: [] },
    verification_status: 'verified',
    rxcui: '00000',
  };
  await sim.run('s15_validate_structured', [{ json: { choices: [{ message: { content: JSON.stringify(good) } }], label_source: 'openfda', label: { source_reference: 'sr', source_url: 'https://x' }, structuring_placeholder: 'PH' } }], 'ValS');
  const o1 = sim.rows.get('ValS')[0].json;
  eq(o1.structured_invalid, false, 'valid');
  eq(o1.structured_record.rxcui, '16421', 'rxcui enforced');
  eq(o1.structured_record.generic_name, 'ceftriaxone', 'generic name enforced');
  eq(o1.structured_record.verification_status, 'draft', 'draft stays');
  eq(o1.structured_record.clinical_notes, '', 'notes empty');

  const sim2 = new Sim();
  sim2.rows.set('RxNorm Normalizer', sim.rows.get('RxNorm Normalizer'));
  const bad = Object.assign({}, good, { generic_name: '' });
  await sim2.run('s15_validate_structured', [{ json: { choices: [{ message: { content: JSON.stringify(bad) } }], label_source: 'openfda', label: { source_reference: 'sr', source_url: 'https://' } } }], 'ValSB');
  eq(sim2.rows.get('ValSB')[0].json.structured_invalid, true, 'invalid flagged');

  const sim3 = new Sim();
  sim3.rows.set('RxNorm Normalizer', sim.rows.get('RxNorm Normalizer'));
  await sim3.run('s15_validate_structured', [{ json: { error: { message: 'boom' } } }], 'ValSE');
  eq(sim3.rows.get('ValSE')[0].json.structured_invalid, true, 'http error flagged');
  ok(String(sim3.rows.get('ValSE')[0].json.structured_invalid_reason).indexOf('Structuring AI call failed') === 0, 'error reason');
});

// s16
await t2('s16 two instances: cache vs fresh-read', async () => {
  const sim = new Sim();
  await sim.run('s16_extract_stored_draft', [{ json: { data: '[{"id":"A","rxcui":"1","verification_status":"draft"}]' } }], 'Stored Drug Draft');
  let o = sim.rows.get('Stored Drug Draft')[0].json;
  eq(o.record_found, true, 'cache found row');
  eq(o.insertion_path, false, 'cache path flag false');

  sim.rows.set('Store AI Generated Draft', [{ json: { ok: true } }]);
  await sim.run('s16_extract_stored_draft', [{ json: { data: '[{"id":"B","rxcui":"1","verification_status":"draft"}]' } }], 'Fresh Stored Draft2');
  o = sim.rows.get('Fresh Stored Draft2')[0].json;
  eq(o.insertion_path, true, 'fresh path flagged');

  let sim3 = new Sim();
  await sim3.run('s16_extract_stored_draft', [{ json: { data: 'not-jso{n' } }], 'Bad');
  eq(sim3.rows.get('Bad')[0].json.db_error_present, true, 'bad body -> db error');
  await sim3.run('s16_extract_stored_draft', [{ json: { error: { message: 'boom' } } }], 'Bad2');
  eq(sim3.rows.get('Bad2')[0].json.db_error_present, true, 'http error propagates');
});

// s17
await t2('s17 context from refs + verbatim dose gate', async () => {
  const sim = new Sim();
  const row = { id: 'D1', rxcui: '16421', generic_name: 'ceftriaxone', verification_status: 'draft', version: 1, source: 'openfda', dosage_data: { a: 1 }, routes: ['IV'] };
  sim.rows.set('RxNorm Normalizer', [{ json: { rxnorm: { target: { original_input: 'cef' }, target_rxcui: '16421', target_generic_name: 'ceftriaxone', target_status: 'normalized', requested_route: 'IV', normalized_current_medications: [], unresolved_current_medications: [], target_candidates: [], target_ingredients: [] } } }]);
  sim.rows.set('Validate Patient Information', [{ json: { patient: JSON.parse(JSON.stringify(validatedPatientFull)) } }]);
  sim.rows.set('Renal Function Assessment', [{ json: { renal_assessment: { calculation_status: 'calculated', cockcroft_gault_crcl_ml_min: 87.5, ckd_epi_2021_egfr_ml_min_1_73m2: 91.7, missing_parameters: [], limitations: [] } } }]);
  sim.rows.set('Extract Fresh Stored Draft', [{ json: { record: row, record_found: true, insertion_path: true } }]);
  await sim.run('s17_prepare_context', [{ json: {} }], 'Ctx');
  const ctx = sim.rows.get('Ctx')[0].json.clinical_context;
  eq(ctx.patient.age_years, 50, 'patient pulled');
  eq(ctx.drug_record.id, 'D1', 'record pulled from fresh instance');
  eq(ctx.dose_gate.reason, 'Patient-specific dosing is not available: clinical requirements, applicable source evidence and safety review have not been validated.', 'gate reason verbatim');
  eq(ctx.verification_badge, '⚠️ [Automatic source (openfda) — requires pharmacist verification]', 'draft badge');
  eq(ctx.normalized_medication_identity.target.rxcui, '16421', 'identity in context');

  const sim2 = new Sim();
  sim2.rows.set('RxNorm Normalizer', sim.rows.get('RxNorm Normalizer'));
  sim2.rows.set('Validate Patient Information', sim.rows.get('Validate Patient Information'));
  sim2.rows.set('Renal Function Assessment', sim.rows.get('Renal Function Assessment'));
  const rowV = Object.assign({}, row, { verification_status: 'verified' });
  sim2.rows.set('Extract Stored Drug Draft', [{ json: { record: rowV, record_found: true, insertion_path: false } }]);
  await sim2.run('s17_prepare_context', [{ json: {} }], 'Ctx2');
  eq(sim2.rows.get('Ctx2')[0].json.clinical_context.verification_badge, '✅ [Verified source, reviewed clinically]', 'verified badge');
  eq(sim2.rows.get('Ctx2')[0].json.clinical_context.drug_record.id, 'D1', 'cache record used');

  const sim3 = new Sim();
  sim3.rows.set('RxNorm Normalizer', sim.rows.get('RxNorm Normalizer'));
  sim3.rows.set('Validate Patient Information', sim.rows.get('Validate Patient Information'));
  sim3.rows.set('Renal Function Assessment', sim.rows.get('Renal Function Assessment'));
  await sim3.run('s17_prepare_context', [{ json: {} }], 'Ctx3');
  eq(sim3.rows.get('Ctx3')[0].json.clinical_context.drug_record, null, 'no record -> null drug_record');
});

// s18
await t2('s18 interactions: demotion + statuses', async () => {
  const sim = new Sim();
  sim.rows.set('RxNorm Normalizer', [{ json: { interactions: { pairs: [
    { drug_a_rxcui: '10', drug_b_rxcui: '102', drug_a_name: 'aspirin', drug_b_name: 'warfarin' },
    { drug_a_rxcui: '2', drug_b_rxcui: '3', drug_a_name: 'z', drug_b_name: 'q' },
  ] } } }]);
  sim.rows.set('Prepare Clinical Context', [{ json: { clinical_context: { a: 1 } } }]);
  await sim.run('s18_map_interactions', [{ json: { data: '[{"drug_a_rxcui":"10","drug_b_rxcui":"102","severity":"major","lexi_grade":"D","verification_status":"verified","mechanism":"m","clinical_management":"cm","source":"L","version":1}]' } }], 'IM');
  const r = sim.rows.get('IM')[0].json.interactions_result;
  eq(r.summary.pairs_found, 1, 'one found');
  eq(r.pairs[0].interactions[0].verification_status, 'unverified', 'demoted to unverified');
  eq(r.pairs[0].interactions[0].source_verification_claim, 'verified', 'claim preserved');
  eq(r.pairs[0].interactions[0].lexi_grade_claim, 'D', 'grade claim preserved');
  eq(r.pairs[1].status, 'no_interaction_identified_in_available_sources', 'absence status');
  eq(r.summary.db_error, '', 'no db error');
  eq(sim.rows.get('IM')[0].json.clinical_context.a, 1, 'context survived');

  const sim2 = new Sim();
  sim2.rows.set('RxNorm Normalizer', [{ json: { interactions: { pairs: [] } } }]);
  sim2.rows.set('Prepare Clinical Context', [{ json: { clinical_context: { a: 1 } } }]);
  await sim2.run('s18_map_interactions', [{ json: { error: { message: 'timeout' } } }], 'IM2');
  eq(sim2.rows.get('IM2')[0].json.interactions_result.summary.db_error, 'timeout', 'error recorded');
});

// s19
await t2('s19 decision request build', async () => {
  const sim = new Sim();
  const gateText = 'DOSE GATE REASON';
  const ctxx = { dose_gate: { reason: gateText, advice: 'ADV' }, renal_assessment: { x: 1 }, patient: { y: 2 }, normalized_medication_identity: { target: { z: 3 } }, drug_record: null, verification_badge: 'B' };
  sim.rows.set('Prepare Clinical Context', [{ json: { clinical_context: ctxx } }]);
  await sim.run('s19_decision_request', [{ json: { clinical_context: ctxx, interactions_result: { pairs: [] } } }], 'DR');
  const body = sim.rows.get('DR')[0].json.decision_request_body;
  ok(body.response_format.json_schema.schema.required.indexOf('self_check') >= 0, 'schema self check');
  ok(JSON.stringify(body.messages[1]).indexOf(gateText) >= 0, 'gate in payload');
  ok(String(body.messages[0].content).indexOf('NEVER produce a patient-specific dose') >= 0, 'hard rule present');
  eq(body.model, 'gpt-4.1-mini', 'default model');

  const sim2 = new Sim({ CLINOVA_DECISION_MODEL: 'm99' });
  sim2.rows.set('Prepare Clinical Context', sim.rows.get('Prepare Clinical Context'));
  await sim2.run('s19_decision_request', [{ json: { clinical_context: ctxx, interactions_result: {} } }], 'D19');
  eq(sim2.rows.get('D19')[0].json.decision_request_body.model, 'm99', 'env override');
});

// s20
await t2('s20 self-check + deterministic fallback', async () => {
  const ctxx = { verification_badge: 'B', renal_assessment: { cockcroft_gault_crcl_ml_min: 87.5, ckd_epi_2021_egfr_ml_min_1_73m2: 91.7, missing_parameters: [], limitations: ['L1'], calculation_status: 'calculated' }, dose_gate: { reason: 'GATE', advice: 'ADV' }, drug_record: { rxcui: '16421', generic_name: 'ceftriaxone', routes: ['IV'], renal_hepatic_adjustment: { renal_cutoffs: [{ renal_function_statements: 'C', adjusted_dose: 'D' }] } } };
  const sim = new Sim();
  sim.rows.set('Prepare Clinical Context', [{ json: { clinical_context: ctxx } }]);
  sim.rows.set('Map Interaction Results', [{ json: { interactions_result: { summary: { pairs_checked: 2, pairs_found: 1 } } } }]);
  const good = { choices: [{ message: { content: JSON.stringify({ telegram_html: 'FINAL', self_check: { badge_first_line: true, renal_numbers_reused_not_recalculated: true, no_patient_specific_dose_given: true, interactions_only_from_engine: true } }) } }] };
  await sim.run('s20_assemble_final', [{ json: good }], 'Asm1');
  eq(sim.rows.get('Asm1')[0].json.reply_html, 'FINAL', 'agent reply used');
  eq(sim.rows.get('Asm1')[0].json.reply_used_fallback, false, 'no fallback');

  const bad = { choices: [{ message: { content: JSON.stringify({ telegram_html: 'FINAL', self_check: { badge_first_line: true, renal_numbers_reused_not_recalculated: true, no_patient_specific_dose_given: true, interactions_only_from_engine: false } }) } }] };
  await sim.run('s20_assemble_final', [{ json: bad }], 'Asm2');
  const fb = sim.rows.get('Asm2')[0].json;
  eq(fb.reply_html.indexOf('B\n'), 0, 'fallback starts with badge');
  ok(fb.reply_html.indexOf('GATE') >= 0, 'fallback has gate reason');
  ok(fb.reply_html.indexOf('self-checks') >= 0, 'fallback explains');
  eq(fb.reply_used_fallback, true, 'fallback flagged');

  await sim.run('s20_assemble_final', [{ json: { error: { message: 'boom' } } }], 'Asm3');
  eq(sim.rows.get('Asm3')[0].json.reply_fallback_reason, 'decision agent call failed', 'error reason');

  await sim.run('s20_assemble_final', [{ json: { choices: [{ message: { content: 'not json' } }] } }], 'Asm4');
  eq(sim.rows.get('Asm4')[0].json.reply_fallback_reason, 'decision agent output was not valid JSON', 'parse reason');
});

// s21/s22
await t2('s21/s22 query log + buttons gating', async () => {
  const row = { id: 'D1', version: 1, verification_status: 'draft', source: 'openfda', source_reference: 'sr' };
  const sim = new Sim();
  sim.rows.set('Decode Incoming Update', [{ json: tgBase() }]);
  sim.rows.set('Prepare Clinical Context', [{ json: { clinical_context: { patient: { a: 1 }, drug_record: row, verification_badge: 'B', normalized_medication_identity: { target: { t: 1 }, current_medications: [], unresolved_current_medications: [], requested_route: 'IV' } } } }]);
  sim.rows.set('Renal Function Assessment', [{ json: { renal_assessment: { calculation_status: 'calculated' } } }]);
  sim.rows.set('Validate Patient Information', [{ json: { patient_validation: { validation_status: 'parsed' } } }]);
  sim.rows.set('Assemble Final Response', [{ json: { reply_html: 'R', reply_used_fallback: false, reply_fallback_reason: '' } }]);
  sim.rows.set('Map Interaction Results', [{ json: { interactions_result: { summary: { pairs_checked: 1 } } } }]);
  await sim.run('s21_query_log', [{ json: {} }], 'Log');
  const body = sim.rows.get('Log')[0].json.query_log_body;
  eq(body.telegram_user_id, '111', 'logged user');
  eq(body.response.telegram_html, 'R', 'reply captured');
  eq(body.source_metadata.drug_record_id, 'D1', 'record ref');
  eq(body.source_metadata.label_source, null, 'label source null on cache path');
  eq(body.calculations.calculation_status, 'calculated', 'renal captured');

  await sim.run('s22_extract_query_id', [{ json: { data: '[{"id":"Q1"}]' } }], 'Eid');
  const o = sim.rows.get('Eid')[0].json;
  eq(o.logged_query_id, 'Q1', 'query id');
  eq(o.feedback_buttons_allowed, true, 'buttons for pharmacist with record');
  eq(o.feedback_drug_id, 'D1', 'drug id for callback');

  const sim2 = new Sim();
  sim2.rows.set('Decode Incoming Update', [{ json: tgBase({ telegram_user_id: '222', is_pharmacist: false }) }]);
  sim2.rows.set('Prepare Clinical Context', [{ json: { clinical_context: { patient: { a: 1 }, drug_record: row, verification_badge: 'B', normalized_medication_identity: { target: {}, current_medications: [], unresolved_current_medications: [], requested_route: 'IV' } } } }]);
  await sim2.run('s22_extract_query_id', [{ json: { data: '[{"id":"Q1"}]' } }], 'Eid2');
  eq(sim2.rows.get('Eid2')[0].json.feedback_buttons_allowed, false, 'no buttons for query-only');
});

// s23/s24
await t2('s23/s24 vote flow', async () => {
  const sim = new Sim();
  await sim.run('s23_feedback_vote', [{ json: { telegram_user_id: '111', drug_id: 'D1', query_id: 'Q1', action_type: 'qa_ok' } }], 'voteB');
  const v = sim.rows.get('voteB')[0].json.feedback_vote_body;
  eq(v.feedback_type, 'comment', 'ack type');
  eq(v.drug_id, 'D1', 'row link');
  eq(v.original_data.vote, 'confirms_correct', 'vote value');

  await sim.run('s23_feedback_vote', [{ json: { telegram_user_id: '111', drug_id: 'D1', query_id: 'Q1', action_type: 'qa_fix' } }], 'voteB2');
  eq(sim.rows.get('voteB2')[0].json.feedback_vote_body.feedback_type, 'correction', 'fix type');
  eq(sim.rows.get('voteB2')[0].json.feedback_vote_body.original_data.vote, 'requests_correction', 'fix vote');

  sim.rows.set('Decode Callback Intent', [{ json: { action_type: 'qa_fix' } }]);
  await sim.run('s24_feedback_report', [{ json: { data: '[{"id":"F1"}]' } }], 'report1');
  const r1 = sim.rows.get('report1')[0].json;
  eq(r1.feedback_vote_ok, true, 'stored');
  ok(String(r1.answer_text).indexOf('correction') >= 0, 'fix answer');

  sim.rows.set('Decode Callback Intent', [{ json: { action_type: 'qa_ok' } }]);
  await sim.run('s24_feedback_report', [{ json: { data: '[]' } }], 'report2');
  eq(sim.rows.get('report2')[0].json.feedback_vote_ok, false, 'empty insert not stored');
  ok(String(sim.rows.get('report2')[0].json.answer_text).indexOf('Could not store') >= 0, 'failure answer');
});

// s25
await t2('s25 feedback record extraction', async () => {
  const sim = new Sim();
  sim.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfa', feedback_id: 'F1' } }]);
  await sim.run('s25_extract_feedback_record', [{ json: { data: '[{"id":"F1","review_status":"pending","drug_id":"D1","suggested_changes":{"dosage_data":{"a":2}},"pharmacist_comment":"c"}]' } }], 'EfR');
  const o = sim.rows.get('EfR')[0].json;
  eq(o.review_state, 'proceed', 'pending proceeds');
  eq(o.wants_approve, true, 'approve intent');
  eq(o.feedback_record.drug_id, 'D1', 'record cached');

  sim.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfr', feedback_id: 'F1' } }]);
  await sim.run('s25_extract_feedback_record', [{ json: { data: '[{"id":"F1","review_status":"accepted"}]' } }], 'EfR2');
  eq(sim.rows.get('EfR2')[0].json.review_state, 'already_reviewed', 'blocked when reviewed');

  let sim3 = new Sim();
  sim3.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfa' } }]);
  await sim3.run('s25_extract_feedback_record', [{ json: { error: { message: 'db down' } } }], 'EfR3');
  eq(sim3.rows.get('EfR3')[0].json.review_state, 'error', 'db error state');
});

// s26
await t2('s26 patch whitelist + href', async () => {
  const sim = new Sim();
  sim.rows.set('Extract Feedback Record', [{ json: { feedback_record: { id: 'F1', suggested_changes: { dosage_data: { a: 2 }, clinical_notes_append: 'new note', rxcui: 'HACK', verification_status: 'verified' } } } }]);
  sim.rows.set('Auth Session (Review)', [{ json: { supabase_url: 'https://sb.co' } }]);
  await sim.run('s26_merge_curation', [{ json: { drug_draft: { id: 'D1', updated_at: '2026-01-01 00:00:00.1+00', verification_status: 'draft', clinical_notes: 'old', source_reference: 'orig' } } }], 'Merg');
  const o = sim.rows.get('Merg')[0].json;
  eq(o.patch_applicable, true, 'applicable');
  eq(o.patch_href, 'https://sb.co/rest/v1/clinical_drugs?id=eq.D1', 'href built');
  ok(!('rxcui' in o.patch_body), 'identity never patched');
  ok(!('verification_status' in o.patch_body), 'verification never patched');
  ok('dosage_data' in o.patch_body, 'whitelisted field patched');
  ok(o.patch_body.clinical_notes.indexOf('[pharmacist feedback F1] new note') >= 0, 'note appended');
  ok(o.patch_body.source_reference.indexOf('pharmacist_feedback:F1') >= 0, 'provenance stamp');
  eq(o.draft_updated_at_before, '2026-01-01 00:00:00.1+00', 'verbatim timestamp');

  const sim2 = new Sim();
  sim2.rows.set('Extract Feedback Record', [{ json: { feedback_record: { id: 'F1', suggested_changes: null } } }]);
  sim2.rows.set('Auth Session (Review)', [{ json: { supabase_url: 'https://sb.co' } }]);
  await sim2.run('s26_merge_curation', [{ json: { drug_draft: { id: 'D1', updated_at: 't', verification_status: 'draft' } } }], 'Merg2');
  eq(sim2.rows.get('Merg2')[0].json.patch_applicable, false, 'empty changes blocked');
});

// s27/s28
await t2('s27/s28 draft extraction + round trip', async () => {
  const sim = new Sim();
  await sim.run('s27_extract_approval_draft', [{ json: { data: '[{"id":"D1","verification_status":"draft","updated_at":"u1"}]' } }], 'Ad');
  const o = sim.rows.get('Ad')[0].json;
  eq(o.draft_ok, true, 'draft ok');
  eq(o.draft_updated_at_before, 'u1', 'before captured');

  await sim.run('s28_extract_patched_draft', [{ json: { data: '[{"id":"D1","updated_at":"u2"}]', draft_updated_at_before: 'u1' } }], 'Pf');
  const o2 = sim.rows.get('Pf')[0].json;
  eq(o2.patch_round_trip_ok, true, 'round trip ok');
  eq(o2.fresh_updated_at, 'u2', 'fresh ts for rpc');

  await sim.run('s28_extract_patched_draft', [{ json: { data: '[{"id":"D1","updated_at":"u1"}]', draft_updated_at_before: 'u1' } }], 'Pf2');
  eq(sim.rows.get('Pf2')[0].json.patch_round_trip_ok, false, 'unchanged updated_at fails round trip');
});

// s29
await t2('s29 outcomes via refs', async () => {
  const sim = new Sim();
  sim.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfa', feedback_id: 'F1' } }]);
  sim.rows.set('Extract Feedback Record', [{ json: { feedback_record: { id: 'F1' }, review_status_text: '' } }]);
  sim.rows.set('Extract Patched And Fresh Draft', [{ json: { patched_draft: { id: 'D1' }, patch_round_trip_ok: true } }]);
  sim.rows.set('Confirm Draft Verification', [{ json: { data: 'null' } }]);
  sim.rows.set('Mark Feedback Accepted', [{ json: { data: 'null' } }]);
  await sim.run('s29_review_outcome', [{ json: {} }], 'Rev1');
  const o1 = sim.rows.get('Rev1')[0].json;
  eq(o1.answer_text, 'Approved: draft merged and marked verified. Audit trail recorded.', 'approve answer');
  ok(o1.notify_html.indexOf('✅') === 0, 'approve message');

  const sim2 = new Sim();
  sim2.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfr', feedback_id: 'F1' } }]);
  sim2.rows.set('Extract Feedback Record', [{ json: { feedback_record: { id: 'F1' }, review_status_text: '' } }]);
  sim2.rows.set('Mark Feedback Rejected', [{ json: { data: 'null' } }]);
  await sim2.run('s29_review_outcome', [{ json: {} }], 'Rev2');
  eq(sim2.rows.get('Rev2')[0].json.answer_text, 'Rejected. Feedback stays recorded; nothing was published.', 'reject answer');

  const sim3 = new Sim();
  sim3.rows.set('Decode Callback Intent', [{ json: { action_type: 'kfa' } }]);
  sim3.rows.set('Extract Feedback Record', [{ json: { feedback_record: {}, review_status_text: '' } }]);
  sim3.rows.set('Extract Patched And Fresh Draft', [{ json: {} }]);
  sim3.rows.set('Mark Feedback Rejected', [{ json: { data: 'null' } }]);
  sim3.rows.set('Confirm Draft Verification', [{ json: { error: { message: 'Draft changed or is already verified' } } }]);
  await sim3.run('s29_review_outcome', [{ json: {} }], 'Rev3');
  ok(sim3.rows.get('Rev3')[0].json.answer_text.indexOf('Review blocked: confirmation RPC') === 0, 'confirmation error answer');
});

// s30
await t2('s30 review blocked reasons', async () => {
  const sim = new Sim();
  await sim.run('s30_review_blocked', [{ json: { review_status_text: 'Feedback already reviewed (accepted); no change made.' } }], 'Blk');
  const o = sim.rows.get('Blk')[0].json;
  ok(o.answer_text.indexOf('Review blocked') >= 0, 'blocked answer');
  ok(o.notify_html.indexOf('Nothing was verified or published.') >= 0, 'nothing changed note');

  const sim2 = new Sim();
  sim2.rows.set('Extract Patched And Fresh Draft', [{ json: { patch_round_trip_ok: true } }]);
  await sim2.run('s30_review_blocked', [{ json: { fresh_get_error: 'GET failed' } }], 'Blk2');
  ok(sim2.rows.get('Blk2')[0].json.notify_html.indexOf('GET failed') >= 0, 'fresh error surfaced');
});

// s31
await t2('s31 correction drug identity', async () => {
  const sim = new Sim(envOf());
  sim.mockHttp((opts) => {
    const url = String(opts.url);
    if (url.indexOf('rxcui.json?name=') >= 0) {
      if (url.indexOf('warfarin') >= 0) return { idGroup: { rxnormId: ['102'] } };
      return { idGroup: { rxnormId: [] } };
    }
    if (url.indexOf('/properties.json') >= 0) return { properties: { name: 'warfarin', tty: 'IN' } };
    if (url.indexOf('approximateTerm.json') >= 0) return { approximateGroup: { candidate: [{ rxcui: '555', name: 'close', score: 1 }] } };
    throw new Error('unexpected ' + url);
  });
  await sim.run('s31_correction_identity', [{ json: { medications: { target_drug: 'warfarin' }, pharmacist_correction_text: 'c' } }], 'Corr1');
  eq(sim.rows.get('Corr1')[0].json.correction_drug.status, 'normalized', 'exact identity');
  eq(sim.rows.get('Corr1')[0].json.correction_drug.rxcui, '102', 'rxcui');

  await sim.run('s31_correction_identity', [{ json: { medications: { target_drug: 'zzz unknown' }, pharmacist_correction_text: 'c' } }], 'Corr2');
  eq(sim.rows.get('Corr2')[0].json.correction_drug.status, 'ambiguous', 'approx ambiguous');
  eq(sim.rows.get('Corr2')[0].json.correction_drug.candidates.length, 1, 'candidates shown');

  await sim.run('s31_correction_identity', [{ json: { medications: {}, pharmacist_correction_text: 'fix X' } }], 'Corr3');
  eq(sim.rows.get('Corr3')[0].json.correction_drug.status, 'not_found', 'no drug named');
});

// s32
await t2('s32 curated draft guard', async () => {
  const sim = new Sim();
  await sim.run('s32_curator_draft', [{ json: { data: '[{"id":"D1","verification_status":"draft","version":1}]' } }], 'Cd');
  const o = sim.rows.get('Cd')[0].json;
  eq(o.row_is_draft, true, 'draft');
  eq(o.record_found, true, 'found');
  await sim.run('s32_curator_draft', [{ json: { data: '[{"id":"D1","verification_status":"verified"}]' } }], 'Cd2');
  eq(sim.rows.get('Cd2')[0].json.row_is_verified, true, 'verified immutable');
});

// s33/s34
await t2('s33 curator request + s34 validation', async () => {
  const sim = new Sim();
  sim.rows.set('Identify Correction Drug', [{ json: { correction_drug: { rxcui: '102', generic_name: 'warfarin' } } }]);
  sim.rows.set('Validate Patient Information', [{ json: { original_bot_message_text: 'BOT MSG', pharmacist_correction_text: 'CHANGE IT' } }]);
  await sim.run('s33_curator_request', [{ json: { record: { dosage_data: {}, verification_status: 'draft', updated_at: 'u' } } }], 'CReq');
  const body = sim.rows.get('CReq')[0].json.curator_request_body;
  ok(JSON.stringify(body.messages[1]).indexOf('CHANGE IT') >= 0, 'correction text in payload');
  ok(JSON.stringify(body.messages[1]).indexOf('BOT MSG') >= 0, 'bot message in payload');
  ok(String(body.messages[0].content).indexOf('NEVER touch verification') >= 0, 'curator constraint');
  eq(body.model, 'gpt-4.1-mini', 'model');
  eq(body.response_format.json_schema.name, 'clinova_proposed_curations', 'schema name');

  const good = { change_summary: 'bilingual note here', proposed_changes: { dosage_data: { a: 1 }, preparation_dilution: null, stability_data: null, renal_hepatic_adjustment: null, contraindications: null }, clinical_notes_append: 'tip' };
  await sim.run('s34_curator_validate', [{ json: { choices: [{ message: { content: JSON.stringify(good) } }] } }], 'CVal');
  const o = sim.rows.get('CVal')[0].json;
  eq(o.curation_valid, true, 'valid');
  ok(o.suggested_changes.dosage_data, 'suggested changes built');
  eq(o.suggested_changes.clinical_notes_append, 'tip', 'notes appended');

  const hack = Object.assign({}, good, { change_summary: 'x', verification_status: 'verified', rxcui: '9' });
  await sim.run('s34_curator_validate', [{ json: { choices: [{ message: { content: JSON.stringify(hack) } }] } }], 'CVal2');
  eq(sim.rows.get('CVal2')[0].json.curation_invalid, true, 'forbidden fields rejected');

  await sim.run('s34_curator_validate', [{ json: { choices: [{ message: { content: JSON.stringify({ change_summary: 'x', proposed_changes: { dialysis_data: { b: 1 } }, clinical_notes_append: null }) } }] } }], 'CVal3');
  eq(sim.rows.get('CVal3')[0].json.curation_invalid, true, 'unexpected field rejected');

  await sim.run('s34_curator_validate', [{ json: { choices: [{ message: { content: JSON.stringify({ change_summary: 'sum', proposed_changes: { dosage_data: {} }, clinical_notes_append: null }) } }] } }], 'CVal4');
  eq(sim.rows.get('CVal4')[0].json.curation_invalid, true, 'empty object proposal rejected');

  await sim.run('s34_curator_validate', [{ json: { error: { message: 'boom' } } }], 'CVal5');
  eq(sim.rows.get('CVal5')[0].json.curation_invalid, true, 'http error rejected');
});

// s35/s36
await t2('s35/s36 proposal + extract', async () => {
  const sim = new Sim();
  sim.rows.set('Decode Incoming Update', [{ json: tgBase() }]);
  sim.rows.set('Extract Curated Draft', [{ json: { record: { id: 'D1', version: 1, updated_at: 'u', verification_status: 'draft', dosage_data: {}, clinical_notes: '' } } }]);
  sim.rows.set('Identify Correction Drug', [{ json: { correction_drug: { rxcui: '102', generic_name: 'warfarin' } } }]);
  sim.rows.set('Validate Patient Information', [{ json: { pharmacist_correction_text: 'MY TEXT' } }]);
  await sim.run('s35_feedback_proposal', [{ json: { suggested_changes: { dosage_data: { a: 1 } }, change_summary: 'SUM' } }], 'Prop');
  const b = sim.rows.get('Prop')[0].json.feedback_body_v2;
  eq(b.drug_id, 'D1', 'link drug');
  eq(b.pharmacist_telegram_id, '111', 'user');
  eq(b.feedback_type, 'correction', 'type');
  ok(b.pharmacist_comment.indexOf('MY TEXT') >= 0, 'verbatim text stored');
  ok(b.pharmacist_comment.indexOf('SUM') >= 0, 'summary stored');
  eq(b.original_data.record_verification_status, 'draft', 'snapshot verified state');

  sim.rows.set('Validate Curator Output', [{ json: { change_summary: 'SUMMARY TEXT' } }]);
  await sim.run('s36_feedback_extract', [{ json: { data: '[{"id":"F9"}]' } }], 'Ext');
  const o = sim.rows.get('Ext')[0].json;
  eq(o.stored_feedback_id, 'F9', 'feedback id');
  ok(o.ack_html.indexOf('📝') === 0, 'ack built');
  ok(o.ack_html.indexOf('pending') >= 0, 'pending wording');
  ok(o.ack_html.indexOf('SUMMARY TEXT') >= 0, 'summary in ack');
});

// replies
await t2('reply builders s02/s04/s37/s38/s39/s40/s41/s42', async () => {
  const sim = new Sim(envOf());
  sim.rows.set('Decode Incoming Update', [{ json: tgBase() }]);
  await sim.run('s02_deploy_reply', [{ json: {} }], 'r02');
  ok(sim.rows.get('r02')[0].json.reply_html.indexOf('Access denied') >= 0, 'refusal text');
  ok(String(sim.rows.get('r02')[0].json.reply_html).indexOf('reply_html') < 0, 'sanity');

  await sim.run('s04_command_reply', [{ json: { command: '/start' } }], 'r04a');
  ok(sim.rows.get('r04a')[0].json.reply_html.includes('temporarily unavailable'), 'start safety hold');
  await sim.run('s04_command_reply', [{ json: { command: '/help' } }], 'r04b');
  ok(sim.rows.get('r04b')[0].json.reply_html.includes('temporarily unavailable'), 'help safety hold');
  await sim.run('s04_command_reply', [{ json: { command: '/bogus' } }], 'r04c');
  ok(sim.rows.get('r04c')[0].json.reply_html.includes('temporarily unavailable'), 'unknown command safety hold');

  await sim.run('s37_clarification', [{ json: { intent: 'unsupported', missing_critical_info: [], patient_validation: {}, router_raw_error: '', pharmacist_correction_text: '' } }], 'r37a');
  ok(sim.rows.get('r37a')[0].json.reply_html.indexOf('Send a clinical question') >= 0, 'unsupported clarifies');

  await sim.run('s37_clarification', [{ json: { intent: 'clinical_query', router_raw_error: '', missing_critical_info: ['age (years)'], patient_validation: { missing_critical_info: ['sex (needed to select RenalEquation sex)'] }, pharmacist_correction_text: '' } }], 'r37b');
  const c = sim.rows.get('r37b')[0].json.reply_html;
  ok(c.indexOf('age (years)') >= 0 && c.indexOf('sex (needed') >= 0, 'merged missing items');

  sim.rows.set('Decode Incoming Update', [{ json: tgBase({ is_pharmacist: false }) }]);
  await sim.run('s37_clarification', [{ json: { intent: 'knowledge_update', missing_critical_info: [], patient_validation: {}, router_raw_error: '' } }], 'r37c');
  ok(sim.rows.get('r37c')[0].json.reply_html.indexOf('restricted to pharmacist accounts') >= 0, 'knowledge by non-pharmacist');

  await sim.run('s38_identity_notice', [{ json: { rxnorm: { target: { original_input: 'cef', status: 'ambiguous', candidates: [{ rxcui: '1', name: 'a' }, { rxcui: '2', name: 'b' }] }, unresolved_current_medications: [] } } }], 'r38');
  const n = sim.rows.get('r38')[0].json.reply_html;
  ok(n.indexOf('Candidates (RxNorm)') >= 0, 'candidates shown');
  ok(n.indexOf('No database write') >= 0, 'no write promised');

  await sim.run('s39_label_gap', [{ json: { rxnorm: { target_generic_name: 'gg', target_rxcui: '1', target: { original_input: 'x' } } } }], 'r39');
  ok(sim.rows.get('r39')[0].json.reply_html.indexOf('No labeled source') >= 0, 'gap text');

  await sim.run('s40_curator_block', [{ json: { record_found: false, db_error_present: false } }], 'r40a');
  ok(sim.rows.get('r40a')[0].json.reply_html.indexOf('No stored record exists') >= 0, 'not_found text');
  await sim.run('s40_curator_block', [{ json: { row_is_verified: true } }], 'r40b');
  ok(sim.rows.get('r40b')[0].json.reply_html.indexOf('immutable') >= 0, 'immutability explained');
  await sim.run('s40_curator_block', [{ json: { curation_invalid: true, curation_invalid_reason: 'bad shape' } }], 'r40c');
  ok(sim.rows.get('r40c')[0].json.reply_html.indexOf('bad shape') >= 0, 'curated invalid reason surfaced');

  await sim.run('s41_system_error', [{ json: { auth_failed: true } }], 'r41');
  ok(sim.rows.get('r41')[0].json.reply_html.indexOf('failed closed') >= 0, 'fail-closed wording');

  await sim.run('s42_curator_refusal', [{ json: {} }], 'r42');
  ok(sim.rows.get('r42')[0].json.reply_html.indexOf('restricted to pharmacist') >= 0, 'refusal');
});

// s05 voice
await t2('s05 voice transcript merge', async () => {
  const sim = new Sim(envOf());
  sim.rows.set('Decode Incoming Update', [{ json: tgBase({ text: 'caption text' }) }]);
  await sim.run('s05_build_voice_text', [{ json: { text: 'hello' } }], 'V1');
  eq(sim.rows.get('V1')[0].json.text, 'caption text\nhello', 'merged');
  const sim2 = new Sim(envOf());
  sim2.rows.set('Decode Incoming Update', [{ json: tgBase({ text: '' }) }]);
  await sim2.run('s05_build_voice_text', [{ json: { text: '' } }], 'V2');
  ok(String(sim2.rows.get('V2')[0].json.reply_html).indexOf('Voice transcription failed') >= 0, 'failure message');
});

// s09/s14
await t2('s09/s14 request builders', async () => {
  const sim = new Sim({ CLINOVA_ROUTER_MODEL: 'm9' });
  await sim.run('s09_router_request', [{ json: tgBase({ text: 'MSG' }) }], 'R9');
  const b = sim.rows.get('R9')[0].json.router_request_body;
  eq(b.model, 'm9', 'env model override');
  eq(b.response_format.json_schema.strict, true, 'strict schema');
  ok(JSON.stringify(b.messages[1]).indexOf('MSG') >= 0, 'message included');
  ok(String(b.messages[0].content).indexOf('knowledge_update') >= 0, 'update intent documented');

  const sim2 = new Sim();
  await sim2.run('s14_structuring_request', [{ json: { label: { excerpts: { dosage_and_administration: ' abc ' }, source_reference: 'SR', source_version: 'V' }, label_source: 'openfda', rxcui: '1', generic_name: 'g', requested_route: 'IV' } }], 'S14');
  const b2 = sim2.rows.get('S14')[0].json.structuring_request_body;
  ok(String(b2.messages[0].content).indexOf('ZERO HALLUCINATION') >= 0, 'hallucination rule');
  ok(String(b2.messages[0].content).indexOf('Not specified in this OpenFDA label') >= 0, 'placeholder wording');
  ok(JSON.stringify(b2.messages[1]).indexOf('abc') >= 0, 'excerpt included');
  eq(sim2.rows.get('S14')[0].json.structuring_placeholder, "Not specified in this OpenFDA label - verify via Lexicomp/Trissel's", 'placeholder shared');
});

console.log('\n==== SUMMARY ====');
let fails = 0;
for (const r of results) if (r.failures.length) fails++;
console.log(results.length + ' tests, ' + fails + ' failing');
if (fails) {
  for (const r of results) if (r.failures.length) console.log('FAIL: ' + r.name + '\n  - ' + r.failures.join('\n  - '));
  process.exit(1);
}
