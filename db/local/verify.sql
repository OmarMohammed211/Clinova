-- Access checks for clinova_dev. Run as postgres after setup.sql, and again after
-- adding or removing a person. Uses temporary synthetic logins; everything is rolled back.
-- Success is the message "PASS: Clinova access checks". Any ERROR means a check failed.
begin;
do $$
declare
  a uuid; b uuid; adm uuid; drug uuid; draft_version timestamptz; n int; bad text; who text; owner name := session_user;
begin
  if current_database() <> 'clinova_dev' then raise exception 'Connect to clinova_dev first'; end if;

  -- Every rule must still be exactly as setup created it.
  select string_agg(d.change, '; ') into bad from (
    select 'missing: ' || item as change from (select item from auth.security_baseline except select item from auth.security_rules) x
    union all
    select 'added: ' || item from (select item from auth.security_rules except select item from auth.security_baseline) y) d;
  if bad is not null then raise exception 'FAIL: access rules changed since setup: %', bad; end if;

  -- The safety API login: no memberships, no elevated rights, no access to any table.
  if exists (select 1 from pg_catalog.pg_roles r where r.rolname = 'clinova_runtime' and
      (not r.rolcanlogin or r.rolinherit or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
       or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid))) then
    raise exception 'FAIL: clinova_runtime has unexpected rights';
  end if;
  select string_agg(c.oid::regclass::text, ', ') into bad
    from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace
    where s.nspname !~ '^pg_' and s.nspname <> 'information_schema' and (
      case when c.relkind in ('r','p','v','m','f') then
        has_table_privilege('clinova_runtime', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege('clinova_runtime', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
      when c.relkind = 'S' then has_sequence_privilege('clinova_runtime', c.oid, 'USAGE,SELECT,UPDATE')
      else false end);
  if bad is not null then raise exception 'FAIL: clinova_runtime can reach %', bad; end if;
  if has_schema_privilege('clinova_runtime', 'auth', 'USAGE,CREATE')
     or has_function_privilege('clinova_runtime', 'auth.uid()', 'EXECUTE')
     or has_function_privilege('clinova_runtime', 'public.confirm_clinical_record(text,uuid,timestamptz,boolean,text)', 'EXECUTE')
     or has_function_privilege('clinova_runtime', 'public.review_pharmacist_feedback(uuid,text,boolean)', 'EXECUTE') then
    raise exception 'FAIL: clinova_runtime can reach identity or approval functions';
  end if;
  if has_database_privilege('public', current_database(), 'CONNECT,CREATE,TEMPORARY') then
    raise exception 'FAIL: PUBLIC still has rights on this database';
  end if;

  -- Real people: every identity needs an ordinary login that is a member of authenticated only.
  select string_agg(u.login_name, ', ') into bad from auth.users u
    left join pg_catalog.pg_roles r on r.rolname = u.login_name
    where r.oid is null or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
      or (select array_agg(m.roleid) from pg_catalog.pg_auth_members m where m.member = r.oid)
         is distinct from array[to_regrole('authenticated')::oid];
  if bad is not null then raise exception 'FAIL: missing or unsafe login for: %', bad; end if;

  -- Temporary synthetic people.
  create role clinova_verify_a login in role authenticated;
  create role clinova_verify_b login in role authenticated;
  create role clinova_verify_admin login in role authenticated;
  create role clinova_verify_outsider login in role authenticated;
  insert into auth.users(login_name) values ('clinova_verify_a') returning id into a;
  insert into auth.users(login_name) values ('clinova_verify_b') returning id into b;
  insert into auth.users(login_name) values ('clinova_verify_admin') returning id into adm;
  insert into public.clinova_roles(user_id, role) values (a, 'pharmacist'), (b, 'pharmacist'), (adm, 'administrator');

  set local session authorization clinova_verify_a;
  insert into public.clinical_drugs(rxcui, generic_name, source, source_reference)
    values ('999999999', 'SYNTHETIC VERIFY', 'synthetic', 'not a clinical source')
    returning id, updated_at into drug, draft_version;

  begin
    update public.clinical_drugs set verification_status = 'verified' where id = drug;
    raise exception 'FAIL: a pharmacist marked a record verified directly';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from auth.users;
    raise exception 'FAIL: a pharmacist can read the identity table';
  exception when insufficient_privilege then null; end;
  begin
    set local role clinova_verify_b;
    raise exception 'FAIL: a pharmacist became another pharmacist';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', b::text, true);
  if auth.uid() is distinct from a then raise exception 'FAIL: a session setting changed who is acting'; end if;
  set local role authenticated;
  if auth.uid() is distinct from a then raise exception 'FAIL: SET ROLE changed who is acting'; end if;

  -- Nobody without the pharmacist role may approve, including the administrator accounts.
  foreach who in array array['clinova_verify_admin', 'clinova_verify_outsider', 'clinova_runtime', owner::text] loop
    execute format('set local session authorization %I', who);
    begin
      perform public.confirm_clinical_record('clinical_drugs', drug, draft_version, true, null);
      raise exception 'FAIL: % approved a clinical record', who;
    exception when insufficient_privilege then null;
      when raise_exception then if sqlerrm <> 'Pharmacist role required' then raise; end if;
    end;
  end loop;

  set local session authorization clinova_verify_outsider;
  select count(*) into n from public.clinical_drugs;
  if n <> 0 then raise exception 'FAIL: a login without a Clinova role can read clinical records'; end if;

  -- The real path works and is recorded under the right person.
  set local session authorization clinova_verify_b;
  perform public.confirm_clinical_record('clinical_drugs', drug, draft_version, true, 'synthetic check');
  execute format('set local session authorization %I', owner);
  if not exists (select 1 from public.clinical_drugs where id = drug and verification_status = 'verified' and verified_by = b)
     or not exists (select 1 from public.clinical_audit_log where record_id = drug::text and operation = 'UPDATE'
                    and actor_id = b and database_session_user = 'clinova_verify_b') then
    raise exception 'FAIL: the approval was not recorded under the approving pharmacist';
  end if;
  raise notice 'PASS: Clinova access checks';
end $$;
rollback;
