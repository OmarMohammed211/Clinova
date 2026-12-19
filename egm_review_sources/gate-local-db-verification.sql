-- Read-only verification of the provisioned local foundation (primary agent, 2026-11-08).
-- Prints labeled facts only: role attributes, membership count, effective privileges,
-- and whether a password hash exists. Never prints credential material.
SELECT 'attr|canlogin=' || rolcanlogin::text
       || ',inherit=' || rolinherit::text
       || ',super=' || rolsuper::text
       || ',createdb=' || rolcreatedb::text
       || ',createrole=' || rolcreaterole::text
       || ',replication=' || rolreplication::text
       || ',bypassrls=' || rolbypassrls::text
  FROM pg_roles WHERE rolname = 'clinova_runtime';

SELECT 'members|' || count(*)::text
  FROM pg_auth_members m
  JOIN pg_roles g ON g.oid = m.member
 WHERE g.rolname = 'clinova_runtime';

SELECT 'temp_priv|' || has_database_privilege('clinova_runtime','postgres','TEMPORARY')::text;
SELECT 'create_public|' || has_schema_privilege('clinova_runtime','public','CREATE')::text;
SELECT 'usage_public|' || has_schema_privilege('clinova_runtime','public','USAGE')::text;
SELECT 'connect_db|' || has_database_privilege('clinova_runtime','postgres','CONNECT')::text;
SELECT 'schema_owner|' || COALESCE((SELECT 'yes'::text FROM pg_namespace WHERE nspname = 'clinova_runtime'), 'no');
SELECT 'has_password|' || COALESCE((SELECT (rolpassword IS NOT NULL)::text FROM pg_authid WHERE rolname = 'clinova_runtime'), 'role-missing');
