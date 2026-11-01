import { createSafetyServer } from './server.js';
import { createWorkflowService } from './workflow-service.js';
const token=process.env.CLINOVA_SAFETY_API_TOKEN;
const allowedUsers=(process.env.CLINOVA_SAFETY_ALLOWED_USER_IDS || '').split(',').map(s=>s.trim()).filter(Boolean);
const host=process.env.CLINOVA_SAFETY_API_HOST || '127.0.0.1';
const port=Number(process.env.CLINOVA_SAFETY_API_PORT || 3001);
if (!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid port');
const service=createWorkflowService({allowedUsers});
createSafetyServer({token,service}).listen(port,host,()=>console.log('Phase 1 safety API started; clinical recommendations disabled.'));
