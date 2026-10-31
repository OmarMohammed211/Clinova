import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { vector } from '@electric-sql/pglite-pgvector';

const admin = '11111111-1111-4111-8111-111111111111';
const pharmacist = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const outsider = '44444444-4444-4444-8444-444444444444';
const migration = name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');

// In-process PostgreSQL with Supabase auth/role shims, not a substitute for
// integration tests on a real Supabase/PostgREST deployment.
test('migrations enforce isolation, review, provenance and audit', async t => {
  const db = await PGlite.create({ extensions: { pgcrypto, vector } });
  t.after(() => db.close());
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;`);
  for (const id of [admin, pharmacist, other, outsider]) await db.query('insert into auth.users values ($1)', [id]);
  await db.exec(await migration('20261031000100_foundation.sql'));
  await db.exec(`insert into public.drug_concepts(id,rxcui,display_name) values ('00000000-0000-4000-8000-000000000201','999998','SYNTHETIC LEGACY');
    insert into public.source_documents(id,source_system,source_identifier,source_url,retrieved_at) values ('00000000-0000-4000-8000-000000000202','other','synthetic','https://example.invalid',now());
    insert into public.evidence_passages(id,source_document_id,section_name,passage_text) values ('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000202','test','synthetic');
    insert into public.claim_drafts(id,drug_concept_id,evidence_passage_id,claim_text,origin) values ('00000000-0000-4000-8000-000000000204','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000203','synthetic','manual');
    insert into public.pharmacist_feedback(claim_draft_id,author_id,feedback_text) values ('00000000-0000-4000-8000-000000000204','${pharmacist}','synthetic legacy comment');`);
  await db.exec(await migration('20261031000200_clinical_database.sql'));
  await db.query(`insert into public.clinova_roles(user_id,role) values ($1,'administrator'),($2,'pharmacist'),($3,'pharmacist')`, [admin, pharmacist, other]);
  const asUser = async id => { await db.exec('reset role; set role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]); };
  const asOwner = async () => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub','',false)"); };

  await t.test('pgvector enabled; legacy feedback preserved', async () => {
    assert.equal((await db.query("select count(*)::int as n from pg_extension where extname='vector'")).rows[0].n, 1);
    assert.equal((await db.query("select to_regclass('public.claim_feedback')::text as name")).rows[0].name, 'claim_feedback');
    assert.equal((await db.query("select feedback_text from public.claim_feedback")).rows[0].feedback_text, 'synthetic legacy comment');
  });

  let drugId, updatedAt, feedbackId, interactionId;
  await t.test('pharmacist creates drafts, but cannot write verification metadata', async () => {
    await asUser(pharmacist);
    const inserted = await db.query(`insert into public.clinical_drugs (rxcui,generic_name,source,source_reference)
      values ('99999001','SYNTHETIC A','synthetic','test only') returning id, updated_at::text`, []);
    drugId = inserted.rows[0].id; updatedAt = inserted.rows[0].updated_at;
    await assert.rejects(db.query(`update public.clinical_drugs set verification_status='verified' where id=$1`, [drugId]), /permission denied/);
    await assert.rejects(db.query(`insert into public.clinical_drugs (rxcui,generic_name,verification_status) values ('99999002','x','verified')`), /permission denied/);
  });

  await t.test('pairs normalize names and cannot be duplicated in reverse order', async () => {
    const r = await db.query(`insert into public.drug_interactions(drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name,source,source_reference)
      values ('9','2','SYNTHETIC NINE','SYNTHETIC TWO','synthetic','test only') returning id,drug_a_rxcui,drug_a_name,updated_at::text`);
    interactionId = r.rows[0].id;
    assert.equal(r.rows[0].drug_a_rxcui, '2'); assert.equal(r.rows[0].drug_a_name, 'SYNTHETIC TWO');
    await assert.rejects(db.query(`insert into public.drug_interactions(drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name) values ('2','9','two','nine')`), /duplicate key/);
    await assert.rejects(db.query(`insert into public.drug_interactions(drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name) values ('2','2','two','two')`), /check constraint/);
    await db.query(`select public.confirm_clinical_record('drug_interactions',$1,$2,true,null)`,[interactionId,r.rows[0].updated_at]);
    assert.equal((await db.query('select verification_status from public.drug_interactions where id=$1',[interactionId])).rows[0].verification_status, 'verified');
  });

  await t.test('source snapshots coexist and cannot be edited', async () => {
    for (const source of ['synthetic-source-a','synthetic-source-b']) await db.query(`insert into public.drug_source_records(drug_id,source_name,source_identifier,raw_content,retrieved_at) values ($1,$2,'test','{"placeholder":true}',now())`, [drugId,source]);
    assert.equal((await db.query('select count(*)::int as n from public.drug_source_records where drug_id=$1',[drugId])).rows[0].n, 2);
    await assert.rejects(db.query(`update public.drug_source_records set raw_content='{}' where drug_id=$1`,[drugId]), /permission denied/);
    await asOwner();
    await assert.rejects(db.query(`delete from public.drug_source_records where drug_id=$1`,[drugId]), /append-only/);
    await asUser(pharmacist);
  });

  await t.test('feedback is pending and review never changes drug or verifies it', async () => {
    const r = await db.query(`insert into public.pharmacist_feedback(pharmacist_telegram_id,drug_id,feedback_type,suggested_changes) values ('synthetic-user',$1,'correction','{"placeholder":true}') returning id,review_status`,[drugId]);
    feedbackId = r.rows[0].id; assert.equal(r.rows[0].review_status,'pending');
    await assert.rejects(db.query("update public.pharmacist_feedback set review_status='accepted' where id=$1",[feedbackId]), /permission denied/);
    await assert.rejects(db.query("select public.review_pharmacist_feedback($1,'accepted',false)",[feedbackId]), /Explicit review decision required/);
    await db.query("select public.review_pharmacist_feedback($1,'accepted',true)",[feedbackId]);
    assert.equal((await db.query('select review_status from public.pharmacist_feedback where id=$1',[feedbackId])).rows[0].review_status,'accepted');
    assert.equal((await db.query('select verification_status from public.clinical_drugs where id=$1',[drugId])).rows[0].verification_status,'draft');
  });

  await t.test('confirmation requires authorized pharmacist, explicit consent, source and exact version', async () => {
    const noSource = (await db.query("insert into public.clinical_drugs(rxcui,generic_name) values ('99999004','SYNTHETIC C') returning id,updated_at::text")).rows[0];
    await assert.rejects(db.query("select public.confirm_clinical_record('clinical_drugs',$1,$2,true,null)",[noSource.id,noSource.updated_at]), /Source and source reference/);
    await db.query("update public.clinical_drugs set source='synthetic',source_reference='test only' where id=$1",[noSource.id]);
    await assert.rejects(db.query("select public.confirm_clinical_record('clinical_drugs',$1,$2,true,null)",[noSource.id,noSource.updated_at]), /Draft changed/);
    await assert.rejects(db.query("select public.confirm_clinical_record('clinical_drugs',$1,$2,false,null)",[drugId,updatedAt]), /Explicit confirmation/);
    await assert.rejects(db.query("select public.confirm_clinical_record('clinical_drugs',$1,'2000-01-01',true,null)",[drugId]), /Draft changed/);
    await asUser(admin);
    await assert.rejects(db.query("select public.confirm_clinical_record('clinical_drugs',$1,$2,true,null)",[drugId,updatedAt]), /Pharmacist role required/);
    await asUser(pharmacist);
    await db.query("select public.confirm_clinical_record('clinical_drugs',$1,$2,true,'synthetic review')",[drugId,updatedAt]);
    const r = await db.query('select verification_status,verified_by from public.clinical_drugs where id=$1',[drugId]);
    assert.equal(r.rows[0].verification_status,'verified'); assert.equal(r.rows[0].verified_by, pharmacist);
    assert.equal((await db.query('select count(*)::int as n from public.clinical_confirmations where entity_id=$1',[drugId])).rows[0].n,1);
    // RLS may filter updates silently; check both row count and underlying data.
    assert.equal((await db.query("update public.clinical_drugs set generic_name='changed' where id=$1 returning id",[drugId])).rows.length, 0);
    await asOwner();
    await assert.rejects(db.query("update public.clinical_drugs set generic_name='changed' where id=$1",[drugId]), /immutable/);
    await assert.rejects(db.query('delete from public.clinical_drugs where id=$1',[drugId]), /immutable/);
    await asUser(pharmacist);
    const version = await db.query(`insert into public.clinical_drugs(rxcui,generic_name,version,supersedes_id) values ('99999001','SYNTHETIC A v2',2,$1) returning verification_status`,[drugId]);
    assert.equal(version.rows[0].verification_status,'draft');
  });

  await t.test('RLS separates pharmacist, administrator, unrelated and query owner access', async () => {
    await asUser(pharmacist);
    await db.query("insert into public.clinical_queries(telegram_user_id,patient_case_reference) values ('synthetic','SYNTHETIC')");
    await asUser(other);
    assert.equal((await db.query('select count(*)::int as n from public.clinical_queries')).rows[0].n,0);
    await asUser(outsider);
    assert.equal((await db.query('select count(*)::int as n from public.clinical_drugs')).rows[0].n,0);
    await assert.rejects(db.query("insert into public.clinical_drugs(rxcui,generic_name) values ('1','x')"), /row-level security/);
    await asUser(admin);
    assert.equal((await db.query('select count(*)::int as n from public.clinical_queries')).rows[0].n,0);
    assert.ok((await db.query('select count(*)::int as n from public.clinical_audit_log')).rows[0].n > 0);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query('select * from public.clinical_drugs'), /permission denied/);
    await db.exec('reset role; set role service_role');
    await assert.rejects(db.query('select * from public.clinical_drugs'), /permission denied/);
  });

  await t.test('development seed is synthetic, unverified and repeatable', async () => {
    await asOwner();
    const seed = await readFile(new URL('../../supabase/seed.sql', import.meta.url), 'utf8');
    await db.exec(seed); await db.exec(seed);
    const r = await db.query("select verification_status, dosage_data, generic_name from public.clinical_drugs where id='00000000-0000-4000-8000-000000000101'");
    assert.equal(r.rows[0].verification_status, 'draft'); assert.equal(r.rows[0].dosage_data, null);
    assert.match(r.rows[0].generic_name, /SYNTHETIC/);
  });

  await t.test('audit contains clinical change history but no patient query values and is append-only', async () => {
    await asUser(admin);
    const audit = await db.query("select actor_id, changed_fields, to_jsonb(a)::text as whole from public.clinical_audit_log a where table_name='clinical_drugs' and record_id=$1 and operation='UPDATE'",[drugId]);
    assert.ok(audit.rows.some(x => x.actor_id === pharmacist && x.changed_fields.includes('verification_status')));
    assert.ok(audit.rows.some(x => x.whole.includes('SYNTHETIC A')));
    const queryAudit = await db.query("select old_clinical_data,new_clinical_data from public.clinical_audit_log where table_name='clinical_queries'");
    assert.ok(queryAudit.rows.length > 0);
    assert.ok(queryAudit.rows.every(x => x.old_clinical_data === null && x.new_clinical_data === null));
    await asOwner();
    await assert.rejects(db.query('delete from public.clinical_audit_log'), /append-only/);
  });
});
