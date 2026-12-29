-- Case storage, gate G2. Implements design revision 8, sections 5, 6 and 10.4.
-- Synthetic data only. Contains no passwords and creates no roles: run
-- db/case-store/roles.sql first. Run as the administrator, in one transaction.
-- Safe to run again: a second run changes nothing.
do $$
declare r record;
begin
  for r in select w.name, w.login, p.* from (values ('clinova_case_owner', false), ('clinova_purge', false), ('clinova_runtime', true)) w(name, login)
           left join pg_catalog.pg_roles p on p.rolname = w.name loop
    if r.oid is null then raise exception 'Role % is missing; run the role procedure first', r.name; end if;
    if r.rolcanlogin <> r.login or r.rolinherit or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
       or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid) then
      raise exception 'Role % has unexpected rights; review it before running this migration', r.name;
    end if;
  end loop;
end $$;

create schema if not exists case_store authorization clinova_case_owner;
-- Everything below is created by, and belongs to, the owner role.
set role clinova_case_owner;

create table if not exists case_store.cases (
  case_id uuid primary key default gen_random_uuid(),
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  revision integer not null default 0 check (revision between 0 and 1000000),
  log_revision integer not null default 0 check (log_revision between 0 and revision),
  expires_at timestamptz not null,
  pending_kind text check (pending_kind in
    ('observation','product','medications_reset','reconciliation','resolution')),
  pending_revision integer,
  pending_payload jsonb,
  pending_created_at timestamptz,
  resolutions jsonb not null default '{}'::jsonb,
  reconciled_revision integer check (reconciled_revision between 0 and revision),
  product jsonb not null default '{}'::jsonb,
  extraction_snapshot jsonb,
  extraction_log_revision integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, actor_key),
  check ((pending_kind is null) = (pending_payload is null)),
  check ((pending_kind is null) = (pending_revision is null)),
  check ((pending_kind is null) = (pending_created_at is null)),
  check (pending_revision is null or pending_revision = revision),
  check ((extraction_snapshot is null) = (extraction_log_revision is null)),
  check (extraction_log_revision is null or extraction_log_revision <= log_revision),
  check (expires_at > created_at),
  check (expires_at <= created_at + interval '24 hours')
);
create index if not exists cases_actor_updated on case_store.cases (actor_key, updated_at desc);
create index if not exists cases_actor_expiry on case_store.cases (actor_key, expires_at);
create index if not exists cases_expiry on case_store.cases (expires_at);

create table if not exists case_store.case_messages (
  message_row_id bigint generated always as identity primary key,
  case_id uuid not null,
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  message_seq integer not null check (message_seq between 1 and 1000000),
  telegram_message_id text not null check (telegram_message_id ~ '^[0-9]{1,30}$'),
  body text not null check (char_length(body) between 1 and 4000),
  confirmed_revision integer not null check (confirmed_revision between 1 and 1000000),
  confirmed_at timestamptz not null default now(),
  unique (case_id, message_seq),
  unique (actor_key, telegram_message_id),
  foreign key (case_id, actor_key)
    references case_store.cases (case_id, actor_key) on delete cascade
);
create index if not exists case_messages_order on case_store.case_messages (case_id, message_seq);

create table if not exists case_store.case_events (
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  update_id bigint not null check (update_id > 0),
  update_kind text not null check (update_kind in ('message','callback')),
  telegram_message_id text check (telegram_message_id ~ '^[0-9]{1,30}$'),
  request_digest bytea not null check (octet_length(request_digest) = 32),
  case_id uuid not null,
  outcome_status text,
  outcome_payload jsonb,
  resulting_revision integer,
  claimed_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (actor_key, update_id),
  foreign key (case_id, actor_key)
    references case_store.cases (case_id, actor_key)
    on delete cascade deferrable initially deferred,
  check ((outcome_status is null) = (completed_at is null)),
  check (outcome_status is null or outcome_status in
    ('case_created','confirmation_required','change_confirmed','change_cancelled','case_expired','invalid_input')),
  check (outcome_payload is null or not (outcome_payload ? 'confirmation_token')),
  check (outcome_payload is null or
    (outcome_payload - 'status' - 'case_id' - 'revision' - 'kind') = '{}'::jsonb)
);
create index if not exists case_events_case on case_store.case_events (case_id);
create index if not exists case_events_claim on case_store.case_events (claimed_at);

create table if not exists case_store.case_audit (
  audit_id bigint generated always as identity primary key,
  case_id uuid,
  update_id bigint check (update_id is null or update_id > 0),
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$' or actor_key = 'system:retention'),
  revision_before integer check (revision_before is null or revision_before >= 0),
  revision_after integer check (revision_after is null or revision_after >= 0),
  change_kind text not null check (change_kind in
    ('case_created','message_staged','message_confirmed','message_rejected',
     'resolution_staged','resolution_confirmed','reconciliation_confirmed',
     'product_updated','expiry_refused','ownership_denied','confirmation_rejected','pending_cancelled',
     'revision_conflict','event_conflict','snapshot_written','retention_purge')),
  outcome text not null check (outcome in ('applied','rejected','denied','conflict','expired','purged')),
  reason_code text,
  confirmation_fingerprint bytea check (confirmation_fingerprint is null or octet_length(confirmation_fingerprint) = 32),
  field_name text check (field_name is null or field_name ~ '^[a-z_]{1,50}$'),
  occurred_at timestamptz not null default now(),
  retain_until timestamptz not null,
  check (revision_after is null or revision_before is null or revision_after >= revision_before),
  check (retain_until >= occurred_at)
);
create index if not exists case_audit_case on case_store.case_audit (case_id, occurred_at desc);
create index if not exists case_audit_retention on case_store.case_audit (retain_until);

create table if not exists case_store.denial_counters (
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  window_start timestamptz not null,
  denials integer not null default 0 check (denials between 0 and 1000000),
  primary key (actor_key, window_start)
);
create index if not exists denial_counters_retention on case_store.denial_counters (window_start);

create table if not exists case_store.retention_runs (
  run_id bigint generated always as identity primary key,
  cutoff timestamptz not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  deleted_cases integer not null default 0 check (deleted_cases >= 0),
  deleted_messages integer not null default 0 check (deleted_messages >= 0),
  deleted_events integer not null default 0 check (deleted_events >= 0),
  deleted_audit_rows integer not null default 0 check (deleted_audit_rows >= 0),
  deleted_denial_counters integer not null default 0 check (deleted_denial_counters >= 0),
  outcome text not null check (outcome in ('completed','failed')),
  performed_by text not null default session_user
);
create index if not exists retention_runs_started on case_store.retention_runs (started_at desc);

-- The only deletion path (design 6.10 and 10.4). Up to ten batches of 500 cases per call.
create or replace function case_store.purge_expired(p_cutoff timestamptz)
returns table (deleted_cases integer, deleted_messages integer, deleted_events integer,
               deleted_audit_rows integer, deleted_denial_counters integer)
language plpgsql
security definer
set search_path = pg_catalog, case_store
as $$
declare
  victim_ids uuid[];
  n integer;
begin
  if p_cutoff is null or p_cutoff > now() - interval '30 days' then
    raise exception 'retention cutoff must be at least 30 days old';
  end if;
  deleted_cases := 0; deleted_messages := 0; deleted_events := 0;

  for batch in 1..10 loop
    select array_agg(s.case_id) into victim_ids
      from (select c.case_id from case_store.cases c
             where c.expires_at < p_cutoff
             order by c.expires_at
             limit 500
             for update skip locked) s;
    exit when victim_ids is null;

    -- Children first, so each count is exact; a cascade would hide them.
    delete from case_store.case_messages where case_id = any(victim_ids);
    get diagnostics n = row_count; deleted_messages := deleted_messages + n;
    delete from case_store.case_events where case_id = any(victim_ids);
    get diagnostics n = row_count; deleted_events := deleted_events + n;
    delete from case_store.cases where case_id = any(victim_ids);
    get diagnostics n = row_count; deleted_cases := deleted_cases + n;
    exit when cardinality(victim_ids) < 500;
  end loop;

  delete from case_store.case_audit where retain_until < now();
  get diagnostics deleted_audit_rows = row_count;
  delete from case_store.denial_counters where window_start < now() - interval '1 day';
  get diagnostics deleted_denial_counters = row_count;

  insert into case_store.retention_runs
    (cutoff, completed_at, deleted_cases, deleted_messages, deleted_events, deleted_audit_rows, deleted_denial_counters, outcome)
  values (p_cutoff, clock_timestamp(), deleted_cases, deleted_messages, deleted_events, deleted_audit_rows, deleted_denial_counters, 'completed');
  insert into case_store.case_audit (actor_key, change_kind, outcome, retain_until)
  values ('system:retention', 'retention_purge', 'purged', now() + interval '1 year');
  return next;
end
$$;

-- Grants and row security ship together, so neither can exist without the other.
revoke all on schema case_store from public;
revoke all on all tables in schema case_store from public;
revoke all on all sequences in schema case_store from public;
revoke all on function case_store.purge_expired(timestamptz) from public;

grant usage on schema case_store to clinova_runtime, clinova_purge;
grant execute on function case_store.purge_expired(timestamptz) to clinova_purge;
grant select, insert on case_store.cases, case_store.case_messages, case_store.case_events, case_store.denial_counters to clinova_runtime;
grant insert on case_store.case_audit to clinova_runtime;
-- Never expires_at, case_id, actor_key or created_at.
grant update (revision, log_revision, pending_kind, pending_revision, pending_payload, pending_created_at, resolutions,
              reconciled_revision, product, extraction_snapshot, extraction_log_revision, updated_at) on case_store.cases to clinova_runtime;
grant update (outcome_status, outcome_payload, resulting_revision, completed_at) on case_store.case_events to clinova_runtime;
grant update (denials) on case_store.denial_counters to clinova_runtime;
do $$
declare t text;
begin
  execute format('grant usage on sequence %s, %s to clinova_runtime',
    pg_get_serial_sequence('case_store.case_messages', 'message_row_id'), pg_get_serial_sequence('case_store.case_audit', 'audit_id'));
  foreach t in array array['cases', 'case_messages', 'case_events', 'case_audit', 'denial_counters', 'retention_runs'] loop
    execute format('alter table case_store.%I enable row level security', t);
    execute format('alter table case_store.%I force row level security', t);
    -- Forced row security also binds the owner, so the purge function needs this policy.
    execute format('drop policy if exists %I on case_store.%I', t || '_owner', t);
    execute format('create policy %I on case_store.%I for all to clinova_case_owner using (true) with check (true)', t || '_owner', t);
  end loop;
end $$;

drop policy if exists cases_select on case_store.cases;
create policy cases_select on case_store.cases for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists cases_insert on case_store.cases;
create policy cases_insert on case_store.cases for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists cases_update on case_store.cases;
create policy cases_update on case_store.cases for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

drop policy if exists messages_select on case_store.case_messages;
create policy messages_select on case_store.case_messages for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists messages_insert on case_store.case_messages;
create policy messages_insert on case_store.case_messages for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

drop policy if exists events_select on case_store.case_events;
create policy events_select on case_store.case_events for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists events_insert on case_store.case_events;
create policy events_insert on case_store.case_events for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists events_update on case_store.case_events;
create policy events_update on case_store.case_events for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

drop policy if exists denial_select on case_store.denial_counters;
create policy denial_select on case_store.denial_counters for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists denial_insert on case_store.denial_counters;
create policy denial_insert on case_store.denial_counters for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
drop policy if exists denial_update on case_store.denial_counters;
create policy denial_update on case_store.denial_counters for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

drop policy if exists audit_insert on case_store.case_audit;
create policy audit_insert on case_store.case_audit for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
-- No SELECT, UPDATE or DELETE policy on case_audit, and no DELETE policy for the runtime anywhere.

reset role;
