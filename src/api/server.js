import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const validStatuses = new Set(['case_created','confirmation_required','change_confirmed','clarification_required','case_incomplete','reconciliation_required','assessment_unavailable','renal_calculated','renal_incomplete','case_expired','invalid_input','service_unavailable']);
const errorBody = status => ({version:1,status});
function validToken(actual, expected) {
  if (typeof actual!=='string' || !actual.startsWith('Bearer ')) return false;
  const a=Buffer.from(actual.slice(7)), b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missingFields = new Set(['age_years','equation_sex','weight_kg','height_cm','scr.value','scr.unit','pregnancy_status','renal_function_stability','dialysis_status','weight_policy.method','weight_policy.reason','weight_policy.selected_weight_kg','validated_ibw_method_for_height_below_152.4_cm']);
const kinds = new Set(['observation','product','medications_reset','reconciliation','resolution']);
function validResult(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.version!==1 || !validStatuses.has(r.status)) return false;
  if (Object.keys(r).some(k=>!['version','status','case_id','revision','confirmation_token','kind','unresolved_count','unresolved_medications','medication_count','reconciled','renal'].includes(k))) return false;
  const requiresCase = !['case_expired','invalid_input','service_unavailable'].includes(r.status);
  if (requiresCase && (typeof r.case_id!=='string' || !UUID.test(r.case_id) || !Number.isInteger(r.revision) || r.revision<0 || r.revision>1000000)) return false;
  if (r.case_id !== undefined && (typeof r.case_id!=='string' || !UUID.test(r.case_id))) return false;
  if (r.revision !== undefined && (!Number.isInteger(r.revision) || r.revision<0 || r.revision>1000000)) return false;
  if (r.confirmation_token !== undefined && (typeof r.confirmation_token!=='string' || !UUID.test(r.confirmation_token))) return false;
  if (r.kind !== undefined && !kinds.has(r.kind)) return false;
  if (r.status==='confirmation_required' && (!UUID.test(r.confirmation_token || '') || !kinds.has(r.kind))) return false;
  if (r.status==='change_confirmed' && !kinds.has(r.kind)) return false;
  for (const k of ['unresolved_count','medication_count']) if (r[k]!==undefined && (!Number.isInteger(r[k]) || r[k]<0 || r[k]>100)) return false;
  if (r.reconciled!==undefined && typeof r.reconciled!=='boolean') return false;
  if (r.unresolved_medications!==undefined && (!Array.isArray(r.unresolved_medications) || r.unresolved_medications.length>50 || r.unresolved_medications.some(m=>!m || typeof m!=='object' || Object.keys(m).some(k=>!['role','index','status'].includes(k)) || !['target','current'].includes(m.role) || !['ambiguous','not_found','api_error'].includes(m.status) || (m.role==='target'?m.index!==null:!Number.isInteger(m.index)||m.index<0||m.index>=49)))) return false;
  if (r.renal!==undefined) {
    const x=r.renal, nums=['ibw_kg','adj_bw_kg','dosing_weight_kg','cockcroft_gault_crcl_ml_min','ckd_epi_2021_egfr_ml_min_1_73m2'];
    if (!['renal_calculated','renal_incomplete'].includes(r.status) || !x || typeof x!=='object' || Array.isArray(x) || Object.keys(x).some(k=>!['calculation_status','dosing_weight_method','missing_parameters',...nums].includes(k)) || !['complete','incomplete','special_population','requires_confirmation'].includes(x.calculation_status) || !(x.dosing_weight_method===null || ['actual','ideal','adjusted','clinician_selected'].includes(x.dosing_weight_method)) || !Array.isArray(x.missing_parameters) || x.missing_parameters.length>30 || x.missing_parameters.some(v=>!missingFields.has(v)) || nums.some(k=>x[k]!==null && (!Number.isFinite(x[k]) || x[k]<=0))) return false;
  }
  return true;
}
async function readBody(req) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] || '')) throw new TypeError('content type');
  const declared=req.headers['content-length'];
  if (declared && /^\d+$/.test(declared) && Number(declared)>16384) { req.resume(); throw new TypeError('body too large'); }
  let bytes=0; const parts=[];
  for await (const chunk of req.iterator({destroyOnReturn:false})) { bytes+=chunk.length; if(bytes>16384) { req.resume(); throw new TypeError('body too large'); } parts.push(chunk); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new TypeError('invalid JSON'); }
}
export function createSafetyServer({ token, service, requestTimeoutMs=30000 } = {}) {
  if (typeof token!=='string' || Buffer.byteLength(token)<32 || Buffer.byteLength(token)>512 || !service || typeof service.handle!=='function' || !Number.isInteger(requestTimeoutMs) || requestTimeoutMs<1 || requestTimeoutMs>60000) throw new TypeError('Service and sufficiently long token required');
  const server=http.createServer(async (req,res) => {
    res.setHeader('Content-Type','application/json; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.setHeader('X-Content-Type-Options','nosniff');
    const send=(code,obj)=>{if (!res.headersSent) res.writeHead(code); if (!res.writableEnded) res.end(JSON.stringify(obj));};
    if (req.method==='GET' && req.url==='/health') return send(200,{status:'ok',clinical_recommendations:'disabled'});
    if (req.method!=='POST' || req.url!=='/v1/workflow/events') return send(404,errorBody('service_unavailable'));
    if (!validToken(req.headers.authorization,token)) return send(401,errorBody('service_unavailable'));
    let body;
    try { body=await readBody(req); } catch { return send(400,errorBody('invalid_input')); }
    try {
      let timer;
      const result=await Promise.race([Promise.resolve().then(()=>service.handle(body)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),requestTimeoutMs);})]).finally(()=>clearTimeout(timer));
      // Reject malformed and unexpected nested fields: no AI/source prose or
      // recommendations may be smuggled through the status API.
      if (!validResult(result)) return send(503,errorBody('service_unavailable'));
      return send(result.status==='service_unavailable'?503:result.status==='invalid_input'?400:200,result);
    } catch { return send(503,errorBody('service_unavailable')); }
  });
  server.requestTimeout=10000; server.headersTimeout=10000;
  return server;
}
