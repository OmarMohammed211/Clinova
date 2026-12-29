import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSafetyServer } from '../src/api/server.js';
import { createWorkflowService } from '../src/api/workflow-service.js';
import { createRxNormService } from '../src/integrations/rxnorm-service.js';
import { createDrugLabelService } from '../src/integrations/labels/service.js';
import http from 'node:http';
import { PUBLIC_TEST_KEY, PUBLIC_TEST_TOKEN, FIXED_NOW, signedHeaders, requestFor, testVerifier, messageIds } from './fixtures/actor-assertions.js';

const token=PUBLIC_TEST_TOKEN;
const actor={chat_id:'111',user_id:'111'};
const json = body => ({ok:true,status:200,json:async()=>body});
function fixtureRxnorm() {
  return createRxNormService({maxAttempts:1,fetchImpl:async url=>{
    const path=url.pathname;
    if (path.endsWith('/rxcui.json')) {
      const ids={'Synthetic target':['100'],'Synthetic current':['200']}[url.searchParams.get('name')] || [];
      return json({idGroup:{rxnormId:ids}});
    }
    if (path.endsWith('/approximateTerm.json')) return json({approximateGroup:{candidate:url.searchParams.get('term')==='Synthetic ambiguous'?[{rxcui:'300',score:'10'}]:[]}});
    const id=path.match(/rxcui\/(\d+)\/properties/)[1];
    return json({properties:{rxcui:id,name:({'100':'Synthetic target','200':'Synthetic current','300':'Synthetic candidate'})[id],tty:'IN'}});
  }});
}
function deps(opts={}) {
  const calls=[];
  const labels=createDrugLabelService({openFDAService:{search:async d=>{calls.push(['FDA',d]);return {source:'openFDA',status:'no_results',candidates:[],retrieved_at:'2026-01-01T00:00:00Z'};}},dailyMedService:{search:async d=>{calls.push(['DailyMed',d]);return {source:'DailyMed',status:'no_results',candidates:[],retrieved_at:'2026-01-01T00:00:00Z'};}}});
  const captured=[];
  const routedLabels={...labels,search:async (drug,options)=>{captured.push(options);return labels.search(drug,options);}};
  const service=createWorkflowService({allowedUsers:['111','222'],rxnorm:fixtureRxnorm(),labels:routedLabels,...opts});
  return {service,calls,captured};
}
const allocations=new Map();
async function serverFor(t,service,options={}) {
  const server=createSafetyServer({token,service,assertionVerifier:testVerifier(),...options}); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  allocations.set(base,messageIds());
  t.after(()=>{allocations.delete(base);return new Promise(resolve=>server.close(resolve));});
  return base;
}
function client(base,who=actor) {
  return async text=>{
    const r=await fetch(base+'/v1/workflow/events',requestFor({actor:who,message:{id:allocations.get(base)(who.user_id),text}}));
    return {http:r.status,...await r.json()};
  };
}
async function createCase(send) { const r=await send('/case_new'); assert.equal(r.status,'case_created'); return r.case_id; }
async function stageAndConfirm(send,id,text) {
  const proposed=await send(`/case ${id} ${text}`); assert.equal(proposed.status,'confirmation_required',JSON.stringify(proposed));
  const confirmed=await send(`/case ${id} confirm ${proposed.confirmation_token} ${proposed.revision}`); assert.equal(confirmed.status,'change_confirmed',JSON.stringify(confirmed)); return confirmed;
}
async function runStatusNode(payload) {
  const body=await readFile(new URL('../n8n/build/s43_restricted_status.js',import.meta.url),'utf8');
  const fn=new Function('$input','return async function(){'+body+'}');
  return (await fn({first:()=>({json:payload})})())[0].json.reply_text;
}

test('API-01 authenticated synthetic case reaches all safety services and stays on hold',async t=>{
  const {service,calls,captured}=deps(); const send=client(await serverFor(t,service)), id=await createCase(send);
  await stageAndConfirm(send,id,'set target_drug=Synthetic target');
  await stageAndConfirm(send,id,'set current_medications=Synthetic current');
  await stageAndConfirm(send,id,'set product_strength=10 mg');
  await stageAndConfirm(send,id,'set product_formulation=tablet');
  await stageAndConfirm(send,id,'set product_manufacturer=Synthetic Maker');
  assert.equal((await send(`/case ${id} assess`)).status,'reconciliation_required');
  await stageAndConfirm(send,id,'reconcile reviewed');
  const result=await send(`/case ${id} assess`);
  assert.equal(result.status,'assessment_unavailable'); assert.equal(result.unresolved_count,0);
  assert.deepEqual(calls.map(x=>x[0]),['FDA','DailyMed']);
  assert.deepEqual(captured[0].productCriteria,{ingredients:['Synthetic target'],strength:'10 mg',formulation:'tablet',manufacturer:'Synthetic Maker'});
  const text=await runStatusNode(result); assert.match(text,/Clinical safety hold/); assert.match(text,/assessment remains unavailable/); assert.doesNotMatch(text,/give|dose [0-9]/i);
});

test('API-02 all unresolved current medications are reported without label lookups',async t=>{
  const {service,calls}=deps(); const send=client(await serverFor(t,service)), id=await createCase(send);
  await stageAndConfirm(send,id,'set target_drug=Synthetic target');
  await stageAndConfirm(send,id,'set current_medications=Synthetic ambiguous');
  await stageAndConfirm(send,id,'set current_medications=Synthetic missing');
  await stageAndConfirm(send,id,'reconcile reviewed');
  const x=await send(`/case ${id} assess`); assert.equal(x.status,'clarification_required'); assert.equal(x.unresolved_count,2);
  assert.deepEqual(x.unresolved_medications.map(m=>[m.index,m.status]),[[0,'ambiguous'],[1,'not_found']]); assert.equal(calls.length,0);
  const text=await runStatusNode(x); assert.match(text,/current medication 1, current medication 2/);
});

test('API-03 invalid patient data and missing renal parameters fail closed',async t=>{
  const {service}=deps(); const send=client(await serverFor(t,service)), id=await createCase(send);
  const invalid=await send(`/case ${id} set weight_kg=-10 kg`); assert.equal(invalid.http,400); assert.equal(invalid.status,'invalid_input');
  await stageAndConfirm(send,id,'set age_years=50 years');
  const x=await send(`/case ${id} renal male actual confirmed`); assert.equal(x.status,'renal_incomplete');
  assert.ok(x.renal.missing_parameters.includes('weight_kg')); assert.ok(x.renal.missing_parameters.includes('scr.value')); assert.equal(x.renal.cockcroft_gault_crcl_ml_min,null);
  assert.match(await runStatusNode(x),/unavailable or incomplete/);
});

test('API-04 confirmed renal requests use reusable calculation and withhold values in Telegram',async t=>{
  const {service}=deps(); const send=client(await serverFor(t,service)), id=await createCase(send);
  for (const note of ['age_years=50 years','weight_kg=70 kg','height_cm=170 cm','scr=1 mg/dL','pregnancy_status=not pregnant','renal_function_stability=stable','dialysis_status=no dialysis']) await stageAndConfirm(send,id,'set '+note);
  const unconfirmed=await send(`/case ${id} renal male actual`); assert.equal(unconfirmed.status,'invalid_input');
  const x=await send(`/case ${id} renal male actual confirmed`);
  assert.equal(x.status,'renal_calculated'); assert.equal(x.renal.cockcroft_gault_crcl_ml_min,87.5); assert.equal(x.renal.ckd_epi_2021_egfr_ml_min_1_73m2,91.7);
  const text=await runStatusNode(x); assert.match(text,/withheld/); assert.doesNotMatch(text,/87\.5|91\.7/);
});

test('API-05 follow-ups, confirmed corrections and medication reset remain case-scoped',async t=>{
  const {service}=deps(); const send=client(await serverFor(t,service)), id=await createCase(send);
  await stageAndConfirm(send,id,'set weight_kg=70 kg'); await stageAndConfirm(send,id,'set weight_kg=80 kg');
  assert.equal((await send(`/case ${id} check`)).status,'clarification_required');
  const change=await send(`/case ${id} resolve weight_kg 1`); assert.equal(change.status,'confirmation_required');
  assert.equal((await send(`/case ${id} confirm ${change.confirmation_token} 0`)).status,'invalid_input');
  assert.equal((await send(`/case ${id} confirm ${change.confirmation_token} ${change.revision}`)).status,'change_confirmed');
  assert.equal((await send(`/case ${id} check`)).status,'case_incomplete');
  await stageAndConfirm(send,id,'set current_medications=Synthetic current'); await stageAndConfirm(send,id,'reconcile reviewed');
  await stageAndConfirm(send,id,'medications_reset'); const x=await send(`/case ${id} check`); assert.equal(x.medication_count,0); assert.equal(x.reconciled,false);
  await stageAndConfirm(send,id,'reconcile none'); assert.equal((await send(`/case ${id} check`)).reconciled,true);
});

test('API-06 case expiry and cross-user/cross-case reuse are rejected',async t=>{
  let now=1000; const {service}=deps({ttlMs:100,now:()=>now}); const base=await serverFor(t,service), one=client(base), two=client(base,{chat_id:'222',user_id:'222'});
  const id=await createCase(one); assert.equal((await two(`/case ${id} check`)).status,'invalid_input');
  const second=await createCase(one); await stageAndConfirm(one,id,'set weight_kg=70 kg');
  // Explicit duplicate message IDs cannot be reassigned to another case.
  const payload={actor,message:{id:'3',text:`/case ${second} set weight_kg=80 kg`}};
  const dup=await fetch(base+'/v1/workflow/events',requestFor(payload));
  assert.equal(dup.status,401); assert.equal((await dup.json()).status,'service_unavailable');
  now=1100; assert.equal((await one(`/case ${id} check`)).status,'case_expired');
});

test('API-07 provider timeouts and simulated database dependency failures return unavailable',async t=>{
  const badDb=deps({readinessCheck:async()=>{throw new Error('synthetic database failure');}}); const a=client(await serverFor(t,badDb.service));
  const db=await a('/case_new'); assert.equal(db.status,'service_unavailable'); assert.equal(db.http,503);
  const rx={normalize:async()=>new Promise(()=>{}),normalizeMedicationList:async()=>{throw new Error('must not reach');}};
  const timed=deps({rxnorm:rx,timeoutMs:10}); const b=client(await serverFor(t,timed.service)), id=await createCase(b);
  await stageAndConfirm(b,id,'set target_drug=Synthetic target'); await stageAndConfirm(b,id,'reconcile none');
  const result=await b(`/case ${id} assess`); assert.equal(result.http,503); assert.equal(result.status,'service_unavailable');
});

test('API-08 malformed service responses and attempts to bypass authentication fail closed',async t=>{
  const base=await serverFor(t,{handle:async()=>({version:1,status:'assessment_unavailable',reply_html:'Give 999 mg'})});
  const body=JSON.stringify({actor,message:{id:'1',text:'/case_new'}});
  const unauth=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{'content-type':'application/json'},body}); assert.equal(unauth.status,401);
  const r=await fetch(base+'/v1/workflow/events',requestFor(JSON.parse(body))); assert.equal(r.status,503); assert.doesNotMatch(await r.text(),/999/);
  const text=await runStatusNode({version:1,status:'case_created',case_id:'<dose>999 mg</dose>',revision:0,reply_html:'Give 999 mg'}); assert.match(text,/response invalid/); assert.doesNotMatch(text,/999 mg/);
  const tricky=await runStatusNode({version:1,status:'assessment_unavailable',case_id:'12345678-1234-1234-1234-123456789abc',revision:0,reply_html:'Give 999 mg'}); assert.doesNotMatch(tricky,/999 mg/); assert.match(tricky,/safety hold/);
});

test('API-09 workflow graph routes all Telegram sends through restricted renderer',async()=>{
  const w=JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json',import.meta.url),'utf8'));
  assert.equal(w.active,false); assert.equal(w.nodes.filter(n=>n.type==='n8n-nodes-base.telegram').length,1);
  const queue=[['Telegram Trigger',[]]];
  while(queue.length){const [node,path]=queue.shift(); assert.ok(!path.includes(node),'cycle'); const next=[...path,node];
    if(node==='Send Phase 1 Safety Hold') assert.ok(path.includes('Render Restricted Status'));
    if(node==='Call Phase 1 Safety API') { assert.ok(path.includes('Sign Actor Assertion')); assert.ok(path.indexOf('Private Authorized Message?')<path.indexOf('Sign Actor Assertion')); }
    for(const axis of Object.values(w.connections[node]||{})) for(const branch of axis) for(const edge of branch||[]) queue.push([edge.node,next]);
  }
  assert.equal(w.nodes.some(n=>/Renal Function Assessment|RxNorm Normalizer|Clinical Decision Agent|OpenFDA Label Search/.test(n.name)),false);
});

test('API-10 actual decoder/render snippets and test-simulated HMAC transport a signed update (not Cloud Crypto)',async t=>{
  const {service}=deps(); const base=await serverFor(t,service);
  const code=await readFile(new URL('../n8n/build/s01_route_incoming.js',import.meta.url),'utf8');
  const wrapped=new Function('$input','$env','$getWorkflowStaticData','process','Date','return async function(){'+code+'}');
  const update={update_id:1,message:{chat:{id:111,type:'private'},message_id:1,from:{id:111},text:'/case_new'}};
  class FixedDate extends Date { static now(){return FIXED_NOW;} }
  const decoded=(await wrapped({all:()=>[{json:update}]},{PHARMACIST_TELEGRAM_IDS:'111'},()=>({}),{env:{}},FixedDate)())[0].json;
  assert.equal(decoded.access_denied,false); assert.equal(decoded.chat_id,decoded.telegram_user_id);
  assert.equal(decoded.actor_assertion_ready,true);
  // The test helper simulates HMAC; it does not execute the n8n Crypto node.
  const r=await fetch(base+'/v1/workflow/events',requestFor({actor:{chat_id:decoded.chat_id,user_id:decoded.telegram_user_id},message:{id:decoded.message_id,text:decoded.text}},{timestamp:decoded.assertion_timestamp}));
  const body=await r.json(); assert.equal(body.status,'case_created'); const reply=await runStatusNode(body);
  assert.match(reply,/Synthetic case created/); assert.match(reply,/Clinical safety hold/);
});

test('API-11 two cases for one user retain distinct confirmed renal inputs',async t=>{
  const {service}=deps(); const send=client(await serverFor(t,service)), a=await createCase(send), b=await createCase(send);
  for (const id of [a,b]) for (const note of ['age_years=50 years',`weight_kg=${id===a?70:80} kg`,'height_cm=170 cm','scr=1 mg/dL','pregnancy_status=not pregnant','renal_function_stability=stable','dialysis_status=no dialysis']) await stageAndConfirm(send,id,'set '+note);
  const one=await send(`/case ${a} renal male actual confirmed`), two=await send(`/case ${b} renal male actual confirmed`);
  assert.equal(one.renal.cockcroft_gault_crcl_ml_min,87.5); assert.equal(two.renal.cockcroft_gault_crcl_ml_min,100);
});

test('API-12 forged confirmation, group context and extra bypass fields are rejected',async t=>{
  const {service}=deps(); const base=await serverFor(t,service), send=client(base), id=await createCase(send);
  const p=await send(`/case ${id} set target_drug=Synthetic target`); assert.equal(p.status,'confirmation_required');
  assert.equal((await send(`/case ${id} confirm 12345678-1234-1234-1234-123456789abc ${p.revision}`)).status,'invalid_input');
  const extra={actor,message:{id:'999',text:`/case ${id} assess`},medication_list_complete:true,clinician_confirmed:true};
  let r=await fetch(base+'/v1/workflow/events',requestFor(extra)); assert.equal((await r.json()).status,'invalid_input');
  extra.actor={chat_id:'-777',user_id:'111'}; delete extra.medication_list_complete; delete extra.clinician_confirmed;
  r=await fetch(base+'/v1/workflow/events',requestFor(extra)); assert.equal(r.status,401); assert.equal((await r.json()).status,'service_unavailable');
  extra.actor={chat_id:'222',user_id:'111'};
  r=await fetch(base+'/v1/workflow/events',requestFor(extra)); assert.equal(r.status,400); assert.equal((await r.json()).status,'invalid_input');
});

test('API-13 a stalled backend handler returns a bounded unavailable response',async t=>{
  const server=createSafetyServer({token,assertionVerifier:testVerifier(),requestTimeoutMs:10,service:{handle:()=>new Promise(()=>{})}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const r=await fetch(base+'/v1/workflow/events',requestFor({actor,message:{id:'1',text:'/case_new'}}));
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{version:1,status:'service_unavailable'});
});

test('API-14 malformed and oversized bodies get bounded structured errors',async t=>{
  const {service}=deps(), base=await serverFor(t,service), headers={authorization:'Bearer '+token,'content-type':'application/json'};
  for (const body of ['{bad','x'.repeat(17000)]) {
    const r=await fetch(base+'/v1/workflow/events',{method:'POST',headers,body});
    assert.equal(r.status,400); assert.deepEqual(await r.json(),{version:1,status:'invalid_input'});
  }
});

test('API-15 malformed source adapter response remains unavailable, not a clinical finding',async t=>{
  const labels=createDrugLabelService({openFDAService:{search:async()=>({status:'available',candidates:null})},dailyMedService:{search:async()=>({source:'DailyMed',status:'no_results',candidates:[]})}});
  const service=createWorkflowService({allowedUsers:['111'],rxnorm:fixtureRxnorm(),labels});
  const send=client(await serverFor(t,service)), id=await createCase(send);
  await stageAndConfirm(send,id,'set target_drug=Synthetic target');await stageAndConfirm(send,id,'reconcile none');
  const x=await send(`/case ${id} assess`);assert.equal(x.http,503);assert.equal(x.status,'service_unavailable');
});

test('API-16 a case changed during lookup blocks stale assessment before source calls',async t=>{
  let begin,release; const started=new Promise(r=>{begin=r;}), gate=new Promise(r=>{release=r;}); const baseRx=fixtureRxnorm();
  const rxnorm={normalize:async name=>{begin();await gate;return baseRx.normalize(name);},normalizeMedicationList:baseRx.normalizeMedicationList};
  const {service,calls}=deps({rxnorm}); const send=client(await serverFor(t,service)), id=await createCase(send);
  await stageAndConfirm(send,id,'set target_drug=Synthetic target');await stageAndConfirm(send,id,'reconcile none');
  const inflight=send(`/case ${id} assess`);await started;
  const pending=await send(`/case ${id} set weight_kg=70 kg`);assert.equal(pending.status,'confirmation_required');
  release();const old=await inflight;assert.equal(old.status,'invalid_input');assert.equal(calls.length,0);
});

test('API-17 nested unsupported recommendations are rejected by the response boundary',async t=>{
  const service={handle:async()=>({version:1,status:'renal_calculated',case_id:'12345678-1234-1234-1234-123456789abc',revision:2,renal:{calculation_status:'complete',ibw_kg:65.9,adj_bw_kg:67.6,dosing_weight_kg:70,dosing_weight_method:'actual',cockcroft_gault_crcl_ml_min:87.5,ckd_epi_2021_egfr_ml_min_1_73m2:91.7,missing_parameters:[],recommendation:'Give 999 mg'}})};
  const send=client(await serverFor(t,service));const x=await send('/case_new');assert.equal(x.http,503);assert.equal(x.status,'service_unavailable');assert.doesNotMatch(JSON.stringify(x),/999 mg/);
});

test('API-18 changing a target clears prior product details and route',async t=>{
  const {service,captured}=deps(); const send=client(await serverFor(t,service)),id=await createCase(send);
  await stageAndConfirm(send,id,'set target_drug=Synthetic target');
  await stageAndConfirm(send,id,'set requested_route=IV');await stageAndConfirm(send,id,'set product_manufacturer=Synthetic Maker');await stageAndConfirm(send,id,'set product_strength=10 mg');
  await stageAndConfirm(send,id,'set target_drug=Synthetic current');await stageAndConfirm(send,id,'resolve target_drug 1');await stageAndConfirm(send,id,'reconcile none');
  const x=await send(`/case ${id} assess`);assert.equal(x.status,'assessment_unavailable');assert.deepEqual(captured[0].productCriteria,{ingredients:['Synthetic current']});assert.equal(captured[0].requestedRoute,null);
});

test('API-19 exported IF v2 filter admits only authorized private text messages',async()=>{
  const w=JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json',import.meta.url),'utf8'));
  const gate=w.nodes.find(n=>n.name==='Private Authorized Message?'), filter=gate.parameters.conditions;
  // An array at this level is not a filter value in n8n and can route every
  // item to the true branch. Unary operators must skip right-value validation.
  assert.ok(filter && !Array.isArray(filter) && Array.isArray(filter.conditions));
  assert.equal(filter.conditions.length,1);
  assert.equal(filter.options.typeValidation,'strict');
  const condition=filter.conditions[0];
  assert.equal(condition.operator.type,'boolean');assert.equal(condition.operator.operation,'true');assert.equal(condition.operator.singleValue,true);
  const expression=condition.leftValue.match(/^=\{\{([\s\S]*)\}\}$/);assert.ok(expression);
  const evaluate=new Function('$json','return ('+expression[1]+');');
  const decodeCode=w.nodes.find(n=>n.name==='Decode Incoming Update').parameters.jsCode;
  const decode=new Function('$input','$env','$getWorkflowStaticData','process','$vars','return async function(){'+decodeCode+'}');
  const blocked=new Proxy({},{get(){throw new Error('Environment access is blocked');}});
  const scenarios=[
    {name:'authorized private text',user:111,allowed:true},
    {name:'denied sender',user:222,allowed:false},
    {name:'group chat',user:111,chat:-777,chatType:'group',allowed:false},
    {name:'chat/user mismatch',user:111,chat:222,allowed:false},
    {name:'voice message',user:111,extra:{voice:{file_id:'synthetic-voice'}},allowed:false},
    {name:'callback',callback:true,allowed:false},
    {name:'invalid sender',user:0,allowed:false},
    {name:'missing allowlist',user:111,env:{},allowed:false},
    {name:'Cloud pharmacist allowlist',user:111,env:{},vars:{PHARMACIST_TELEGRAM_IDS:'111'},allowed:true},
    {name:'Cloud query-only allowlist',user:111,env:{},vars:{CLINOVA_QUERY_TELEGRAM_IDS:'111'},allowed:true},
    {name:'Cloud unlisted sender',user:222,env:{},vars:{PHARMACIST_TELEGRAM_IDS:'111'},allowed:false},
    {name:'Cloud non-string configuration',user:111,env:{},vars:{PHARMACIST_TELEGRAM_IDS:['111']},allowed:false},
    {name:'Cloud blocked env and process',user:111,env:blocked,process:blocked,vars:{PHARMACIST_TELEGRAM_IDS:'111'},allowed:true},
    {name:'Cloud blocked env without variables',user:111,env:blocked,process:blocked,allowed:false},
    {name:'Cloud all configuration access blocked',user:111,env:blocked,process:blocked,vars:blocked,allowed:false},
    {name:'explicit empty environment overrides Cloud list',user:111,env:{PHARMACIST_TELEGRAM_IDS:''},vars:{PHARMACIST_TELEGRAM_IDS:'111'},allowed:false},
    {name:'environment list takes precedence',user:222,env:{PHARMACIST_TELEGRAM_IDS:'111'},vars:{PHARMACIST_TELEGRAM_IDS:'222'},allowed:false},
  ];
  for(const [index,scenario] of scenarios.entries()) {
    const message={message_id:index+1,from:{id:scenario.user},chat:{id:scenario.chat??scenario.user,type:scenario.chatType??'private'},text:'/case_new',...scenario.extra};
    const update=scenario.callback?{callback_query:{id:'synthetic-callback',from:{id:111},message:{message_id:1,chat:{id:111,type:'private'}},data:'synthetic'}}:{update_id:index+1,message};
    const items=await decode({all:()=>[{json:update}]},scenario.env??{PHARMACIST_TELEGRAM_IDS:'111'},()=>({}),scenario.process??{env:{}},scenario.vars??{})();
    assert.equal(items.length,1,scenario.name);
    const passes=evaluate(items[0].json);assert.equal(typeof passes,'boolean');assert.equal(passes,scenario.allowed,scenario.name);
    const destinations=w.connections[gate.name].main[passes?0:1].map(edge=>edge.node);
    assert.equal(destinations.includes('Sign Actor Assertion'),scenario.allowed,scenario.name);
    if(!scenario.allowed) assert.deepEqual(destinations,['Render Restricted Status'],scenario.name);
  }
});

test('API-S1-01 Bearer precedes verification, verification precedes service; no unsigned construction',async t=>{
  let verified=0,handled=0;
  const real=testVerifier(), service={handle:async()=>{handled++;return {version:1,status:'case_incomplete',case_id:'12345678-1234-1234-1234-123456789abc',revision:0};}};
  assert.throws(()=>createSafetyServer({token,service}),/verifier required/);
  const base=await serverFor(t,service,{assertionVerifier:{verify:(...args)=>{verified++;return real.verify(...args);}}});
  const payload={actor,message:{id:'100',text:'/case_new'}}, options=requestFor(payload);
  for(const authorization of [undefined,'Bearer wrong']) {
    const headers={...options.headers}; if(authorization) headers.authorization=authorization; else delete headers.authorization;
    const r=await fetch(base+'/v1/workflow/events',{...options,headers});assert.equal(r.status,401);
  }
  assert.equal(verified,0);assert.equal(handled,0);
  const missing=await fetch(base+'/v1/workflow/events',{...options,headers:{authorization:'Bearer '+token,'content-type':'application/json'}});
  assert.equal(missing.status,401);assert.equal(verified,1);assert.equal(handled,0);
  const valid=await fetch(base+'/v1/workflow/events',options);assert.equal(valid.status,200);assert.equal(handled,1);
  const unrelated=await fetch(base+'/not-a-route');assert.equal(unrelated.status,404);assert.equal(verified,2);
});

test('API-S1-02 tampered text/actor/time, duplicate raw headers and invalid UTF-8 never reach service',async t=>{
  let handled=0,verified=0;
  const real=testVerifier();
  const base=await serverFor(t,{handle:async()=>{handled++;return {version:1,status:'invalid_input'};}},{assertionVerifier:{verify:(...args)=>{verified++;return real.verify(...args);}}});
  const body={actor,message:{id:'1',text:'/case_new'}}, options=requestFor(body);
  const mutations=[
    {...options,body:JSON.stringify({...body,message:{...body.message,text:'/changed'}})},
    {...options,body:JSON.stringify({...body,actor:{chat_id:'222',user_id:'222'}})},
    {...options,headers:{...options.headers,'x-clinova-actor-timestamp':'1'}},
    {...options,headers:{...options.headers,'x-clinova-actor-user':'111,111'}},
  ];
  for(const request of mutations){const r=await fetch(base+'/v1/workflow/events',request);assert.equal(r.status,401);assert.deepEqual(await r.json(),{version:1,status:'service_unavailable'});}
  const before=verified;
  const headers=Object.entries(options.headers).flat(); headers.push('X-CLINOVA-ACTOR-USER','111','Host',new URL(base).host,'Content-Length',String(Buffer.byteLength(options.body)),'Connection','close');
  const duplicate=await new Promise((resolve,reject)=>{
    const req=http.request(base+'/v1/workflow/events',{method:'POST',headers},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,text:Buffer.concat(chunks).toString()}));});
    req.on('error',reject);req.end(options.body);
  });
  assert.equal(duplicate.status,401);assert.equal(verified,before,'adapter rejects duplicates before verifier');
  const invalid=Buffer.concat([Buffer.from('{"actor":{},"message":{"text":"'),Buffer.from([0xc3,0x28]),Buffer.from('"}}')]);
  const bad=await fetch(base+'/v1/workflow/events',{...options,body:invalid});assert.equal(bad.status,400);
  assert.deepEqual(await bad.json(),{version:1,status:'invalid_input'});assert.equal(verified,before);assert.equal(handled,0);
});

test('API-S1-03 concurrent copies consume once; capacity does not evict and errors do not free keys',async t=>{
  let calls=0;
  const base=await serverFor(t,{handle:async()=>{calls++;return {version:1,status:'service_unavailable'};}},{assertionVerifier:testVerifier({maxEntries:1})});
  const options=requestFor({actor,message:{id:'1',text:'/case_new'}});
  const responses=await Promise.all([fetch(base+'/v1/workflow/events',options),fetch(base+'/v1/workflow/events',options)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[401,503]);
  for(const r of responses) assert.deepEqual(await r.json(),{version:1,status:'service_unavailable'});
  assert.equal(calls,1);
  const full=await fetch(base+'/v1/workflow/events',requestFor({actor,message:{id:'2',text:'/case_new'}}));assert.equal(full.status,503);
  const replay=await fetch(base+'/v1/workflow/events',options);assert.equal(replay.status,401);assert.equal(calls,1);
});

test('API-S1-04 non-true/rejected/stalled readiness blocks mutation; restoration requires a fresh ID',async t=>{
  let mode=true;
  const {service}=deps({timeoutMs:25,readinessCheck:async()=>{if(mode==='reject')throw new Error('synthetic private DB marker');if(mode==='hang')return new Promise(()=>{});return mode;}});
  const base=await serverFor(t,service), send=client(base), id=await createCase(send);
  let sequence=900;
  for(const value of [false,undefined,'true','reject','hang']){
    mode=value;
    const options=requestFor({actor,message:{id:String(sequence++),text:`/case ${id} set weight_kg=80 kg`}});
    const blocked=await fetch(base+'/v1/workflow/events',options);assert.equal(blocked.status,503);
    assert.deepEqual(await blocked.json(),{version:1,status:'service_unavailable'});
    mode=true;
    const consumed=await fetch(base+'/v1/workflow/events',options);assert.equal(consumed.status,401);
    const current=await send(`/case ${id} check`);assert.equal(current.status,'case_incomplete');assert.equal(current.revision,0);
  }
  await stageAndConfirm(send,id,'set weight_kg=70 kg');
});

test('API-S1-05 authenticated readiness is non-queuing, capped at two; liveness never touches DB',async t=>{
  let calls=0, entered, thirdEntered;const both=new Promise(resolve=>{entered=resolve;});const third=new Promise(resolve=>{thirdEntered=resolve;});const releases=[];
  const base=await serverFor(t,{handle:async()=>({version:1,status:'invalid_input'})},{readinessTimeoutMs:1000,readinessCheck:()=>{
    calls++;if(calls===2)entered();if(calls===3)thirdEntered();return new Promise(resolve=>releases.push(resolve));
  }});
  const probe=()=>fetch(base+'/ready',{headers:{authorization:'Bearer '+token}});
  assert.equal((await fetch(base+'/ready')).status,401);assert.equal(calls,0);
  const one=probe(),two=probe();await both;
  const overflow=await Promise.all(Array.from({length:10},probe));
  for(const r of overflow){assert.equal(r.status,503);assert.deepEqual(await r.json(),{version:1,status:'service_unavailable'});}
  assert.equal(calls,2,'overflow requests never queue or acquire');
  const live=await fetch(base+'/health');assert.equal(live.status,200);assert.deepEqual(await live.json(),{status:'ok',clinical_recommendations:'disabled'});assert.equal(calls,2);
  releases.forEach(resolve=>resolve(true));
  for(const response of await Promise.all([one,two])) {assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:'ok',clinical_recommendations:'disabled'});}
  const next=probe();await third;
  releases[2](false);assert.equal((await next).status,503);assert.equal(calls,3,'success was not cached');
});

test('API-S1-06 missing/nontrue hooks fail closed; hung timed-out probes retain admission slots',async t=>{
  const service={handle:async()=>({version:1,status:'invalid_input'})};
  for(const readinessCheck of [undefined,async()=>false,async()=>undefined,async()=>{throw new Error('private-marker');}]){
    const base=await serverFor(t,service,{readinessCheck});
    const r=await fetch(base+'/ready',{headers:{authorization:'Bearer '+token}});assert.equal(r.status,503);assert.deepEqual(await r.json(),{version:1,status:'service_unavailable'});
  }
  let calls=0;
  const base=await serverFor(t,service,{readinessTimeoutMs:25,readinessCheck:()=>{calls++;return new Promise(()=>{});}});
  const probe=()=>fetch(base+'/ready',{headers:{authorization:'Bearer '+token}});
  const first=await Promise.all([probe(),probe()]);assert.deepEqual(first.map(r=>r.status),[503,503]);
  for(const r of first) await r.arrayBuffer();
  for(let i=0;i<5;i++){const r=await probe();assert.equal(r.status,503);await r.arrayBuffer();}
  assert.equal(calls,2);
});

test('API-S1-07 errors/logs disclose no signature, token, key, reason code or body',async t=>{
  let logCalls=0;
  for(const name of ['log','error','warn']) t.mock.method(console,name,()=>{logCalls++;});
  const body={actor,message:{id:'1',text:'private synthetic message marker'}};
  const options=requestFor(body), signature=options.headers['x-clinova-actor-signature'];
  const base=await serverFor(t,{handle:async()=>{throw new Error(PUBLIC_TEST_KEY+' '+signature+' Bearer '+token);}});
  for(const request of [options,{...options,headers:{...options.headers,'x-clinova-actor-signature':'f'.repeat(64)}}]){
    const response=await fetch(base+'/v1/workflow/events',request),text=await response.text();
    for(const value of [PUBLIC_TEST_KEY,token,signature,body.message.text,'assertion_invalid'])assert.equal(text.includes(value),false,'generic public response');
    assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  }
  assert.equal(logCalls,0);
});

test('API-S1-08 domain confirmation replay remains distinct from assertion replay',async t=>{
  const {service}=deps(),base=await serverFor(t,service),send=client(base),id=await createCase(send);
  const proposal=await send(`/case ${id} set weight_kg=70 kg`),command=`/case ${id} confirm ${proposal.confirmation_token} ${proposal.revision}`;
  assert.equal((await send(command)).status,'change_confirmed');
  // client() shares a server/actor ID allocator even when recreated.
  const retry=await client(base)(command);assert.equal(retry.http,400);assert.equal(retry.status,'invalid_input');
});


test('API-S1-09 a correctly signed actor outside the API allowlist is refused before readiness or case work',async t=>{
  const signedCaseNew=async allowedUsers=>{
    let readiness=0,cases=0;
    const {service}=deps({allowedUsers,readinessCheck:async()=>{readiness++;return true;}});
    const base=await serverFor(t,{handle:async body=>{const result=await service.handle(body);if(result.status==='case_created')cases++;return result;}});
    const {http,status}=await client(base,{chat_id:'333',user_id:'333'})('/case_new');
    return {http,status,readiness,cases};
  };
  assert.deepEqual(await signedCaseNew(['111']),{http:400,status:'invalid_input',readiness:0,cases:0});
  // Control: the same signed request succeeds once listed, so only the allowlist refused it.
  assert.deepEqual(await signedCaseNew(['111','333']),{http:200,status:'case_created',readiness:1,cases:1});
});
