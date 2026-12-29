-- Local PostgreSQL stand-in for the Supabase pieces the clinical migrations expect.
-- Synthetic data only. Contains no passwords. Source for setup.sql: do not run alone.
do $$
declare r record;
begin
  if current_database() <> 'clinova_dev' then
    raise exception 'Clinova setup only runs in a database named clinova_dev (connected to %)', current_database();
  end if;
  if not (select rolsuper from pg_catalog.pg_roles where rolname = current_user) then
    raise exception 'Clinova setup needs the postgres administrator login';
  end if;
  if to_regnamespace('auth') is not null or to_regclass('public.drug_concepts') is not null then
    raise exception 'Clinova setup has already run in this database';
  end if;

  -- Roles are shared by the whole server: reuse a safe one, never alter an unsafe one.
  for r in select * from pg_catalog.pg_roles where rolname in ('anon', 'authenticated', 'service_role', 'clinova_runtime') loop
    if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
       or r.rolcanlogin <> (r.rolname = 'clinova_runtime')
       or (r.rolname = 'clinova_runtime' and r.rolinherit)
       or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid) then
      raise exception 'Role % already exists with unexpected rights; review it before running setup', r.rolname;
    end if;
  end loop;
  if to_regrole('anon') is null then create role anon nologin; end if;
  if to_regrole('authenticated') is null then create role authenticated nologin; end if;
  if to_regrole('service_role') is null then create role service_role nologin; end if;
  if to_regrole('clinova_runtime') is null then create role clinova_runtime login noinherit; end if;
end $$;

revoke all on database clinova_dev from public;
grant connect on database clinova_dev to authenticated, clinova_runtime;
revoke all on schema public from public;
grant usage on schema public to authenticated, clinova_runtime;

create schema auth;
revoke all on schema auth from public;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  -- PostgreSQL lowercases unquoted login names, so a capital here would never match.
  login_name name not null unique check (login_name::text ~ '^[a-z][a-z0-9_]*$')
);

-- Identity is the login PostgreSQL authenticated. SET ROLE and settings cannot change it.
create function auth.uid() returns uuid
language sql stable security definer set search_path = pg_catalog
as $$ select id from auth.users where login_name = session_user $$;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
