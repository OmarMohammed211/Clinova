-- LOCAL DEVELOPMENT ONLY. Every record here is synthetic and unverified.
-- No clinical dose, route, interaction, recommendation, or actual source is supplied.
insert into public.clinical_drugs (id, rxcui, generic_name, source, source_reference)
values ('00000000-0000-4000-8000-000000000101', '999990001', 'SYNTHETIC TEST DRUG ALPHA', 'synthetic test data', 'NOT A CLINICAL SOURCE')
on conflict (id) do nothing;

insert into public.drug_interactions (id, drug_a_rxcui, drug_b_rxcui, drug_a_name, drug_b_name, source, source_reference)
values ('00000000-0000-4000-8000-000000000102', '999990001', '999990002', 'SYNTHETIC TEST DRUG ALPHA', 'SYNTHETIC TEST DRUG BETA', 'synthetic test data', 'NOT A CLINICAL SOURCE')
on conflict (id) do nothing;

insert into public.drug_source_records (id, drug_id, source_name, source_identifier, source_version, source_url, raw_content, retrieved_at)
values
 ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000101', 'SYNTHETIC TEST SOURCE A', 'not-a-real-label-a', 'test-1', 'https://example.invalid/synthetic-a', '{"synthetic":true,"content":"No clinical information"}', '2026-01-01T00:00:00Z'),
 ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-000000000101', 'SYNTHETIC TEST SOURCE B', 'not-a-real-label-b', 'test-1', 'https://example.invalid/synthetic-b', '{"synthetic":true,"content":"No clinical information"}', '2026-01-01T00:00:00Z')
on conflict (id) do nothing;
