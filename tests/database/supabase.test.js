import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseClient, SupabaseRequestError, SupabaseConflictError } from '../../src/db/supabase.js';

const userId = '22222222-2222-4222-8222-222222222222';
const token = role => `header.${Buffer.from(JSON.stringify({ role, sub: userId })).toString('base64url')}.signature`;
const options = { url: 'https://test.supabase.co', publishableKey: 'sb_publishable_test', accessToken: token('authenticated') };
const response = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/json' } });

test('adapter scopes database calls to authenticated JWT and exact allowed fields', async () => {
  const calls = [];
  const client = createSupabaseClient({ ...options, fetchImpl: async (url, opts) => { calls.push([url,opts]); return response('[{"id":"ok"}]'); } });
  await client.createDrugDraft({ rxcui: '123', generic_name: 'SYNTHETIC', source: 'test' });
  const [url, opts] = calls[0];
  assert.equal(url.toString(), 'https://test.supabase.co/rest/v1/clinical_drugs');
  assert.equal(opts.headers.Authorization, `Bearer ${options.accessToken}`);
  assert.equal(opts.redirect, 'error');
  assert.equal(JSON.parse(opts.body).generic_name, 'SYNTHETIC');
  assert.throws(() => client.createDrugDraft({ rxcui: '123', verification_status: 'verified' }), /Unsupported input field/);
  assert.throws(() => client.createFeedback({ review_status: 'accepted' }), /Unsupported input field/);
  assert.throws(() => client.getDrug('not-an-id'), /valid UUID/);
  await client.listDrugSources(userId);
  assert.equal(calls[1][0].searchParams.get('drug_id'), `eq.${userId}`);
});

test('approval and review require explicit user confirmation; no empty RPC response failure', async () => {
  const calls = [];
  const client = createSupabaseClient({ ...options, fetchImpl: async (url, opts) => { calls.push([url,opts]); return new Response(null,{status:204}); } });
  assert.throws(() => client.confirmRecord({ entityType: 'clinical_drugs', recordId: userId, expectedUpdatedAt: '2026-01-01T00:00:00.123456Z', confirmed: false }), /Explicit confirmation/);
  assert.throws(() => client.reviewFeedback({ feedbackId: userId, decision: 'accepted', confirmed: false }), /Explicit review/);
  assert.equal(await client.confirmRecord({ entityType: 'clinical_drugs', recordId: userId, expectedUpdatedAt: '2026-01-01T00:00:00.123456Z', confirmed: true }), null);
  assert.equal(JSON.parse(calls[0][1].body).p_expected_updated_at, '2026-01-01T00:00:00.123456Z');
  await client.reviewFeedback({ feedbackId: userId, decision: 'rejected', confirmed: true });
  assert.equal(JSON.parse(calls[1][1].body).p_confirm, true);
});

test('rejects privileged credentials and safely handles backend failures', async () => {
  assert.throws(() => createSupabaseClient({ ...options, publishableKey: 'sb_secret_abc' }), /not a service key/);
  assert.throws(() => createSupabaseClient({ ...options, publishableKey: token('service_role') }), /not a service key/);
  assert.throws(() => createSupabaseClient({ ...options, accessToken: token('service_role') }), /authenticated user/);
  assert.throws(() => createSupabaseClient({ ...options, url: 'http://remote.example' }), /HTTPS origin/);
  assert.throws(() => createSupabaseClient({ ...options, url: 'https://user:pass@example.com' }), /HTTPS origin/);
  const bad = createSupabaseClient({ ...options, fetchImpl: async () => response('{"message":"sensitive"}',403) });
  await assert.rejects(bad.getDrug(userId), e => e instanceof SupabaseRequestError && e.status === 403 && !e.message.includes('sensitive'));
  const network = createSupabaseClient({ ...options, fetchImpl: async () => { throw new Error('secret'); } });
  await assert.rejects(network.getDrug(userId), e => e.message === 'Supabase request unavailable');
});


test('draft edits use exact optimistic version and detect conflicts', async () => {
  let target;
  const client = createSupabaseClient({ ...options, fetchImpl: async (url) => { target = url; return response('[]'); } });
  await assert.rejects(client.updateDrugDraft(userId, '2026-01-01T00:00:00.123456Z', { generic_name: 'SYNTHETIC' }), SupabaseConflictError);
  assert.equal(target.searchParams.get('updated_at'), 'eq.2026-01-01T00:00:00.123456Z');
  await assert.rejects(client.updateInteractionDraft(userId, '', { severity: 'test' }), /Exact draft version/);
});
