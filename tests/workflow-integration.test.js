import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSafetyServer } from '../src/api/server.js';
import { createWorkflowService } from '../src/api/workflow-service.js';
import { createRxNormService } from '../src/integrations/rxnorm-service.js';
import { createDrugLabelService } from '../src/integrations/labels/service.js';

const token='synthetic-token-0123456789-abcdefghijklmnopqrstuvwxyz';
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
async function serverFor(t,service) {
  const server=createSafetyServer({token,service}); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return 'http://127.0.0.1:'+server.address().port;
}
function client(base,who=actor) {
  let id=0;
  return async text=>{
    const r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({actor:who,message:{id:String(++id),text}})});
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
  const dup=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await dup.json()).status,'invalid_input');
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
  const r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body}); assert.equal(r.status,503); assert.doesNotMatch(await r.text(),/999/);
  const text=await runStatusNode({version:1,status:'case_created',case_id:'<dose>999 mg</dose>',revision:0,reply_html:'Give 999 mg'}); assert.match(text,/response invalid/); assert.doesNotMatch(text,/999 mg/);
  const tricky=await runStatusNode({version:1,status:'assessment_unavailable',case_id:'12345678-1234-1234-1234-123456789abc',revision:0,reply_html:'Give 999 mg'}); assert.doesNotMatch(tricky,/999 mg/); assert.match(tricky,/safety hold/);
});

test('API-09 workflow graph routes all Telegram sends through restricted renderer',async()=>{
  const w=JSON.parse(await readFile(new URL('../n8n/clinova-workflow.json',import.meta.url),'utf8'));
  assert.equal(w.active,false); assert.equal(w.nodes.filter(n=>n.type==='n8n-nodes-base.telegram').length,1);
  const queue=[['Telegram Trigger',[]]];
  while(queue.length){const [node,path]=queue.shift(); assert.ok(!path.includes(node),'cycle'); const next=[...path,node];
    if(node==='Send Phase 1 Safety Hold') assert.ok(path.includes('Render Restricted Status'));
    for(const axis of Object.values(w.connections[node]||{})) for(const branch of axis) for(const edge of branch||[]) queue.push([edge.node,next]);
  }
  assert.equal(w.nodes.some(n=>/Renal Function Assessment|RxNorm Normalizer|Clinical Decision Agent|OpenFDA Label Search/.test(n.name)),false);
});

test('API-10 actual workflow snippets transport a synthetic update through HTTP boundary',async t=>{
  const {service}=deps(); const base=await serverFor(t,service);
  const code=await readFile(new URL('../n8n/build/s01_route_incoming.js',import.meta.url),'utf8');
  const wrapped=new Function('$input','$env','$getWorkflowStaticData','process','return async function(){'+code+'}');
  const update={update_id:1,message:{chat:{id:111,type:'private'},message_id:1,from:{id:111},text:'/case_new'}};
  const decoded=(await wrapped({all:()=>[{json:update}]},{PHARMACIST_TELEGRAM_IDS:'111'},()=>({}),{env:{}})())[0].json;
  assert.equal(decoded.access_denied,false); assert.equal(decoded.chat_id,decoded.telegram_user_id);
  const r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({actor:{chat_id:decoded.chat_id,user_id:decoded.telegram_user_id},message:{id:decoded.message_id,text:decoded.text}})});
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
  let r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(extra)}); assert.equal((await r.json()).status,'invalid_input');
  extra.actor={chat_id:'-777',user_id:'111'}; delete extra.medication_list_complete; delete extra.clinician_confirmed;
  r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(extra)}); assert.equal((await r.json()).status,'invalid_input');
});

test('API-13 a stalled backend handler returns a bounded unavailable response',async t=>{
  const server=createSafetyServer({token,requestTimeoutMs:10,service:{handle:()=>new Promise(()=>{})}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const r=await fetch(base+'/v1/workflow/events',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({actor,message:{id:'1',text:'/case_new'}})});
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
