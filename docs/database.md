# Database architecture and operations

**Status:** migrations and utilities are implemented. The user reported applying the first two migrations to a development Supabase project; live authorization and application integration have not been validated. The software remains unvalidated for clinical use. Do not use real patient data until clinical, privacy, security, retention and operational reviews are complete.

## Migration order

1. `20261031000100_foundation.sql` creates restricted foundational evidence tables.
2. `20261031000200_clinical_database.sql` enables pgvector and creates the requested schema. It renames the foundation's earlier `pharmacist_feedback` to `claim_feedback`, preserving its data. Both migrations must be applied in order and only once via Supabase's migration tooling. The old evidence tables remain restricted and are included in auditing.

## Main tables

- `clinical_drugs`: RxCUI plus a version, content fields and verification metadata. `(rxcui, version)` is unique. An optional `supersedes_id` must reference the same RxCUI. Generic names are not unique: different products and formulations may share names.
- `drug_interactions`: pairs are ordered lexicographically by RxCUI by a trigger, swapping their corresponding names as well. A pair and version are unique; a self-pair is rejected. Grades and severity are never inferred or calculated.
- `pharmacist_feedback`: immutable submissions tied to an authenticated submitter. Only a separate explicit pharmacist review can change the review status; acceptance does **not** modify or verify the drug.
- `clinical_queries`: access is limited to the authenticated pharmacist who created the row. Telegram IDs are text to avoid JavaScript integer precision loss; they are not authentication or proof of identity. The application must securely bind Telegram identities to Supabase users before implementing this flow.
- `drug_source_records`: append-only, source-specific snapshots. Multiple conflicting snapshots coexist; no trigger resolves conflicts or promotes a source into clinical facts. Check licensing before storing or redistributing raw content.
- `clinical_confirmations`: append-only pharmacist identity and exact draft snapshot at confirmation. `clinical_audit_log`: append-only metadata for insert/update/delete on all clinical and foundation tables, role changes, and confirmation records. Drug/interaction changes include before/after images; patient queries, feedback and raw-source content are **not** duplicated into the audit log. Clinical notes may appear in drug audit images: never put patient identifiers in them.

A verified record is immutable. To change it, insert a new draft version and have a pharmacist explicitly confirm that version. The schema permits multiple verified versions and does not automatically determine which is current, safe or applicable. Consumers must not select the highest version, merge records, or display a verification badge as an endorsement for unrelated product/indication/source content without an explicitly designed applicability and supersession policy. Source snapshots added later are not retroactively part of a previous confirmation.

`vector` is installed in the `extensions` schema when possible. There are no embeddings, models, vector indexes or retrieval pipeline yet. Future embeddings should reference source-specific passages and inherit their access controls, provenance and licensing requirements. Structured drug records and source passages must be retrieved together. Exact SQL lookups and deterministic rules remain authoritative for applicable renal cutoffs and interaction pairs; vector search only finds additional candidate passages and must never decide a dose, grade, verification status or absence of an interaction. See [architecture](architecture.md).

## Roles, access and trust boundaries

`clinova_roles` associates an existing Supabase Auth user with `pharmacist` and/or `administrator`. A pharmacist can read clinical records, write drafts, submit feedback, store source snapshots and explicitly review. An administrator manages role assignments and can read the audit log, but is **not** automatically a pharmacist and cannot review or read patient queries by virtue of the administrator role alone. Role changes are audited. Only the query creator, while a pharmacist, can read their queries. There is currently no end-user deletion or retention workflow; design one before patient use.

`anon` has no table access. Application access uses an authenticated Supabase user JWT, RLS and column grants. Direct setting of verification/review metadata is not granted. Service-role table privileges are revoked on the new tables: use user-scoped requests instead. Supabase's service-role, database owner, superuser, privileged SQL editor and migration operators are trusted infrastructure: they can bypass RLS or change database code/privileges. Protect and audit those credentials separately. Database triggers and audit records cannot defend against a malicious owner disabling or replacing them, `TRUNCATE`, or a compromised platform. Configure platform/database audit logs and backups separately.

To bootstrap the first administrator, a trusted database operator must first create an actual Supabase Auth user, then perform a **one-time role assignment** using that user's real UUID (not a Telegram ID). This is access provisioning, not manual schema creation. An existing administrator can subsequently grant pharmacist/administrator roles. Review administrator membership carefully: an administrator can grant themselves the pharmacist role. Do not place role grants or privileged credentials in a client app.

```sql
-- Run only in a trusted SQL environment after replacing the value with the real Auth user UUID.
insert into public.clinova_roles (user_id, role)
values ('<AUTH_USER_UUID>'::uuid, 'administrator');
```

## Review flow

1. Authenticate a pharmacist and create a `draft`. Show the complete content and applicable evidence; drafts and source records are not verified facts.
2. Preserve the exact `updated_at` returned by PostgreSQL as a string, including microseconds. Do not round-trip it through a JavaScript `Date`. After any draft edit, refresh it and require a new review.
3. Call `confirm_clinical_record` as that authenticated pharmacist with `p_entity_type`, `p_id`, `p_expected_updated_at`, `p_confirm = true` and an optional review note. The function locks the row, requires source and source reference, records a draft snapshot, and atomically marks the exact draft verified. Missing/stale versions and unauthorized users fail. A verified record cannot be modified or deleted; create a new draft version.
4. Call `review_pharmacist_feedback` with a pending feedback ID, `accepted` or `rejected`, and explicit confirmation. Even accepted feedback is not an approved clinical change. It can inform a separately created and separately confirmed draft.

The database checks the presence of source/reference, not their validity, licensing, completeness or clinical applicability. A verified badge reflects a pharmacist's action, not proof that the content is correct. Review interfaces, clinical validation and source-passage-level support remain to be implemented. A pharmacist can currently review their own submissions; independent review policy is not enforced.

## Supabase adapter

`src/db/supabase.js` is a small user-scoped PostgREST client. Supply the HTTPS Supabase origin, public/publishable or anon key, and a current authenticated user's access token. It rejects obvious service-role credentials; token decoding is a guardrail, not verification—Supabase validates the JWT. It never logs request content. Do not expose user tokens, patient data or secrets in workflow exports, URLs or logs. Network calls reject redirects and use a timeout.

The adapter has helpers for drafts, sources, feedback, query records and explicit review RPCs. Draft updates use `id` plus the exact `updated_at`; no matching row raises a conflict error. RLS is the authoritative access control. The adapter does not yet authenticate Telegram users, validate clinical data, resolve source applicability or deliver responses.

## Tests and limitations

`npm ci && npm test` runs migration/RLS/trigger tests against in-process PGlite PostgreSQL with pgcrypto, pgvector, and minimal Supabase auth-role shims, plus mocked adapter tests. These tests do not emulate Supabase Auth, PostgREST, networking, platform grants or deployment exactly. Run local Supabase integration tests and a security review before connecting a real project. Test backup, restore, retention/deletion, source licensing, monitoring and privileged access independently.
