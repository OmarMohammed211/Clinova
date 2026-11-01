// Generate only the inactive Phase 1 safety workflow. Clinical logic resides in
// the backend. Legacy snippets remain in this directory for historical tests
// but are not embedded or connected in the generated workflow.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const code = name => readFileSync(join('.',name),'utf8').replace(/\r\n/g,'\n');
const telegramCred = { telegramApi: { id:'REPLACE_ME_TELEGRAM_CREDENTIAL',name:'Clinova Telegram Bot (select your credential)' } };
const nodes = [
  {id:'cc3dd71e-0922-4fa8-a19a-ec1198e06db3',name:'Telegram Trigger',type:'n8n-nodes-base.telegramTrigger',typeVersion:1.1,position:[0,200],parameters:{updates:['message'],additionalFields:{}},webhookId:'clinova-telegram-main',credentials:telegramCred},
  {id:'6b6713e6-32bf-4446-a402-f45ef55e4060',name:'Decode Incoming Update',type:'n8n-nodes-base.code',typeVersion:2,position:[220,200],parameters:{mode:'runOnceForAllItems',jsCode:code('s01_route_incoming.js')}},
  {id:'1026e173-4a1f-4da3-a18e-77619c631074',name:'Private Authorized Message?',type:'n8n-nodes-base.if',typeVersion:2.2,position:[440,200],parameters:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},conditions:[{id:'0a3db608-572f-4209-bdc2-f9d4725ce219',leftValue:"={{ $json.update_kind === 'message' && $json.access_denied === false && $json.chat_id === $json.telegram_user_id && !$json.has_voice }}",rightValue:'',operator:{type:'boolean',operation:'true'}}],combinator:'and'}},
  {id:'24720361-cad5-4a2a-a38f-2de37968c1f2',name:'Call Phase 1 Safety API',type:'n8n-nodes-base.httpRequest',typeVersion:4.2,position:[660,100],parameters:{method:'POST',url:"={{ $env.CLINOVA_SAFETY_API_URL + '/v1/workflow/events' }}",sendHeaders:true,headerParameters:{parameters:[{name:'Authorization',value:"={{ 'Bearer ' + $env.CLINOVA_SAFETY_API_TOKEN }}"}]},sendBody:true,contentType:'json',specifyBody:'json',jsonBody:"={{ JSON.stringify({ actor: { chat_id: $json.chat_id, user_id: $json.telegram_user_id }, message: { id: $json.message_id, text: $json.text } }) }}",options:{timeout:35000,response:{response:{responseFormat:'json',neverError:true}}}},onError:'continueRegularOutput'},
  {id:'a2b49359-d655-4e92-9595-8974a3027289',name:'Render Restricted Status',type:'n8n-nodes-base.code',typeVersion:2,position:[880,200],parameters:{mode:'runOnceForAllItems',jsCode:code('s43_restricted_status.js')}},
  {id:'37f08bde-a9f4-43ba-a993-991677fbe5ac',name:'Send Phase 1 Safety Hold',type:'n8n-nodes-base.telegram',typeVersion:1.2,position:[1100,200],parameters:{chatId:"={{ $('Decode Incoming Update').first().json.chat_id }}",additionalFields:{appendAttribution:false},replyMarkup:'none',text:'={{ $json.reply_text }}'},onError:'continueRegularOutput',credentials:telegramCred},
];
const edge = node => ({node,type:'main',index:0});
const connections={
  'Telegram Trigger':{main:[[edge('Decode Incoming Update')]]},
  'Decode Incoming Update':{main:[[edge('Private Authorized Message?')]]},
  'Private Authorized Message?':{main:[[edge('Call Phase 1 Safety API')],[edge('Render Restricted Status')]]},
  'Call Phase 1 Safety API':{main:[[edge('Render Restricted Status')]]},
  'Render Restricted Status':{main:[[edge('Send Phase 1 Safety Hold')]]},
  'Send Phase 1 Safety Hold':{main:[]},
};
const workflow={name:'Clinova Phase 1 Safety Hold',nodes,connections,settings:{executionOrder:'v1',saveDataSuccessExecution:'none',saveDataErrorExecution:'none'},pinData:{},meta:{description:'Inactive synthetic-only integration: backend safety services, restricted status delivery, clinical recommendations disabled.'},active:false,tags:[{name:'clinova'}]};
writeFileSync(join('..','clinova-workflow.json'),JSON.stringify(workflow,null,2)+'\n');
console.log(`Wrote inactive Phase 1 safety workflow with ${nodes.length} nodes.`);
