# Applying migrations

Review `docs/database.md` first. The commands below modify a database; choose a **new development project** and back it up before pushing to any existing project. The migrations have not been applied by this repository change.

## Local Supabase

Install the Supabase CLI and Docker using the official instructions. From the repository root:

```sh
# If this checkout has no supabase/config.toml, initialize CLI configuration first.
supabase init
supabase start
# Applies migrations and the synthetic supabase/seed.sql to the local development DB.
# WARNING: db reset destroys data in that local development DB.
supabase db reset
```

Verify migration history and role/RLS behavior on the local Supabase instance. The seed file has placeholder records only, is unverified, and must never be used for clinical decisions. No clinical facts are included.

## Remote development project

With the Supabase CLI authenticated through its supported login, link the intended project and inspect the pending migrations:

```sh
supabase link --project-ref <PROJECT_REF>
supabase db push --dry-run
supabase db push
```

`db push` applies migrations; it does not automatically seed your remote project. Never run the synthetic seed in production. Verify migration status using `supabase migration list`, then provision the initial administrator as described in `docs/database.md` and test with ordinary authenticated users. Real authentication, Telegram-to-user identity binding and production privacy/security safeguards are not implemented.

No credentials or access tokens should be committed to this repository. Do not share project keys or tokens in chat.
