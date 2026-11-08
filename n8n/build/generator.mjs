// Generate only the inactive Phase 1 safety workflow. Clinical logic resides in
// the backend. Legacy snippets remain in this directory for historical tests
// but are not embedded or connected in the generated workflow.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ACTOR_CREDENTIAL_PLACEHOLDER = Object.freeze({ id: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL_ID', name: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL' });
export const ASSERTION_HEADERS = Object.freeze([
  {name:'X-Clinova-Actor-User',value:'={{ $json.telegram_user_id }}'},
  {name:'X-Clinova-Actor-Chat',value:'={{ $json.chat_id }}'},
  {name:'X-Clinova-Actor-Message',value:'={{ $json.message_id }}'},
  {name:'X-Clinova-Actor-Timestamp',value:'={{ $json.assertion_timestamp }}'},
  {name:'X-Clinova-Actor-Signature',value:'={{ $json.actor_signature }}'},
].map(Object.freeze));
const gateExpression = "={{ $json.actor_assertion_ready === true && $json.update_kind === 'message' && $json.access_denied === false && $json.chat_id === $json.telegram_user_id && !$json.has_voice }}";
const signerParameters = Object.freeze({action:'hmac',type:'SHA256',binaryData:false,encoding:'hex',value:'={{ $json.actor_canonical }}',dataPropertyName:'actor_signature'});

export function createWorkflow() {
const code = name => readFileSync(new URL(name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const telegramCred = { telegramApi: { id:'REPLACE_ME_TELEGRAM_CREDENTIAL',name:'Clinova Telegram Bot (select your credential)' } };
const nodes = [
  {id:'cc3dd71e-0922-4fa8-a19a-ec1198e06db3',name:'Telegram Trigger',type:'n8n-nodes-base.telegramTrigger',typeVersion:1.1,position:[0,200],parameters:{updates:['message'],additionalFields:{}},webhookId:'clinova-telegram-main',credentials:telegramCred},
  {id:'6b6713e6-32bf-4446-a402-f45ef55e4060',name:'Decode Incoming Update',type:'n8n-nodes-base.code',typeVersion:2,position:[220,200],parameters:{mode:'runOnceForAllItems',jsCode:code('s01_route_incoming.js')}},
  {id:'1026e173-4a1f-4da3-a18e-77619c631074',name:'Private Authorized Message?',type:'n8n-nodes-base.if',typeVersion:2.2,position:[440,200],parameters:{conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},conditions:[{id:'0a3db608-572f-4209-bdc2-f9d4725ce219',leftValue:gateExpression,rightValue:'',operator:{type:'boolean',operation:'true',singleValue:true}}],combinator:'and'},options:{}}},
  {id:'72a05e63-fbe6-425d-a9ee-71c513e34986',name:'Sign Actor Assertion',type:'n8n-nodes-base.crypto',typeVersion:2,position:[660,100],parameters:{...signerParameters},credentials:{crypto:{...ACTOR_CREDENTIAL_PLACEHOLDER}},onError:'stopWorkflow',retryOnFail:false},
  {id:'24720361-cad5-4a2a-a38f-2de37968c1f2',name:'Call Phase 1 Safety API',type:'n8n-nodes-base.httpRequest',typeVersion:4.2,position:[880,100],parameters:{method:'POST',url:"={{ $env.CLINOVA_SAFETY_API_URL + '/v1/workflow/events' }}",sendHeaders:true,headerParameters:{parameters:[{name:'Authorization',value:"={{ 'Bearer ' + $env.CLINOVA_SAFETY_API_TOKEN }}"},...ASSERTION_HEADERS.map(header=>({...header}))]},sendBody:true,contentType:'json',specifyBody:'json',jsonBody:"={{ JSON.stringify({ actor: { chat_id: $json.chat_id, user_id: $json.telegram_user_id }, message: { id: $json.message_id, text: $json.text } }) }}",options:{timeout:35000,response:{response:{responseFormat:'json',neverError:true}}}},onError:'continueRegularOutput',retryOnFail:false},
  {id:'a2b49359-d655-4e92-9595-8974a3027289',name:'Render Restricted Status',type:'n8n-nodes-base.code',typeVersion:2,position:[1100,200],parameters:{mode:'runOnceForAllItems',jsCode:code('s43_restricted_status.js')}},
  {id:'37f08bde-a9f4-43ba-a993-991677fbe5ac',name:'Send Phase 1 Safety Hold',type:'n8n-nodes-base.telegram',typeVersion:1.2,position:[1320,200],parameters:{chatId:"={{ $('Decode Incoming Update').first().json.chat_id }}",additionalFields:{appendAttribution:false},replyMarkup:'none',text:'={{ $json.reply_text }}'},onError:'continueRegularOutput',credentials:telegramCred},
];
const edge = node => ({node,type:'main',index:0});
const connections={
  'Telegram Trigger':{main:[[edge('Decode Incoming Update')]]},
  'Decode Incoming Update':{main:[[edge('Private Authorized Message?')]]},
  'Private Authorized Message?':{main:[[edge('Sign Actor Assertion')],[edge('Render Restricted Status')]]},
  'Sign Actor Assertion':{main:[[edge('Call Phase 1 Safety API')]]},
  'Call Phase 1 Safety API':{main:[[edge('Render Restricted Status')]]},
  'Render Restricted Status':{main:[[edge('Send Phase 1 Safety Hold')]]},
  'Send Phase 1 Safety Hold':{main:[]},
};
// Both manual/progress settings were reported supported in the Cloud 2.45.7 preflight.
return {name:'Clinova Phase 1 Safety Hold',nodes,connections,settings:{executionOrder:'v1',saveDataSuccessExecution:'none',saveDataErrorExecution:'none',saveManualExecutions:false,saveExecutionProgress:false},pinData:{},meta:{description:'Inactive synthetic-only signed ingress and database foundation; cases remain in memory, clinical recommendations disabled.'},active:false,tags:[{name:'clinova'}]};
}

export function validateWorkflow(workflow, { cloud = false } = {}) {
  const failures = [];
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const expected = createWorkflow();
  if (!Array.isArray(workflow?.nodes) || workflow.nodes.length !== 7) return ['seven-node-graph'];
  const names = new Set(workflow.nodes.map(node=>node.name));
  if (names.size !== 7 || new Set(workflow.nodes.map(node=>node.id)).size !== 7 || expected.nodes.some(node=>!names.has(node.name))) return ['node-identities'];
  const node = name => workflow.nodes.find(item=>item.name===name);
  if (!same(workflow.connections,expected.connections)) failures.push('signed-route-edges');
  if (workflow.nodes.some(item=>!expected.nodes.some(other=>other.name===item.name&&other.type===item.type&&other.typeVersion===item.typeVersion))) failures.push('node-types');
  if (!same(node('Private Authorized Message?').parameters,expected.nodes[2].parameters)) failures.push('private-signing-gate');
  const signer = node('Sign Actor Assertion'), http = node('Call Phase 1 Safety API');
  if (!same(signer.parameters,signerParameters) || signer.onError!=='stopWorkflow' || signer.continueOnFail || signer.retryOnFail!==false || signer.alwaysOutputData) failures.push('signer-stop-policy');
  if (!same(Object.keys(signer.credentials??{}),['crypto'])) failures.push('signer-credential');
  for (const item of workflow.nodes) {
    if (item.disabled || item.executeOnce) failures.push('enabled-route');
    for (const ref of Object.values(item.credentials??{})) {
      if (!ref || !same(Object.keys(ref).sort(),['id','name']) || typeof ref.id!=='string' || !ref.id.trim() || typeof ref.name!=='string' || !ref.name.trim()) failures.push('credential-reference-only');
    }
  }
  const headers = cloud ? ASSERTION_HEADERS : expected.nodes[4].parameters.headerParameters.parameters;
  if (http.parameters.sendHeaders!==true || !same(http.parameters.headerParameters?.parameters,headers)) failures.push('assertion-header-contract');
  if (http.parameters.jsonBody!==expected.nodes[4].parameters.jsonBody || http.parameters.method!=='POST' || http.parameters.sendBody!==true || http.parameters.contentType!=='json' || http.parameters.specifyBody!=='json') failures.push('signed-body-contract');
  if (http.retryOnFail!==false || http.parameters.options?.timeout!==35000 || http.parameters.options?.response?.response?.neverError!==true) failures.push('http-retry-timeout-policy');
  if (cloud && (http.parameters.authentication!=='genericCredentialType' || http.parameters.genericAuthType!=='httpHeaderAuth' || !same(Object.keys(http.credentials??{}),['httpHeaderAuth']))) failures.push('cloud-bearer-credential');
  if (workflow.active!==false || !same(workflow.pinData,{}) || (workflow.staticData && Object.keys(workflow.staticData).length)) failures.push('inactive-unpinned-artifact');
  if (!same(workflow.settings,expected.settings)) failures.push('execution-persistence-disabled');
  return [...new Set(failures)];
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const workflow = createWorkflow();
  if (validateWorkflow(workflow).length) throw new Error('Workflow validation failed');
  writeFileSync(new URL('../clinova-workflow.json',import.meta.url),JSON.stringify(workflow,null,2)+'\n');
  console.log('canonical-seven-node-artifact-written inactive');
}
