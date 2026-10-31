import { createHealthServer } from './health.js';

// Do not pass patient data to this health-only service.
const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
createHealthServer().listen(port, host, () => console.log(`Health service listening on ${host}:${port}`));
