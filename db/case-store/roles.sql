-- Operator procedure: creates the two case-store roles. Run as the administrator,
-- before the case_store migration. Contains no passwords; neither role can log in.
-- Roles are shared by the whole server. The migration refuses roles with unexpected rights.
do $$
begin
  if to_regrole('clinova_case_owner') is null then create role clinova_case_owner nologin noinherit; end if;
  if to_regrole('clinova_purge') is null then create role clinova_purge nologin noinherit; end if;
end $$;
