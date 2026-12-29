# Local PostgreSQL instead of Supabase, for now

**Approved by the operator:** 2026-12-29

**Context.** The safety API already uses PostgreSQL directly. PostgreSQL 18.6 and pgAdmin are installed; Supabase needs Docker. The clinical migrations depend on Supabase's identity table, function and roles.

**Options.** Move only the API; move the API and clinical tables (chosen); install PostgreSQL 17. For identity: one database login per person (chosen) or one shared app login.

**Rationale.** PostgreSQL verifies each person, so an approval cannot be made under another ordinary login. The original migrations stay unchanged, which keeps a return to Supabase possible.

**Security and privacy.** Synthetic data only. `clinova_runtime` still has no table access. The `postgres` login bypasses all rules and is for setup only. Local connections are unencrypted.

**Rejected.** A shared app login, because one leaked password could approve as anyone. Rewriting the migrations with native names, because every access rule would need rebuilding.

**Tests affected.** `tests/database/local-setup.test.js` and `db/local/verify.sql` are new; `npm run test:postgres` now also has PostgreSQL 18.6 evidence. See the [current state](../project/CURRENT_STATE.md).

**Not decided here.** The frozen Stage 2 design names Supabase on PostgreSQL 17 as its test environment. Changing it needs a new revision and sign-off before G2. *Done later the same day: design revision 8.*
