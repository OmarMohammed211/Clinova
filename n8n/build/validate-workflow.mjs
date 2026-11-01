import { readFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('D:/Clinova/n8n/clinova-workflow.json', 'utf8'));

const leaks = [];
for (const n of j.nodes) {
  const t = JSON.stringify(n.parameters);
  if (/authHeaders?|pharmacist_jwt|supabase_anon_key/.test(t) && /openfda|api\.fda|dailymed/i.test(t)) leaks.push(n.name);
}
console.log('external-header leak check:', leaks.length ? leaks : 'CLEAN');

const types = {};
for (const n of j.nodes) types[n.type + '@' + n.typeVersion] = (types[n.type + '@' + n.typeVersion] || 0) + 1;
console.log('type census:', JSON.stringify(types, null, 1));

// every received connection index must be 0 and declared node exists (generator already checked)
let inboundCount = 0;
for (const [from, { main }] of Object.entries(j.connections)) inboundCount += main.reduce((a, b) => a + (b ? b.length : 0), 0);
console.log('inbound wires:', inboundCount);

// output index audit: nothing references >0
const badIndex = Object.values(j.connections).flatMap(({ main }) => main.flatMap((b) => (b || []))).filter((c) => c.index !== 0);
console.log('output-index sanity:', badIndex.length ? 'BAD' : 'OK');

const noIn = j.nodes.filter((n) => n.type !== 'n8n-nodes-base.telegramTrigger').length;
console.log('non-trigger nodes:', noIn, 'with trigger count:', j.nodes.length - noIn);
console.log('workflow name:', j.name, '| executionOrder:', j.settings.executionOrder);
