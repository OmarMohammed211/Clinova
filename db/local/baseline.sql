-- Records every access rule setup created, so verify.sql can report any later change.
create table auth.security_baseline (item text primary key);
create view auth.security_rules as
with s as (select oid, nspname, nspacl, nspowner from pg_catalog.pg_namespace
           where nspname !~ '^pg_' and nspname <> 'information_schema'),
rel as (select c.*, s.nspname from pg_catalog.pg_class c join s on s.oid = c.relnamespace where c.relkind in ('r','p','v','m','f','S')),
fn as (select p.*, s.nspname from pg_catalog.pg_proc p join s on s.oid = p.pronamespace
       where not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')),
who as (select 0::oid as oid, 'PUBLIC'::text as name union all select oid, rolname::text from pg_catalog.pg_roles)
select format('row security on %I.%I: enabled=%s forced=%s', nspname, relname, relrowsecurity, relforcerowsecurity) as item from rel where relkind in ('r','p')
union select format('%s may %s on %I.%I', w.name, a.privilege_type, nspname, relname) from rel
  cross join lateral aclexplode(coalesce(relacl, acldefault(case when relkind = 'S' then 's' else 'r' end::"char", relowner))) a join who w on w.oid = a.grantee
union select format('%s may %s on %I.%I column %I', w.name, a.privilege_type, nspname, relname, t.attname) from rel
  join pg_catalog.pg_attribute t on t.attrelid = rel.oid cross join lateral aclexplode(t.attacl) a join who w on w.oid = a.grantee
union select format('%s may %s on schema %I', w.name, a.privilege_type, nspname) from s
  cross join lateral aclexplode(coalesce(nspacl, acldefault('n', nspowner))) a join who w on w.oid = a.grantee
union select format('%s may %s function %s', w.name, a.privilege_type, fn.oid::regprocedure) from fn
  cross join lateral aclexplode(coalesce(proacl, acldefault('f', proowner))) a join who w on w.oid = a.grantee
union select format('function %s owner %s definition %s', fn.oid::regprocedure, pg_get_userbyid(proowner), md5(pg_get_functiondef(fn.oid))) from fn where prokind in ('f','p')
union select format('policy %I on %I.%I: %s %s %s using %s check %s', policyname, schemaname, tablename, permissive, cmd, roles, md5(coalesce(qual, '')), md5(coalesce(with_check, ''))) from pg_catalog.pg_policies
union select format('trigger %I on %I.%I: state=%s %s', tgname, nspname, relname, tgenabled, md5(pg_get_triggerdef(t.oid))) from pg_catalog.pg_trigger t join rel on rel.oid = t.tgrelid where not tgisinternal
union select format('constraint %I on %I.%I: %s', conname, nspname, relname, pg_get_constraintdef(k.oid)) from pg_catalog.pg_constraint k join rel on rel.oid = k.conrelid
union select format('role %s: login=%s super=%s bypassrls=%s createrole=%s createdb=%s replication=%s', rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication)
  from pg_catalog.pg_roles where rolname in ('anon', 'authenticated', 'service_role', 'clinova_runtime')
union select format('role %s is a member of %s', m.member::regrole, m.roleid::regrole) from pg_catalog.pg_auth_members m
  where m.member::regrole::text in ('anon', 'authenticated', 'service_role', 'clinova_runtime');
insert into auth.security_baseline select item from auth.security_rules;
