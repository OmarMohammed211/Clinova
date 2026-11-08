import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMedicationResearch } from '../src/research/medication-research.js';
import { createRxNormService } from '../src/integrations/rxnorm-service.js';
import { matchProductLabels } from '../src/integrations/labels/product-match.js';
import { createDrugLabelService } from '../src/integrations/labels/service.js';
import { SourceError } from '../src/integrations/labels/http.js';
import { calculatePatientRenal } from '../src/calculations/patient-renal.js';
import { createInteractionEngine } from '../src/interactions/engine.js';
import { renderSafetyStatus } from '../src/safety/response.js';
import { createCaseSessions } from '../src/patient/case-session.js';

const med = (id, status = 'normalized') => ({ status, rxcui: id, normalized_name: `Synthetic ${id}`, original_input: `Synthetic ${id}`, ingredients: [{ rxcui: id, name: `Synthetic ${id}` }] });
const input = { target_drug: 'Synthetic 1', current_medications: ['Synthetic 2','Synthetic 3'] };
const request = { rxcui: '100', ingredients: ['Synthetic A','Synthetic B'], strength: '10 mg / 20 mg', formulation: 'tablet', route: 'oral', manufacturer: 'Synthetic Manufacturer', ndc: '00000-0000' };
const label = (attrs = {}, extra = {}) => ({ source: 'openFDA', rxcuis: ['100'], routes: ['ORAL'], manufacturer_names: ['Synthetic Manufacturer'], product_ndcs: ['00000-0000'], product_attributes: { ingredients: ['Synthetic A','Synthetic B'], strengths: ['10 mg / 20 mg'], formulations: ['tablet'], ...attrs }, ...extra });
const source = (candidates, extra = {}) => ({ source: 'openFDA', status: 'available', candidates, retrieved_at: '2026-01-01T00:00:00Z', ...extra });
const product = { ...med('100'), ingredients: [{ rxcui: '101', name: 'Synthetic A' }, { rxcui: '102', name: 'Synthetic B' }], is_combination: true };
const adult = { age_years: 50, weight_kg: 70, height_cm: 170, scr: { value: 1, unit: 'mg/dL' }, pregnancy_status: 'not_pregnant', renal_function_stability: 'stable', dialysis_status: 'none' };
const opts = { clinician_confirmed: true, equation_sex: 'male', weight_policy: { method: 'actual', reason: 'Synthetic clinician selection' } };
const actor = { chat_id: 'synthetic-chat', user_id: 'synthetic-user' };
const extractor = async messages => ({ observations: messages.map(m => ({ field: 'weight_kg', value: m.text.match(/\d+/)[0], unit: 'kg', quote: m.text, message_id: m.id })) });

test('P1-01 approximate RxNorm candidates always require confirmation', async () => {
  const fetchImpl = async url => ({ ok: true, json: async () => url.pathname.endsWith('/rxcui.json') ? { idGroup: {} } : url.pathname.endsWith('/approximateTerm.json') ? { approximateGroup: { candidate: [{ rxcui: '100', score: '99' }] } } : { properties: { rxcui: '100', name: 'Synthetic A', tty: 'IN' } } });
  const x = await createRxNormService({ fetchImpl }).normalize('Synthetic typo');
  assert.equal(x.status, 'ambiguous'); assert.equal(x.rxcui, null); assert.equal(x.candidates.length, 1);
});

test('P1-02 every unresolved secondary medication blocks all clinical lookups', async () => {
  let calls = 0;
  const engine = createMedicationResearch({ rxnorm: { normalizeMedicationList: async () => ({ target_drug: med('1'), current_medications: [med('2','ambiguous'), med('3','not_found')] }) }, labels: { search: async () => { calls++; } }, interactions: { evaluate: async () => { calls++; } } });
  const x = await engine.research(input);
  assert.equal(x.status, 'identity_unresolved'); assert.deepEqual(x.unresolved_medications.map(m => [m.index,m.status]), [[0,'ambiguous'],[1,'not_found']]); assert.equal(calls,0);
});

test('P1-03 combination ingredient loss is refused by interaction engine', async () => {
  const engine = createInteractionEngine();
  await assert.rejects(engine.evaluate({ target_drug: { ...product, ingredients: [product.ingredients[0]] }, current_medications: [med('5')] }), /Combination product/);
  const x = await engine.evaluate({ target_drug: product, current_medications: [med('5')] });
  assert.equal(x.pairs[0].drug_a.ingredients.length === 2 || x.pairs[0].drug_b.ingredients.length === 2, true); assert.equal(x.pairs[0].status, 'data_unavailable');
});

test('P1-04 exact product metadata is recorded without selecting a label', () => {
  const x = matchProductLabels(request, [source([label()])]);
  assert.equal(x.status,'product_review_required'); assert.equal(x.selected_label,null); assert.equal(x.matches[0].confidence,'metadata_match_unverified');
  assert.equal(x.matches[0].criteria.ingredients,'match'); assert.equal(x.matches[0].criteria.route,'match');
});

test('P1-05 incorrect strength or formulation cannot match', () => {
  for (const attrs of [{ strengths: ['20 mg'] }, { formulations: ['capsule'] }]) {
    const x = matchProductLabels(request,[source([label(attrs)])]);
    assert.equal(x.status,'clarification_required'); assert.equal(x.matches[0].confidence,'conflicting'); assert.equal(x.selected_label,null);
  }
});

test('P1-06 conflicting manufacturer or route cannot match', () => {
  for (const overrides of [{ manufacturer_names:['Other Manufacturer'] }, { routes:['INTRAVENOUS'] }]) {
    const x = matchProductLabels(request,[source([label({},overrides)])]);
    assert.equal(x.matches[0].confidence,'conflicting'); assert.equal(x.status,'clarification_required');
  }
});

test('P1-07 partial ingredient sets, missing metadata and multiple labels require clarification', () => {
  const partial = matchProductLabels(request,[source([label({ingredients:['Synthetic A']})])]);
  assert.equal(partial.matches[0].criteria.ingredients,'conflict');
  const missing = matchProductLabels(request,[source([label({strengths:[]})])]);
  assert.equal(missing.matches[0].criteria.strength,'unknown'); assert.equal(missing.status,'clarification_required');
  const multiple = matchProductLabels(request,[source([label(),label()])]);
  assert.equal(multiple.status,'clarification_required'); assert.equal(multiple.selected_label,null);
  assert.equal(matchProductLabels(request,[source([label()],{truncated:true})]).status,'clarification_required');
});

test('P1-08 product criteria cannot contradict normalized combination or route', async () => {
  const fda = { search: async () => source([]) }, daily = { search: async () => ({ source:'DailyMed',status:'no_results',candidates:[] }) };
  const labels = createDrugLabelService({ openFDAService:fda, dailyMedService:daily });
  await assert.rejects(labels.search(product,{productCriteria:{...request,ingredients:['Synthetic A']}}),/ingredients conflict/);
  await assert.rejects(labels.search(product,{requestedRoute:'IV',productCriteria:request}),/route conflicts/);
});

test('P1-09 FDA timeout falls back without inventing DailyMed product details', async () => {
  const labels = createDrugLabelService({ openFDAService:{ search:async () => { throw new SourceError('timeout'); } }, dailyMedService:{ search:async () => ({source:'DailyMed',status:'available',retrieved_at:'2026-01-01T00:00:00Z',candidates:[{set_id:'12345678-1234-1234-1234-123456789abc'}]}) } });
  const x = await labels.search(product,{productCriteria:request});
  assert.equal(x.openfda.error_code,'timeout'); assert.equal(x.dailymed.status,'available'); assert.equal(x.product_match.status,'clarification_required'); assert.equal(x.product_match.matches[0].criteria.strength,'unknown');
});

test('P1-10 malformed or empty API responses remain unavailable or no results', async () => {
  const empty = new Response(JSON.stringify({data:[],metadata:{total_elements:0,total_pages:0}}));
  const labels = createDrugLabelService({ httpOptions:{ fetchImpl:async url => url.hostname === 'api.fda.gov' ? new Response('malformed') : empty.clone(),maxAttempts:1 } });
  const x = await labels.search(product,{productCriteria:request});
  assert.equal(x.openfda.error_code,'invalid_response'); assert.equal(x.dailymed.status,'no_results'); assert.equal(x.product_match.status,'source_unavailable');
});

test('P1-11 missing weight or creatinine blocks the relevant estimate', () => {
  const w = calculatePatientRenal({...adult,weight_kg:null},opts);
  assert.equal(w.cockcroft_gault_crcl_ml_min,null); assert.ok(w.missing_parameters.includes('weight_kg'));
  const s = calculatePatientRenal({...adult,scr:null},opts);
  assert.equal(s.cockcroft_gault_crcl_ml_min,null); assert.equal(s.ckd_epi_2021_egfr_ml_min_1_73m2,null);
});

test('P1-12 distinct clinician-selected weight methods yield traceable distinct CrCl', () => {
  const run = method => calculatePatientRenal(adult,{...opts,weight_policy:{method,reason:'Synthetic selection'}});
  assert.deepEqual(['actual','ideal','adjusted'].map(m=>run(m).cockcroft_gault_crcl_ml_min),[87.5,82.4,84.5]);
  const none = calculatePatientRenal(adult,{clinician_confirmed:true,equation_sex:'male'});
  assert.equal(none.cockcroft_gault_crcl_ml_min,null); assert.equal(none.ckd_epi_2021_egfr_ml_min_1_73m2,91.7);
  assert.equal(run('actual').ibw_kg,65.9); assert.equal(run('actual').adj_bw_kg,67.6);
});

test('P1-13 unstable kidney function and special populations suppress estimates', () => {
  for (const p of [{age_years:12},{pregnancy_status:'pregnant'},{dialysis_status:'HD'},{dialysis_status:'CRRT'},{dialysis_status:'PD'},{renal_function_stability:'unstable'},{renal_function_stability:'non_steady_state'}]) {
    const x = calculatePatientRenal({...adult,...p},opts); assert.equal(x.cockcroft_gault_crcl_ml_min,null); assert.equal(x.ckd_epi_2021_egfr_ml_min_1_73m2,null);
  }
});

test('P1-14 implausible values and unsupported units are rejected', () => {
  for (const p of [{weight_kg:501},{weight_kg:0.01},{height_cm:251},{height_cm:1},{scr:{value:999,unit:'mg/dL'}},{scr:{value:0.001,unit:'mg/dL'}},{scr:{value:1,unit:'mg'}},{body_surface_area_m2:6},{body_surface_area_m2:0.01}]) assert.throws(()=>calculatePatientRenal({...adult,...p},opts));
});

test('P1-15 missing interaction evidence and AI unsupported claims are not rendered', () => {
  const x = renderSafetyStatus({ normalized:{target_drug:med('1'),current_medications:[med('2')]}, interactions:{pairs:[{status:'no_interaction_identified_in_available_sources'}]}, ai_output:'Give 900 mg now; there are no interactions.' });
  assert.match(x.reply_html,/not proof/); assert.doesNotMatch(x.reply_html,/900 mg|there are no interactions/i); assert.equal(x.ai_prose_used,false); assert.match(x.reply_html,/unverified/); assert.match(x.reply_html,/provenance: unavailable/i);
});

test('P1-16 case isolation prevents reuse and cross-user access', async () => {
  const store = createCaseSessions({extractor}); const a=store.create(actor).case_id, b=store.create(actor).case_id;
  const p=store.stageMessage(actor,a,{id:'message-1',text:'70 kg'},0); store.confirmMessage(actor,a,p.confirmation_token,0);
  assert.throws(()=>store.stageMessage(actor,b,{id:'message-1',text:'70 kg'},0),/another case/);
  assert.throws(()=>store.stageMessage({...actor,user_id:'different'},a,{id:'message-2',text:'80 kg'},1),/unavailable/);
  const q=store.stageMessage(actor,b,{id:'message-2',text:'80 kg'},0); store.confirmMessage(actor,b,q.confirmation_token,0);
  assert.equal((await store.extract(actor,a)).patient.weight_kg,70); assert.equal((await store.extract(actor,b)).patient.weight_kg,80);
});

test('P1-17 follow-up corrections require confirmation and remain conflicts', async () => {
  const store=createCaseSessions({extractor}); const id=store.create(actor).case_id;
  const first=store.stageMessage(actor,id,{id:'m1',text:'70 kg'},0); await assert.rejects(store.extract(actor,id),/pending/); store.confirmMessage(actor,id,first.confirmation_token,0);
  const second=store.stageMessage(actor,id,{id:'m2',text:'80 kg'},1); await assert.rejects(store.extract(actor,id),/pending/);
  assert.throws(()=>store.confirmMessage(actor,id,second.confirmation_token,0),/stale/); store.confirmMessage(actor,id,second.confirmation_token,1);
  const x=await store.extract(actor,id); assert.equal(x.patient.weight_kg,null); assert.equal(x.conflicts[0].field,'weight_kg');
});

test('P1-18 case expiry and asynchronous changes fail closed', async () => {
  let time=1000, done; const store=createCaseSessions({now:()=>time,ttlMs:100,extractor:()=>new Promise(resolve=>{done=resolve})});
  const id=store.create(actor).case_id, p=store.stageMessage(actor,id,{id:'m1',text:'70 kg'},0); store.confirmMessage(actor,id,p.confirmation_token,0);
  const pending=store.extract(actor,id); time=1100; done({observations:[]}); await assert.rejects(pending,/expired/); assert.throws(()=>store.stageMessage(actor,id,{id:'m2',text:'80 kg'},1),/unavailable/);
});

test('P1-19 workflow clinical paths are unreachable from the trigger during safety hold', async () => {
  const w=JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json',import.meta.url),'utf8')); const visited=new Set(), queue=['Telegram Trigger'];
  while(queue.length){const n=queue.shift();if(visited.has(n))continue;visited.add(n);for(const out of Object.values(w.connections[n] || {})) for(const branch of out) for(const edge of branch || []) queue.push(edge.node);}
  for(const dangerous of ['Voice Message?','AI Router & Extractor','Renal Function Assessment','RxNorm Normalizer','Send Clinical Response']) assert.equal(visited.has(dangerous),false,dangerous);
  assert.ok(visited.has('Send Phase 1 Safety Hold')); assert.equal(w.active,false);
  const hold=w.nodes.find(n=>n.name==='Send Phase 1 Safety Hold'); assert.equal(hold.parameters.text,'={{ $json.reply_text }}');
  const snippet=await readFile(new URL('../n8n/build/s43_restricted_status.js',import.meta.url),'utf8'); assert.equal(w.nodes.find(n=>n.name==='Render Restricted Status').parameters.jsCode,snippet.replace(/\r\n/g,'\n'));
  assert.ok(visited.has('Call Phase 1 Safety API')); assert.ok(visited.has('Render Restricted Status'));
  assert.equal(w.nodes.length,7); assert.ok(visited.has('Sign Actor Assertion'));
  assert.deepEqual(w.pinData,{});
  assert.deepEqual(w.settings,{executionOrder:'v1',saveDataSuccessExecution:'none',saveDataErrorExecution:'none',saveManualExecutions:false,saveExecutionProgress:false});
  const signer=w.nodes.find(n=>n.name==='Sign Actor Assertion'),http=w.nodes.find(n=>n.name==='Call Phase 1 Safety API');
  assert.equal(signer.onError,'stopWorkflow');assert.equal(signer.retryOnFail,false);assert.equal(signer.continueOnFail,undefined);assert.equal(http.retryOnFail,false);
  const paths=[['Telegram Trigger',[]]];
  while(paths.length){const [name,path]=paths.shift();assert.equal(path.includes(name),false,'acyclic');if(name==='Call Phase 1 Safety API'){assert.ok(path.includes('Sign Actor Assertion'));assert.ok(path.indexOf('Private Authorized Message?')<path.indexOf('Sign Actor Assertion'));}for(const branches of Object.values(w.connections[name]||{}))for(const branch of branches)for(const edge of branch||[])paths.push([edge.node,[...path,name]]);}
});

test('P1-20 correction choice requires explicit revision-bound confirmation', async () => {
  const store=createCaseSessions({extractor}); const id=store.create(actor).case_id;
  let change=store.stageMessage(actor,id,{id:'m1',text:'70 kg'},0); store.confirmMessage(actor,id,change.confirmation_token,0);
  change=store.stageMessage(actor,id,{id:'m2',text:'80 kg'},1); store.confirmMessage(actor,id,change.confirmation_token,1);
  const before=await store.extract(actor,id); assert.deepEqual(before.conflicts[0].values,[70,80]); assert.equal(before.patient.weight_kg,null);
  const choice=await store.stageResolution(actor,id,'weight_kg',1,2); await assert.rejects(store.extract(actor,id),/pending/);
  assert.throws(()=>store.confirmResolution(actor,id,choice.confirmation_token,1),/stale/);
  store.confirmResolution(actor,id,choice.confirmation_token,2);
  const after=await store.extract(actor,id); assert.equal(after.patient.weight_kg,80); assert.equal(after.conflicts.length,0); assert.equal(after.confirmed_conflicts[0].value,80);
  change=store.stageMessage(actor,id,{id:'m3',text:'90 kg'},3); store.confirmMessage(actor,id,change.confirmation_token,3);
  const changed=await store.extract(actor,id); assert.equal(changed.patient.weight_kg,null); assert.equal(changed.confirmed_conflicts.length,0);
});

test('P1-21 status orchestration blocks incomplete reconciliation and reports unresolved medication', async () => {
  const { createSafetyAssessment } = await import('../src/safety/assessment.js'); let calls=0;
  const research=createMedicationResearch({rxnorm:{normalizeMedicationList:async()=>({target_drug:med('1'),current_medications:[med('2','ambiguous')]})},labels:{search:async()=>{calls++;}},interactions:{evaluate:async()=>{calls++;}}});
  const service=createSafetyAssessment({research});
  const blocked=await service.assess({medication_list_complete:false}); assert.equal(blocked.reason,'medication_reconciliation_required'); assert.equal(calls,0);
  const x=await service.assess({medication_list_complete:true,target_drug:'Synthetic 1',current_medications:['Synthetic 2']});
  assert.equal(x.reason,'identity_unresolved'); assert.match(x.reply_html,/Synthetic 2/); assert.match(x.reply_html,/Clarification required/); assert.equal(calls,0); assert.equal(x.ai_prose_used,false);
});

test('P1-22 source provenance uses source and retrieval date, without clinical claims', () => {
  const x=renderSafetyStatus({labeling:{openfda:{source:'openFDA',retrieved_at:'2026-01-01T00:00:00Z'}}});
  assert.match(x.reply_html,/openFDA \(https:\/\/open\.fda\.gov/); assert.match(x.reply_html,/2026-01-01T00:00:00.000Z/); assert.match(x.reply_html,/unverified/);
});

test('P1-23 actual FDA timeout falls back to an empty DailyMed result', async () => {
  let fdaCalls=0, dailyCalls=0;
  const labels=createDrugLabelService({httpOptions:{timeoutMs:5,maxAttempts:1,fetchImpl:async url=>{
    if(url.hostname==='api.fda.gov'){fdaCalls++;return new Promise(()=>{});}
    dailyCalls++; return new Response(JSON.stringify({data:[],metadata:{total_elements:0,total_pages:0}}));
  }}});
  const x=await labels.search(product,{productCriteria:request});
  assert.equal(x.openfda.error_code,'timeout'); assert.equal(x.dailymed.status,'no_results'); assert.equal(x.product_match.status,'source_unavailable'); assert.equal(fdaCalls,1); assert.equal(dailyCalls,2);
});

test('P1-24 untrusted medication text is escaped and labeled as input', () => {
  const x=renderSafetyStatus({normalized:{target_drug:{status:'ambiguous',original_input:'<b>Synthetic</b>'},current_medications:[]}});
  assert.match(x.reply_html,/Unresolved input \(not a recommendation\)/); assert.match(x.reply_html,/&lt;b&gt;Synthetic&lt;\/b&gt;/); assert.doesNotMatch(x.reply_html,/<b>Synthetic<\/b>/);
});

test('P1-25 regenerating the workflow preserves the fail-closed route', async () => {
  const {mkdtemp, mkdir, cp, rm}=await import('node:fs/promises'); const {tmpdir}=await import('node:os'); const {join}=await import('node:path'); const {spawnSync}=await import('node:child_process');
  const tempRoot=process.platform==='win32'?join(process.env.LOCALAPPDATA,'Temp','opencode'):tmpdir();
  const dir=await mkdtemp(join(tempRoot,'clinova-safety-'));
  try {
    const build=join(dir,'n8n','build'); await mkdir(build,{recursive:true}); await cp(new URL('../n8n/build/',import.meta.url),build,{recursive:true});
    const result=spawnSync(process.execPath,['generator.mjs'],{cwd:build,encoding:'utf8'}); assert.equal(result.status,0,result.stdout+result.stderr);
    const w=JSON.parse(await readFile(join(dir,'n8n','clinova-workflow.json'),'utf8')); const seen=new Set(),q=['Telegram Trigger'];
    const checkedIn=JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json',import.meta.url),'utf8'));
    assert.deepEqual(w,checkedIn,'the checked-in workflow must match its generator');
    while(q.length){const n=q.shift();if(seen.has(n))continue;seen.add(n);for(const branches of Object.values(w.connections[n]||{}))for(const branch of branches)for(const edge of branch||[])q.push(edge.node);}
    assert.ok(seen.has('Send Phase 1 Safety Hold')); assert.equal(seen.has('Send Clinical Response'),false); assert.equal(w.active,false);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('P1-26 synthetic brand and generic combination preserve both ingredients', async () => {
  const a={rxcui:'701',name:'Synthetic A',tty:'IN'}, b={rxcui:'702',name:'Synthetic B',tty:'IN'}, combo={rxcui:'703',name:'Synthetic A / Synthetic B',tty:'MIN'}, brand={rxcui:'704',name:'Synthetic Brand',tty:'BN'};
  const fetchImpl=async url=>({ok:true,json:async()=>{
    if(url.pathname.endsWith('/rxcui.json')) return {idGroup:{rxnormId:[url.searchParams.get('name')==='Synthetic Brand'?'704':'703']}};
    if(url.pathname.endsWith('/properties.json')) return {properties:url.pathname.includes('/704/')?brand:combo};
    const types=url.searchParams.get('tty').split(' '); const entries=url.pathname.includes('/704/')?[a,b,combo]:[a,b];
    return {relatedGroup:{conceptGroup:types.map(tty=>({tty,conceptProperties:entries.filter(x=>x.tty===tty)}))}};
  }});
  const rx=createRxNormService({fetchImpl}); const branded=await rx.normalize('Synthetic Brand'), generic=await rx.normalize('Synthetic A / Synthetic B');
  for(const x of [branded,generic]) {assert.equal(x.status,'normalized'); assert.equal(x.is_combination,true); assert.deepEqual(x.ingredients.map(i=>i.rxcui).sort(),['701','702']);}
  assert.equal(branded.brand_name,'Synthetic Brand'); assert.equal(branded.route,null);
});
