import { createCaseSessions } from '../patient/case-session.js';
import { calculatePatientRenal } from '../calculations/patient-renal.js';
import { createRxNormService } from '../integrations/rxnorm-service.js';
import { createDrugLabelService } from '../integrations/labels/service.js';
import { createInteractionEngine } from '../interactions/engine.js';
import { createMedicationResearch } from '../research/medication-research.js';
import { createSafetyAssessment } from '../safety/assessment.js';
import { extractStructuredNotes, parseCaseNote, PRODUCT_FIELDS } from './structured-intake.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTOR = /^[1-9]\d{0,19}$/;
class ServiceFailure extends Error {}
const bounded = (promise, ms) => new Promise((resolve,reject) => {
  const timer=setTimeout(()=>reject(new ServiceFailure()),ms);
  Promise.resolve(promise).then(v=>{clearTimeout(timer);resolve(v);},err=>{clearTimeout(timer);reject(err);});
});
function exactObject(o, keys) { return o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k=>keys.includes(k)); }
function scope(actor) {
  if (!exactObject(actor,['chat_id','user_id']) || !ACTOR.test(actor.chat_id) || !ACTOR.test(actor.user_id) || actor.chat_id !== actor.user_id) throw new TypeError('Private authenticated actor required');
  return actor.user_id;
}
const envelope = (status, extras={}) => ({ version:1, status, ...extras });

/** Research-only service. It cannot publish or deliver a clinical recommendation.
 * Actor identity must come from a verified signed Telegram ingress. The true
 * readiness default is for isolated domain tests; deploy only the composed runtime. */
export function createWorkflowService({ allowedUsers, now=()=>Date.now(), ttlMs=1800000, timeoutMs=8000, readinessCheck=async()=>true, rxnorm, labels, interactions, extractor=extractStructuredNotes } = {}) {
  if (!Array.isArray(allowedUsers) || !allowedUsers.length || allowedUsers.some(x=>typeof x!=='string'||!ACTOR.test(x)) || typeof readinessCheck!=='function' || !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>60000) throw new TypeError('Invalid workflow service configuration');
  const allow=new Set(allowedUsers), sessions=createCaseSessions({extractor,ttlMs,now}), state=new Map();
  const rx=rxnorm || createRxNormService({timeoutMs:Math.min(timeoutMs,5000),maxAttempts:1});
  const lab=labels || createDrugLabelService({httpOptions:{timeoutMs:Math.min(timeoutMs,5000),maxAttempts:1}});
  const inter=interactions || createInteractionEngine();
  const research=createMedicationResearch({rxnorm:rx,labels:lab,interactions:inter});
  const assessment=createSafetyAssessment({research});
  const check = async p => bounded(p,timeoutMs);
  function caseFor(actor,id) {
    const s=state.get(id);
    if (!s || s.owner!==actor.user_id) throw new TypeError('Case unavailable');
    if (now()>=s.expires) { state.delete(id); throw new TypeError('Case expired'); }
    return s;
  }
  async function data(actor,id,s) {
    const rev=s.revision;
    const snapshot=await check(sessions.extract(actor,id));
    if (caseFor(actor,id)!==s || s.revision!==rev || s.pending) throw new TypeError('Case changed');
    return snapshot;
  }
  function stage(actor,id,s,message,kind,productChange=null,caseField=null) {
    const x=sessions.stageMessage(actor,id,message,s.revision);
    s.pending={token:x.confirmation_token,kind,productChange,caseField};
    return envelope('confirmation_required',{case_id:id,revision:s.revision,confirmation_token:x.confirmation_token,kind});
  }
  async function execute(input) {
    if (!exactObject(input,['actor','message']) || !exactObject(input.message,['id','text']) || typeof input.message.id!=='string' || !/^\d{1,30}$/.test(input.message.id) || typeof input.message.text!=='string' || input.message.text.length>1000) throw new TypeError('Invalid event');
    const actor=input.actor, owner=scope(actor);
    if (!allow.has(owner)) throw new TypeError('Actor not allowed');
    // The runtime probes the real database foundation. Cases remain in memory;
    // readiness is permission to use the prototype, not proof of persistence.
    try { if (await check(readinessCheck())!==true) throw new ServiceFailure(); } catch { throw new ServiceFailure(); }
    const text=input.message.text.trim();
    if (text==='/case_new') {
      const x=sessions.create(actor); state.set(x.case_id,{owner,expires:Date.parse(x.expires_at),revision:0,pending:null,reconciledRevision:null,product:{}});
      return envelope('case_created',{case_id:x.case_id,revision:0});
    }
    const match=text.match(/^\/case ([0-9a-f-]{36}) (.+)$/i);
    if (!match || !ID.test(match[1])) throw new TypeError('Invalid command');
    const id=match[1].toLowerCase(), cmd=match[2], s=caseFor(actor,id);
    if (cmd.startsWith('set ')) {
      const note=cmd.slice(4), parsed=parseCaseNote(note,input.message.id);
      const productField=PRODUCT_FIELDS[parsed.field];
      return stage(actor,id,s,{id:input.message.id,text:note},productField?'product':'observation',productField?{field:productField,value:parsed.value}:null,parsed.field);
    }
    if (cmd==='medications_reset') return stage(actor,id,s,{id:input.message.id,text:'@medications-reset'},'medications_reset');
    if (cmd==='reconcile reviewed' || cmd==='reconcile none') {
      if (s.pending) throw new TypeError('Pending change');
      const snap=await data(actor,id,s), meds=snap.patient.current_medications;
      if ((cmd==='reconcile none' && meds.length!==0) || (cmd==='reconcile reviewed' && meds.length===0) || meds.length>49) throw new TypeError('Medication list needs review');
      return stage(actor,id,s,{id:input.message.id,text:'@'+cmd},'reconciliation');
    }
    if (cmd.startsWith('confirm ')) {
      const parts=cmd.split(' ');
      if (parts.length!==3 || !ID.test(parts[1]) || !/^\d{1,8}$/.test(parts[2]) || !s.pending || s.pending.token!==parts[1] || s.revision!==Number(parts[2])) throw new TypeError('Invalid confirmation');
      const kind=s.pending.kind, productChange=s.pending.productChange, caseField=s.pending.caseField;
      const x=kind==='resolution' ? sessions.confirmResolution(actor,id,parts[1],s.revision) : sessions.confirmMessage(actor,id,parts[1],s.revision);
      s.pending=null; s.revision=x.revision; if (caseField==='target_drug') s.product={}; if (productChange) s.product[productChange.field]=productChange.value; s.reconciledRevision=kind==='reconciliation'?s.revision:null;
      return envelope('change_confirmed',{case_id:id,revision:s.revision,kind});
    }
    if (cmd.startsWith('resolve ')) {
      const p=cmd.split(' '); if (p.length!==3 || !/^[a-z_]{1,50}$/.test(p[1]) || !/^\d{1,2}$/.test(p[2]) || s.pending) throw new TypeError('Invalid resolution');
      const rev=s.revision, r=await check(sessions.stageResolution(actor,id,p[1],Number(p[2]),rev));
      if (caseFor(actor,id)!==s || s.revision!==rev || s.pending) throw new TypeError('Case changed');
      s.pending={token:r.confirmation_token,kind:'resolution'};
      return envelope('confirmation_required',{case_id:id,revision:rev,confirmation_token:r.confirmation_token,kind:'resolution'});
    }
    if (cmd==='check') {
      if (s.revision===0 && !s.pending) return envelope('case_incomplete',{case_id:id,revision:0,unresolved_count:0,medication_count:0,reconciled:false});
      if (s.pending) throw new TypeError('Pending change');
      const x=await data(actor,id,s);
      return envelope(x.conflicts.length || x.unresolved.length?'clarification_required':'case_incomplete',{case_id:id,revision:s.revision,unresolved_count:x.conflicts.length+x.unresolved.length,medication_count:x.patient.current_medications.length,reconciled:s.reconciledRevision===s.revision});
    }
    if (cmd==='assess') {
      if (s.pending || s.reconciledRevision!==s.revision) return envelope('reconciliation_required',{case_id:id,revision:s.revision});
      const x=await data(actor,id,s);
      if (x.conflicts.length || x.unresolved.length || !x.patient.target_drug) return envelope('clarification_required',{case_id:id,revision:s.revision,unresolved_count:x.conflicts.length+x.unresolved.length+(x.patient.target_drug?0:1)});
      const rev=s.revision;
      // Normalize first only to supply the complete ingredient set to the product
      // matcher; exact matching and source access remain in reusable services.
      let target;
      try { target=await check(rx.normalize(x.patient.target_drug)); } catch { throw new ServiceFailure(); }
      if (caseFor(actor,id)!==s || s.revision!==rev || s.pending) throw new TypeError('Case changed');
      if (!target || !['normalized','ambiguous','not_found','api_error'].includes(target.status)) throw new ServiceFailure();
      if (target.status==='api_error') throw new ServiceFailure();
      let criteria;
      if (target.status==='normalized' && Array.isArray(target.ingredients) && target.ingredients.length) {
        criteria={ingredients:target.ingredients.map(i=>i.name),...s.product};
        if (x.patient.requested_route) criteria.route=x.patient.requested_route;
      }
      let result;
      try { result=await check(assessment.assess({medication_list_complete:true,target_drug:x.patient.target_drug,current_medications:x.patient.current_medications, ...(x.patient.requested_route?{requested_route:x.patient.requested_route}:{}), ...(criteria?{product_criteria:criteria}:{})})); } catch { throw new ServiceFailure(); }
      if (caseFor(actor,id)!==s || s.revision!==rev || s.pending) throw new TypeError('Case changed');
      if (!result || result.status!=='assessment_unavailable' || !['identity_unresolved','research_only'].includes(result.reason)) throw new ServiceFailure();
      const unresolved=result.unresolved_medications;
      if (!Array.isArray(unresolved) || unresolved.some(m => !m || !['target','current'].includes(m.role) || (m.role==='current' && (!Number.isInteger(m.index) || m.index<0 || m.index>48)) || !['ambiguous','not_found','api_error'].includes(m.status))) throw new ServiceFailure();
      if (unresolved.some(m=>m.status==='api_error')) throw new ServiceFailure();
      return envelope(result.reason==='identity_unresolved'?'clarification_required':'assessment_unavailable',{case_id:id,revision:rev,unresolved_count:unresolved.length,unresolved_medications:unresolved});
    }
    if (cmd.startsWith('renal ')) {
      if (s.pending) throw new TypeError('Pending change');
      const p=cmd.split(' '); if (p.length!==4 || !['male','female'].includes(p[1]) || !['actual','ideal','adjusted'].includes(p[2]) || p[3]!=='confirmed') throw new TypeError('Explicit equation sex, method and confirmation required');
      if (s.revision===0) return envelope('renal_incomplete',{case_id:id,revision:0});
      const x=await data(actor,id,s);
      if (x.conflicts.length || x.unresolved.length) return envelope('clarification_required',{case_id:id,revision:s.revision,unresolved_count:x.conflicts.length+x.unresolved.length});
      const renal=calculatePatientRenal(x.patient,{equation_sex:p[1],clinician_confirmed:true,weight_policy:{method:p[2],reason:'Clinician explicitly selected in case request'}});
      // Only deterministic estimates and missing-input identifiers cross the
      // API boundary; never send arbitrary source/model text or recommendations.
      const projected = { calculation_status: renal.calculation_status, ibw_kg: renal.ibw_kg, adj_bw_kg: renal.adj_bw_kg, dosing_weight_kg: renal.dosing_weight_kg, dosing_weight_method: renal.dosing_weight_method, cockcroft_gault_crcl_ml_min: renal.cockcroft_gault_crcl_ml_min, ckd_epi_2021_egfr_ml_min_1_73m2: renal.ckd_epi_2021_egfr_ml_min_1_73m2, missing_parameters: renal.missing_parameters };
      return envelope(renal.calculation_status==='complete'?'renal_calculated':'renal_incomplete',{case_id:id,revision:s.revision,renal:projected});
    }
    throw new TypeError('Unknown command');
  }
  return Object.freeze({
    async handle(input) {
      try { return await execute(input); }
      catch (e) {
        if (e instanceof ServiceFailure) return envelope('service_unavailable');
        if (e instanceof TypeError || e?.name==='InputError' || e?.name==='ExtractionValidationError') return envelope(e.message==='Case expired'?'case_expired':'invalid_input');
        return envelope('service_unavailable');
      }
    },
  });
}
