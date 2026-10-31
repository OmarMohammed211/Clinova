import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrugLabelService } from '../src/integrations/labels/service.js';
import { createLabelHttp, SourceError } from '../src/integrations/labels/http.js';

const setid = '12345678-1234-1234-1234-123456789abc';
const oralId = 'abcdefab-1234-1234-1234-123456789abc';
const drug = { status: 'normalized', rxcui: '123', normalized_name: 'SYNTHETIC DRUG', identity_level: 'ingredient', route: null };
const fdaLabel = (id, route) => ({ id: 'synthetic-version-id', set_id: id, version: '3', effective_time: '20260101',
  openfda: { route: [route], generic_name: ['SYNTHETIC DRUG'], brand_name: ['SYNTHETIC BRAND'], spl_set_id: [id], rxcui: ['123'] },
  dosage_and_administration: ['SYNTHETIC PLACEHOLDER, NOT A DOSE'], dosage_and_administration_table: ['<table><tr><td>synthetic</td></tr></table>'],
  warnings_and_cautions: ['SYNTHETIC WARNING PLACEHOLDER'] });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const emptyFDA = () => json({ error: { code: 'NOT_FOUND', message: 'No matches found!' } }, 404);
const dm = (rows = [], total = rows.length) => json({ data: rows, metadata: { total_elements: total, total_pages: total > rows.length ? 2 : total ? 1 : 0 } });
const dmRow = { setid, spl_version: 2, published_date: 'Oct 16, 2026', title: 'SYNTHETIC LABEL - NOT REAL' };
const opts = (fetchImpl, more = {}) => ({ httpOptions: { fetchImpl, retryDelayMs: 0, ...more } });

test('returns source-specific FDA candidates with matching route first, raw tables and missing status', async () => {
  let calls = 0;
  const svc = createDrugLabelService(opts(async (url, init) => {
    calls++; assert.equal(init.redirect, 'error'); assert.equal(url.hostname, 'api.fda.gov');
    assert.match(url.searchParams.get('search'), /openfda\.rxcui/);
    return json({ meta: { results: { total: 3 } }, results: [fdaLabel(oralId, 'ORAL'), fdaLabel(setid, 'INTRAVENOUS')] });
  }));
  const out = await svc.search(drug, { requestedRoute: 'IV' });
  assert.equal(out.status, 'needs_product_review'); assert.equal(out.selected_label, null);
  assert.equal(out.openfda.truncated, true); assert.equal(out.openfda.candidates[0].set_ids[0], setid);
  assert.equal(out.openfda.candidates[0].route_match, 'matches_metadata');
  assert.equal(out.openfda.candidates[1].route_match, 'does_not_match');
  assert.equal(out.openfda.candidates[0].formulation_match, 'unverified');
  assert.equal(out.openfda.candidates[0].sections.dosage_and_administration_table.value[0], '<table><tr><td>synthetic</td></tr></table>');
  assert.equal(out.openfda.candidates[0].sections.boxed_warning.status, 'not_returned');
  assert.equal(out.openfda.candidates[0].raw_label.version, '3');
  assert.equal(out.dailymed.status, 'not_requested'); assert.equal(calls, 1);
});

test('no FDA results trigger DailyMed fallback, preserving metadata and explicit truncation', async () => {
  const paths = [];
  const svc = createDrugLabelService(opts(async url => {
    paths.push(url.hostname);
    return url.hostname === 'api.fda.gov' ? emptyFDA() : dm([dmRow], 10);
  }));
  const x = await svc.search(drug);
  assert.equal(x.openfda.status, 'no_results'); assert.equal(x.dailymed.status, 'available');
  assert.equal(x.dailymed.candidates[0].set_id, setid); assert.equal(x.dailymed.candidates[0].route_match, 'unknown');
  assert.equal(x.dailymed.candidates[0].source_version, 2); assert.equal(x.dailymed.truncated, true);
  assert.deepEqual(x.sources_used, ['openFDA','DailyMed']); assert.equal(x.selected_label, null);
  assert.deepEqual(paths, ['api.fda.gov','api.fda.gov','dailymed.nlm.nih.gov']);
});

test('FDA failure is not confused with missing data and fallback is attempted', async () => {
  const svc = createDrugLabelService(opts(async url => url.hostname === 'api.fda.gov' ? json({}, 503) : dm([]), { maxAttempts: 2 }));
  const x = await svc.search(drug);
  assert.equal(x.openfda.status, 'unavailable'); assert.equal(x.openfda.error_code, 'http_error');
  assert.equal(x.dailymed.status, 'no_results'); assert.equal(x.status, 'source_unavailable');
});

test('a route mismatch triggers DailyMed fallback and never selects a label', async () => {
  const svc = createDrugLabelService(opts(async url => url.hostname === 'api.fda.gov'
    ? json({ meta: { results: { total: 1 } }, results: [fdaLabel(oralId, 'ORAL')] }) : dm([dmRow])));
  const x = await svc.search(drug, { requestedRoute: 'IV' });
  assert.equal(x.openfda.candidates[0].route_match, 'does_not_match');
  assert.equal(x.dailymed.status, 'available'); assert.equal(x.selected_label, null);
});

test('invalid identities and conflicting routes block lookup before network access', async () => {
  let calls = 0; const svc = createDrugLabelService(opts(async () => { calls++; return emptyFDA(); }));
  await assert.rejects(svc.search({ ...drug, status: 'ambiguous' }), /normalized RxNorm/);
  await assert.rejects(svc.search({ ...drug, rxcui: '../etc' }), /normalized RxNorm/);
  await assert.rejects(svc.search({ ...drug, route: 'oral' }, { requestedRoute: 'IV' }), /conflicts/);
  await assert.rejects(svc.search(drug, { requestedRoute: 'unrecognized' }), /route/);
  assert.equal(calls, 0);
});

test('SPL IDs connect sources and raw XML remains unparsed', async () => {
  const svc = createDrugLabelService(opts(async url => {
    if (url.pathname.endsWith(`${setid}.xml`)) return new Response('<?xml version="1.0"?><document xmlns="urn:hl7-org:v3"><title>synthetic</title></document>');
    assert.equal(url.searchParams.get('setid'), setid); return dm([dmRow]);
  }));
  const match = await svc.findDailyMedBySetId(setid.toUpperCase());
  const xml = await svc.getDailyMedXml(setid);
  assert.equal(match.candidates[0].set_id, setid); assert.equal(xml.status, 'available');
  assert.match(xml.raw_xml, /<document/); assert.ok(xml.retrieved_at);
  await assert.rejects(svc.getDailyMedXml('../bad'), /set ID/);
});

test('invalid, oversize and unavailable source responses fail transparently', async () => {
  let calls = 0;
  const svc = createDrugLabelService(opts(async () => { calls++; return json({ unexpected: true }); }, { maxAttempts: 3 }));
  const out = await svc.search(drug); assert.equal(out.openfda.status, 'unavailable');
  assert.equal(out.dailymed.status, 'unavailable'); assert.equal(out.openfda.error_code, 'invalid_response'); assert.equal(calls, 2);
  const large = createDrugLabelService(opts(async () => new Response('x'.repeat(100)), { maxResponseBytes: 20 }));
  const x = await large.search(drug); assert.equal(x.status, 'source_unavailable'); assert.equal(x.openfda.error_code, 'response_too_large');
  const html = createDrugLabelService(opts(async () => new Response('<html>error</html>')));
  await assert.rejects(html.getDailyMedXml(setid), err => err instanceof SourceError && err.code === 'invalid_response');
});

test('HTTP timeouts retry within limits and successful results are cached with retrieval timestamps', async () => {
  let now = Date.parse('2026-01-01T00:00:00Z'), calls = 0;
  const svc = createDrugLabelService(opts(async () => { calls++; return json({ meta: { results: { total: 1 } }, results: [fdaLabel(setid,'ORAL')] }); }, { now: () => now, cacheTtlMs: 1000 }));
  const first = await svc.search(drug); now += 500; const second = await svc.search(drug);
  assert.equal(calls, 1); assert.equal(first.openfda.retrieved_at, second.openfda.retrieved_at);
  now += 501; await svc.search(drug); assert.equal(calls, 2); svc.clearCache(); await svc.search(drug); assert.equal(calls, 3);
  let timeouts = 0;
  const http = createLabelHttp({ fetchImpl: async () => { timeouts++; return new Promise(() => {}); }, timeoutMs: 5, maxAttempts: 2, retryDelayMs: 0 });
  await assert.rejects(http.get(new URL('https://api.fda.gov/drug/label.json'), { parse: x => x }), e => e instanceof SourceError && e.code === 'timeout');
  assert.equal(timeouts, 2);
});

test('unrelated routes, absent metadata and explicit empty search do not become clinical facts', async () => {
  let i = 0;
  const svc = createDrugLabelService(opts(async url => {
    if (url.hostname === 'api.fda.gov') { i++; return i === 1 ? json({ meta: { results: { total: 1 } }, results: [{ id: 'synthetic' }] }) : emptyFDA(); }
    return dm([]);
  }));
  const result = await svc.search(drug, { requestedRoute: 'IV' });
  assert.equal(result.openfda.candidates[0].route_match, 'unknown');
  assert.equal(result.openfda.candidates[0].sections.dosage_and_administration.status, 'not_returned');
  assert.equal(result.selected_label, null);
});

test('DailyMed exposes explicit pagination without auto-selecting a label', async () => {
  const svc = createDrugLabelService(opts(async url => {
    assert.equal(url.searchParams.get('rxcui'), '123'); assert.equal(url.searchParams.get('page'), '2');
    return dm([dmRow], 10);
  }));
  const page = await svc.dailyMedPage(drug, { page: 2 });
  assert.equal(page.page, 2); assert.equal(page.total_pages, 2); assert.equal(page.truncated, true);
  await assert.rejects(svc.dailyMedPage(drug, { page: 0 }), /page/);
});

test('XML HTTP 404 is an unavailable response, not proof the label does not exist', async () => {
  const svc = createDrugLabelService(opts(async () => new Response('not found', { status: 404 })));
  await assert.rejects(svc.getDailyMedXml(setid), err => err instanceof SourceError && err.code === 'http_error' && err.status === 404);
});
