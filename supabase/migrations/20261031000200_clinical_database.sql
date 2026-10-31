-- Additive migration. All clinical material starts unverified.
-- pgvector is enabled for future use; no embeddings or similarity indexes yet.
create schema if not exists extensions;
create extension if not exists vector with schema extensions;

-- Preserve the original foundation's claim feedback and its existing rows.
alter table public.pharmacist_feedback rename to claim_feedback;

create table public.clinova_roles (
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('pharmacist', 'administrator')),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.clinical_drugs (
  id uuid primary key default gen_random_uuid(),
  rxcui text not null check (rxcui ~ '^[0-9]+$'),
  generic_name text not null check (length(trim(generic_name)) > 0),
  brand_names text[] not null default '{}',
  ingredients text[] not null default '{}',
  routes text[] not null default '{}',
  dosage_data jsonb,
  preparation_dilution jsonb,
  stability_data jsonb,
  renal_hepatic_adjustment jsonb,
  dialysis_data jsonb,
  contraindications jsonb,
  clinical_notes text,
  verification_status text not null default 'draft' check (verification_status in ('draft','verified')),
  source text,
  source_reference text,
  source_url text check (source_url is null or source_url ~ '^https://'),
  retrieved_at timestamptz,
  verified_by uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  version integer not null default 1 check (version > 0),
  supersedes_id uuid,
  unique (rxcui, version),
  unique (id, rxcui),
  foreign key (supersedes_id, rxcui) references public.clinical_drugs(id, rxcui) on delete restrict,
  check (supersedes_id is null or supersedes_id <> id),
  check ((verification_status = 'draft' and verified_by is null and verified_at is null)
    or (verification_status = 'verified' and verified_by is not null and verified_at is not null))
);

create table public.drug_interactions (
  id uuid primary key default gen_random_uuid(),
  drug_a_rxcui text not null check (drug_a_rxcui ~ '^[0-9]+$'),
  drug_b_rxcui text not null check (drug_b_rxcui ~ '^[0-9]+$'),
  drug_a_name text not null check (length(trim(drug_a_name)) > 0),
  drug_b_name text not null check (length(trim(drug_b_name)) > 0),
  severity text,
  lexi_grade text check (lexi_grade is null or lexi_grade in ('A','B','C','D','X')),
  mechanism text,
  clinical_management text,
  source text,
  source_reference text,
  verification_status text not null default 'draft' check (verification_status in ('draft','verified')),
  verified_by uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  version integer not null default 1 check (version > 0),
  unique (drug_a_rxcui, drug_b_rxcui, version),
  check (drug_a_rxcui < drug_b_rxcui),
  check ((verification_status = 'draft' and verified_by is null and verified_at is null)
    or (verification_status = 'verified' and verified_by is not null and verified_at is not null))
);

create table public.pharmacist_feedback (
  id uuid primary key default gen_random_uuid(),
  pharmacist_telegram_id text not null check (length(trim(pharmacist_telegram_id)) > 0),
  drug_id uuid not null references public.clinical_drugs(id) on delete restrict,
  feedback_type text not null check (feedback_type in ('correction','addition','comment','other')),
  original_data jsonb,
  suggested_changes jsonb,
  pharmacist_comment text,
  source_reference text,
  review_status text not null default 'pending' check (review_status in ('pending','accepted','rejected')),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  submitted_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  check (suggested_changes is not null or nullif(trim(pharmacist_comment), '') is not null),
  check ((review_status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (review_status in ('accepted','rejected') and reviewed_by is not null and reviewed_at is not null))
);

create table public.clinical_queries (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id text not null check (length(trim(telegram_user_id)) > 0),
  patient_case_reference text,
  extracted_patient_data jsonb,
  requested_drugs jsonb,
  calculations jsonb,
  response jsonb,
  source_metadata jsonb,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict
);

create table public.drug_source_records (
  id uuid primary key default gen_random_uuid(),
  drug_id uuid not null references public.clinical_drugs(id) on delete restrict,
  source_name text not null check (length(trim(source_name)) > 0),
  source_identifier text not null check (length(trim(source_identifier)) > 0),
  source_version text,
  source_url text check (source_url is null or source_url ~ '^https://'),
  raw_content jsonb not null,
  retrieved_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index drug_source_snapshot_unique on public.drug_source_records
  (drug_id, source_name, source_identifier, coalesce(source_version, ''), retrieved_at);

-- Explicit verification decisions are immutable snapshots of the reviewed draft.
create table public.clinical_confirmations (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('clinical_drugs','drug_interactions')),
  entity_id uuid not null,
  approved_by uuid not null references auth.users(id) on delete restrict,
  draft_snapshot jsonb not null,
  review_note text,
  confirmed_at timestamptz not null default clock_timestamp()
);

-- Audit captures clinical drug/interaction before/after images plus metadata for all
-- modifications. Patient queries, feedback and raw sources never get copied here.
create table public.clinical_audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  operation text not null check (operation in ('INSERT','UPDATE','DELETE')),
  actor_id uuid,
  database_session_user text not null,
  changed_fields text[] not null,
  old_clinical_data jsonb,
  new_clinical_data jsonb,
  occurred_at timestamptz not null default clock_timestamp()
);

create index clinical_drugs_name_idx on public.clinical_drugs (lower(generic_name));
create index clinical_drugs_status_idx on public.clinical_drugs (verification_status);
create index drug_interactions_b_idx on public.drug_interactions (drug_b_rxcui);
create index drug_interactions_status_idx on public.drug_interactions (verification_status);
create index pharmacist_feedback_drug_idx on public.pharmacist_feedback (drug_id, created_at desc);
create index pharmacist_feedback_status_idx on public.pharmacist_feedback (review_status);
create index clinical_queries_creator_idx on public.clinical_queries (created_by, created_at desc);
create index clinical_queries_telegram_idx on public.clinical_queries (telegram_user_id, created_at desc);
create index drug_source_records_drug_idx on public.drug_source_records (drug_id, retrieved_at desc);
create index clinical_confirmations_entity_idx on public.clinical_confirmations (entity_type, entity_id, confirmed_at desc);
create index clinical_audit_entity_idx on public.clinical_audit_log (table_name, record_id, occurred_at desc);

create function public.clinova_has_role(p_role text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, auth
as $$ select auth.uid() is not null and exists (
  select 1 from public.clinova_roles where user_id = auth.uid() and role = p_role
); $$;
revoke all on function public.clinova_has_role(text) from public, anon, authenticated;
grant execute on function public.clinova_has_role(text) to authenticated;

create function public.clinova_normalize_pair() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare tmp text;
begin
  if new.drug_a_rxcui > new.drug_b_rxcui then
    tmp := new.drug_a_rxcui; new.drug_a_rxcui := new.drug_b_rxcui; new.drug_b_rxcui := tmp;
    tmp := new.drug_a_name; new.drug_a_name := new.drug_b_name; new.drug_b_name := tmp;
  end if;
  return new;
end; $$;
create trigger a_normalize_pair before insert or update on public.drug_interactions
for each row execute function public.clinova_normalize_pair();

create function public.clinova_guard_verification() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if tg_op = 'INSERT' then
    if new.verification_status <> 'draft' or new.verified_by is not null or new.verified_at is not null then
      raise exception 'New records must be unverified drafts';
    end if;
    return new;
  end if;
  if old.verification_status = 'verified' then
    raise exception 'Verified records are immutable; create and review a new version';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.verification_status = 'verified' then
    if not public.clinova_has_role('pharmacist') or new.verified_by is distinct from auth.uid()
       or new.verified_at is null
       or (to_jsonb(new) - array['verification_status','verified_by','verified_at','updated_at'])
          is distinct from (to_jsonb(old) - array['verification_status','verified_by','verified_at','updated_at'])
       or not exists (select 1 from public.clinical_confirmations c
           where c.entity_type = tg_table_name and c.entity_id = old.id
             and c.approved_by = auth.uid() and c.draft_snapshot = to_jsonb(old)) then
      raise exception 'Verification requires explicit pharmacist confirmation of this exact draft';
    end if;
  elsif new.verification_status <> 'draft' or new.verified_by is not null or new.verified_at is not null then
    raise exception 'Invalid verification state';
  end if;
  return new;
end; $$;
create trigger b_guard_drug before insert or update or delete on public.clinical_drugs
for each row execute function public.clinova_guard_verification();
create trigger b_guard_interaction before insert or update or delete on public.drug_interactions
for each row execute function public.clinova_guard_verification();

create function public.clinova_touch_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond'); return new; end; $$;
create trigger z_touch_drug before update on public.clinical_drugs for each row execute function public.clinova_touch_updated_at();
create trigger z_touch_interaction before update on public.drug_interactions for each row execute function public.clinova_touch_updated_at();

create function public.clinova_append_only() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin raise exception '% is append-only', tg_table_name; end; $$;
create trigger source_append_only before update or delete on public.drug_source_records for each row execute function public.clinova_append_only();
create trigger confirmations_append_only before update or delete on public.clinical_confirmations for each row execute function public.clinova_append_only();
create trigger audit_append_only before update or delete on public.clinical_audit_log for each row execute function public.clinova_append_only();

create function public.clinova_audit_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare old_json jsonb; new_json jsonb; fields text[]; rid text;
begin
  if tg_op <> 'INSERT' then old_json := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then new_json := to_jsonb(new); end if;
  select coalesce(array_agg(k order by k), '{}'::text[]) into fields from (
    select key as k from jsonb_object_keys(coalesce(old_json,'{}'::jsonb) || coalesce(new_json,'{}'::jsonb)) as key
    where old_json -> key is distinct from new_json -> key
  ) changes;
  rid := coalesce(new_json->>'id', old_json->>'id', (coalesce(new_json,old_json)->>'user_id') || ':' || (coalesce(new_json,old_json)->>'role'));
  insert into public.clinical_audit_log (table_name, record_id, operation, actor_id, database_session_user, changed_fields, old_clinical_data, new_clinical_data)
  values (tg_table_name, rid, tg_op, auth.uid(), session_user::text, fields,
    case when tg_table_name in ('clinical_drugs','drug_interactions') then old_json end,
    case when tg_table_name in ('clinical_drugs','drug_interactions') then new_json end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;

-- Include the foundation tables as well as all new clinical and role tables.
do $$ declare t text; begin
  foreach t in array array['drug_concepts','source_documents','evidence_passages','claim_drafts','claim_feedback',
    'clinova_roles','clinical_drugs','drug_interactions','pharmacist_feedback','clinical_queries','drug_source_records','clinical_confirmations'] loop
    execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function public.clinova_audit_change()', t);
  end loop;
end $$;

-- A pharmacist explicitly confirms the exact row version they reviewed.
create function public.confirm_clinical_record(p_entity_type text, p_id uuid, p_expected_updated_at timestamptz, p_confirm boolean, p_review_note text default null)
returns void language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare snapshot jsonb; state text; modified_at timestamptz; src text; ref text;
begin
  if not public.clinova_has_role('pharmacist') then raise exception 'Pharmacist role required'; end if;
  if p_confirm is distinct from true or p_expected_updated_at is null then raise exception 'Explicit confirmation and draft version required'; end if;
  if p_entity_type not in ('clinical_drugs','drug_interactions') or p_entity_type is null then raise exception 'Unsupported record type'; end if;
  execute format('select to_jsonb(t), verification_status, updated_at, source, source_reference from public.%I t where id = $1 for update', p_entity_type)
    into snapshot, state, modified_at, src, ref using p_id;
  if snapshot is null then raise exception 'Record not found'; end if;
  if state <> 'draft' or modified_at is distinct from p_expected_updated_at then raise exception 'Draft changed or is already verified'; end if;
  if nullif(trim(src),'') is null or nullif(trim(ref),'') is null then raise exception 'Source and source reference are required for confirmation'; end if;
  insert into public.clinical_confirmations (entity_type, entity_id, approved_by, draft_snapshot, review_note)
    values (p_entity_type, p_id, auth.uid(), snapshot, p_review_note);
  execute format('update public.%I set verification_status = $1, verified_by = $2, verified_at = clock_timestamp() where id = $3', p_entity_type)
    using 'verified', auth.uid(), p_id;
end; $$;

create function public.review_pharmacist_feedback(p_id uuid, p_decision text, p_confirm boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare state text;
begin
  if not public.clinova_has_role('pharmacist') then raise exception 'Pharmacist role required'; end if;
  if p_confirm is distinct from true or p_decision not in ('accepted','rejected') or p_decision is null then raise exception 'Explicit review decision required'; end if;
  select review_status into state from public.pharmacist_feedback where id = p_id for update;
  if state is null or state <> 'pending' then raise exception 'Feedback not found or already reviewed'; end if;
  update public.pharmacist_feedback set review_status = p_decision, reviewed_by = auth.uid(), reviewed_at = clock_timestamp() where id = p_id;
  -- This action never changes clinical_drugs or verifies a record.
end; $$;

revoke all on function public.confirm_clinical_record(text,uuid,timestamptz,boolean,text) from public, anon, authenticated;
revoke all on function public.review_pharmacist_feedback(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.confirm_clinical_record(text,uuid,timestamptz,boolean,text) to authenticated;
grant execute on function public.review_pharmacist_feedback(uuid,text,boolean) to authenticated;

-- Deny all access by default, including Supabase service_role: application
-- operations must use an authenticated user's JWT and policies below.
do $$ declare t text; begin
  foreach t in array array['clinova_roles','clinical_drugs','drug_interactions','pharmacist_feedback','clinical_queries','drug_source_records','clinical_confirmations','clinical_audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

grant select, insert, delete on public.clinova_roles to authenticated;
create policy role_admin_read on public.clinova_roles for select to authenticated using (public.clinova_has_role('administrator'));
create policy role_admin_insert on public.clinova_roles for insert to authenticated with check (public.clinova_has_role('administrator'));
create policy role_admin_delete on public.clinova_roles for delete to authenticated using (public.clinova_has_role('administrator'));

-- The review/verification metadata are intentionally absent from write grants.
grant select on public.clinical_drugs, public.drug_interactions, public.pharmacist_feedback, public.drug_source_records, public.clinical_confirmations to authenticated;
grant insert (rxcui,generic_name,brand_names,ingredients,routes,dosage_data,preparation_dilution,stability_data,renal_hepatic_adjustment,dialysis_data,contraindications,clinical_notes,source,source_reference,source_url,retrieved_at,version,supersedes_id) on public.clinical_drugs to authenticated;
grant update (rxcui,generic_name,brand_names,ingredients,routes,dosage_data,preparation_dilution,stability_data,renal_hepatic_adjustment,dialysis_data,contraindications,clinical_notes,source,source_reference,source_url,retrieved_at,version,supersedes_id) on public.clinical_drugs to authenticated;
grant insert (drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name,severity,lexi_grade,mechanism,clinical_management,source,source_reference,version) on public.drug_interactions to authenticated;
grant update (drug_a_rxcui,drug_b_rxcui,drug_a_name,drug_b_name,severity,lexi_grade,mechanism,clinical_management,source,source_reference,version) on public.drug_interactions to authenticated;
grant insert (pharmacist_telegram_id,drug_id,feedback_type,original_data,suggested_changes,pharmacist_comment,source_reference) on public.pharmacist_feedback to authenticated;
grant insert (drug_id,source_name,source_identifier,source_version,source_url,raw_content,retrieved_at) on public.drug_source_records to authenticated;

do $$ declare t text; begin
  foreach t in array array['clinical_drugs','drug_interactions','pharmacist_feedback','drug_source_records','clinical_confirmations'] loop
    execute format('create policy pharmacist_read on public.%I for select to authenticated using (public.clinova_has_role(''pharmacist''))', t);
  end loop;
  foreach t in array array['clinical_drugs','drug_interactions','pharmacist_feedback','drug_source_records'] loop
    execute format('create policy pharmacist_insert on public.%I for insert to authenticated with check (public.clinova_has_role(''pharmacist''))', t);
  end loop;
  foreach t in array array['clinical_drugs','drug_interactions'] loop
    execute format('create policy pharmacist_update on public.%I for update to authenticated using (public.clinova_has_role(''pharmacist'') and verification_status = ''draft'') with check (public.clinova_has_role(''pharmacist'') and verification_status = ''draft'')', t);
  end loop;
end $$;

grant select on public.clinical_audit_log to authenticated;
create policy audit_admin_read on public.clinical_audit_log for select to authenticated using (public.clinova_has_role('administrator'));
grant select on public.clinical_queries to authenticated;
grant insert (telegram_user_id,patient_case_reference,extracted_patient_data,requested_drugs,calculations,response,source_metadata) on public.clinical_queries to authenticated;
create policy query_owner_read on public.clinical_queries for select to authenticated using (public.clinova_has_role('pharmacist') and created_by = auth.uid());
create policy query_owner_insert on public.clinical_queries for insert to authenticated with check (public.clinova_has_role('pharmacist') and created_by = auth.uid());
-- Query deletion/retention is not exposed yet; define it in the privacy policy.
