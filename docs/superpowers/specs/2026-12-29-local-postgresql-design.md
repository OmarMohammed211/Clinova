# Local PostgreSQL instead of Supabase

**Status:** Approved and built in the repository, 2026-12-29. Not yet run on the operator's server.
**Chosen by the operator:** move the safety API and the clinical tables (option B); one database login per pharmacist (choice 1).

## Intent

Run Clinova's database on the installed PostgreSQL 18.6, managed with pgAdmin, "for now". My reading of why: a simpler local setup without Docker or Supabase. The change must stay reversible.

**Goals**
- The safety API's readiness check passes against local PostgreSQL.
- The clinical tables work in pgAdmin with their existing role, approval and audit rules.
- The database itself verifies which pharmacist is acting.

**Non-goals:** a web app or sign-in screen, connecting the API to clinical tables, Stage 2 case tables, moving existing data, remote access, vector search, any clinical recommendation.

**Would count as failure:** weaker approval rules than today, a password in Git or chat, changes to other databases on the server, any contact with the linked cloud project, or real patient data.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Small compatibility layer; original migrations unchanged | Supabase names such as `authenticated` remain in a non-Supabase database | **My call:** least new security code, easy to reverse |
| Rewrite the migrations with native names | Cleaner names, but re-creates and re-tests every access rule | Rejected for a "for now" move |
| Identity from a shared app login | Suits a future app, but one leaked password can approve as anyone | Rejected by the operator |
| Identity from each person's database login | Logins are created by hand; a future app needs its own design | **Chosen by the operator** |

## Design

### Identity

`auth.users` holds an ID and a unique `login_name`. `auth.uid()` returns the ID whose `login_name` equals `session_user`, the account PostgreSQL authenticated. `SET ROLE` and session settings cannot change it. Ordinary users cannot read `auth.users`.

### Roles

| Role | Can log in | Purpose |
|---|---|---|
| `postgres` | Yes | Setup only. Bypasses access rules and can act as anyone |
| `clinova_runtime` | Yes | Safety API. No memberships and no table access |
| One login per person | Yes | Member of `authenticated`; rights come from `clinova_roles` |
| `authenticated` | No | Holds the grants the migrations define |
| `anon`, `service_role` | No | Exist only because the migrations name them; no members, no RLS bypass |

Roles are shared by the whole PostgreSQL server. If one of these names already exists with login, superuser, bypass or creation rights it should not have, setup stops without changing anything.

To remove someone, disable their login. Do not delete and recreate the name: a new login with the same name would inherit the old identity.

### Files

| File | Purpose |
|---|---|
| `db/local/bootstrap.sql` | Hand-written: safety guards, roles, `auth` schema, database privileges |
| `db/local/baseline.sql` | Added after review: records every access rule so `verify.sql` can report any change |
| `db/local/build.mjs` | Joins the bootstrap, the two migrations and the baseline into `setup.sql`. Removes the single `create extension ... vector` line and fails unless it appears exactly once |
| `db/local/setup.sql` | Generated. The one file run in pgAdmin |
| `db/local/verify.sql` | Access checks, run as `postgres`; everything is rolled back |
| `docs/local-postgresql.md` | Step-by-step pgAdmin guide |
| `tests/database/local-setup.test.js` | Offline tests |

`setup.sql` runs in one transaction. It refuses any database not named `clinova_dev`, and refuses to run twice. It revokes `PUBLIC` access to that database and grants `CONNECT` only to `authenticated` and `clinova_runtime`. It contains no passwords.

No change to `src/`, `supabase/`, `package.json` or n8n.

### Operator steps

1. In pgAdmin, create the database `clinova_dev`.
2. Run `setup.sql` in it.
3. Set the `clinova_runtime` password (at least 24 characters) in pgAdmin.
4. Create a login per person as a member of `authenticated`, then add the matching `auth.users` and `clinova_roles` rows using the guide's snippet.
5. Run `verify.sql`.
6. Run `npm run test:postgres` with host `127.0.0.1`, port `5432`, database `clinova_dev`, SSL mode `disable`. The password goes in at a hidden prompt.
7. Optional: set `listen_addresses` to `localhost` and restart PostgreSQL. This affects every database on the server, so skip it if anything connects remotely.

## Verification

**Offline (`npm test`), using in-memory PostgreSQL**
- `setup.sql` matches a fresh build from its sources.
- Setup refuses the wrong database, a second run and an unsafe existing role.
- A pharmacist can draft and approve; the approval and audit rows name the right person.
- An outsider, an administrator without the pharmacist role, `postgres` and `clinova_runtime` cannot approve.
- Direct status edits, session-setting spoofing and switching to another person's role fail.
- `clinova_runtime` has no rights on `auth`, `public` tables or sequences.

**On the real server:** `verify.sql` repeats the access checks with temporary synthetic logins, then `test:postgres` checks the runtime role.

**Feasibility already checked:** a throwaway in-memory PostgreSQL 18.6 run applied both original migrations unchanged except for the vector line, and the approval, impersonation and spoofing cases above behaved as designed. The real server has not been tested.

## Known limits

- `postgres` can bypass every rule. Use it only for setup.
- The API's readiness check skips the schema named `auth`. `verify.sql` and the offline tests cover that gap here; the check itself is unchanged.
- An administrator can grant themselves the pharmacist role and approve. That is also today's rule; the grant is audited.
- A pharmacist can approve their own draft. That is today's rule and stays as it is.
- `src/db/supabase.js` stays in the repo, unused, and does not work with this database.
- Local connections are unencrypted, which the configuration allows only for this computer.

## Documentation and rollback

Update `.env.example`, the Stage 1 runbook, `docs/database.md`, `docs/supabase-setup.md` and `CURRENT_STATE.md`. Record the decision in `docs/decisions/`. The frozen Stage 2 design names Supabase on PostgreSQL 17 as its test environment; that revision is drafted and signed separately, before G2.

**Rollback:** drop `clinova_dev` and the roles setup created. The Supabase files are untouched.

## Left to the builder

Exact SQL wording, error messages, and test names.
