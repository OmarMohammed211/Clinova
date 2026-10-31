import test from 'node:test';
import assert from 'node:assert/strict';
import { createHealthServer } from '../src/health.js';

test('health service exposes no clinical or webhook routes', async (t) => {
  const server = createHealthServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await health.json(), { status: 'ok', clinical_service: 'not_available' });
  const clinical = await fetch(`${base}/v1/clinical`, { method: 'POST' });
  assert.equal(clinical.status, 404);
  assert.equal((await fetch(`${base}/health`, { method: 'POST' })).status, 404);
});
