# Supabase setup and approval boundaries

> **Not the current local setup.** Local development uses [plain PostgreSQL with pgAdmin](local-postgresql.md). This page is kept for a possible return to Supabase.

Review [database architecture](database.md) first. Stage 1 is schema-free: it does not apply migrations, reset databases or grant clinical-table access. Its [out-of-band runtime-role procedure](phase1.5-stage1-runbook.md#4-local-database-provisioning--operator-only) requires an operator-approved disposable local stack and a password set interactively. Migration authority must never enter the backend environment.

After that provisioning, inject only protected runtime connection settings and run `npm run test:postgres` explicitly. `npm test` stays offline. The live suite fails on missing configuration and refuses non-loopback targets. On 2026-11-08 it passed 1/1 on the local stack (`psql 17.11`, `server_version_num=170011`), including role policy, actor cleanup, denial and recycling; the operator negatives passed 15/15 and Stage 1 was accepted the same day. See [current evidence](phase1.5-stage1-verification.md).

## Existing clinical migration setup — separate operator decision

The commands below are for initial clinical-schema setup, **not Stage 1 acceptance steps**. They modify infrastructure/data. Choose a new development stack, confirm its identity and backup policy, and obtain operator approval before running them. Do not initialize over an existing `supabase/config.toml`.

Install the Supabase CLI and Docker using official instructions. Only on the approved local target:

```sh
# If this checkout has no supabase/config.toml, initialize CLI configuration first.
supabase init
supabase start
```

**STOP before any reset.** `supabase db reset` destroys local development data, reapplies migrations and runs the synthetic seed. It is not authorized by the Stage 1 plan or by a test failure. Obtain a separate explicit reset decision, including target and data-loss acknowledgement, before using that command.

Verify migration history and role/RLS behavior on the local Supabase instance. The seed file has placeholder records only, is unverified, and must never be used for clinical decisions. No clinical facts are included.

## Remote development project — blocked until separately authorized

Linked-cloud verification is currently blocked by missing protected management access and is outside the local Stage 1 run. Do not use a Supabase API/service-role key as a direct database password, or provide management credentials to the safety runtime. Only after separate operator authorization and supported protected CLI authentication may the operator link/inspect the intended development project:

```sh
supabase link --project-ref <PROJECT_REF>
supabase db push --dry-run
```

Review the dry-run and obtain migration-application approval separately before `supabase db push`. Do not infer permission to push from permission to inspect/link.

`db push` applies migrations; it does not automatically seed your remote project. Never run the synthetic seed in production. Under the same approved migration scope, verify migration status using `supabase migration list`, then obtain any separate administrator/user provisioning approval described in [database architecture](database.md) and test with ordinary authenticated users. The clinical Supabase-user model is separate from Stage 1 signed workflow actors; production privacy/security safeguards remain incomplete.

No credentials or access tokens should be committed to this repository. Do not share project keys or tokens in chat.
