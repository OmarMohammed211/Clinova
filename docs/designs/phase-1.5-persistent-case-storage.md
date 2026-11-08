# Phase 1.5: Persistent Case Storage and Backend Reliability

* **Author:** omarmohamed211
* **Status:** Proposed (reconstructed planning baseline)
* **Date:** 2026-11-05

> **Reconstruction notice:** Rebuilt on 2026-11-05 with the author's approval after an accidental overwrite. No tracked Git version of the original RFC was found. This is a reconstruction from the intact [approved concepts brief](../../concepts_brief.md), not an exact recovery of the original RFC. The source brief's body, starting at Overview, is reproduced unchanged below.
>
> **Stage 1 reference:** The separate [signed actor assertion and Postgres foundation design](./phase-1.5-stage1-actor-assertion-postgres-foundation.md) records the author's later refinements and temporary Stage 1 limits. Use that document for the Stage 1 signing contract, Cloud preflight, temporary storage and replay behavior; its reconciliation explains the differences from this broader baseline. Reconstruction does not authorize implementation or claim new verification results.

## Overview

Phase 1.5 moves the safety bot's case state out of process memory and into Supabase/Postgres. Today two in-memory maps hold case ownership, revisions, pending confirmations, resolutions, reconciliation and expiry. A restart erases all of it. The goal is a case that survives a restart, remains readable only by the Telegram actor who owns it, rejects stale or forged confirmations, and writes an audit record for every security-relevant change. The backend must fail closed when the database is unavailable and must never pretend that an in-memory write was persisted. Clinical recommendations stay disabled and only synthetic data is allowed.

The first review found one unresolved contradiction at the trust boundary, one undecided database access path, and a state model larger than the concept admitted. Those are resolved in this brief. The remaining blocker is external: the linked cloud project has no management credential, so cloud verification cannot run yet.

## Analysis

### 1. The isolation guarantee now has an ingress proof

The API authenticates every caller with one shared bearer token. The Telegram actor (`chat_id`, `user_id`) is read from the request body. `docs/phase1-integration.md` already records that any party holding the token can impersonate an allowlisted user. Adding RLS does not fix this: the database will faithfully isolate rows by whatever actor string the caller asserts.

Two different risks are being conflated:

- **Application correctness:** a normal user cannot read or change another user's case UUID. This is achievable with an owner column, a canonical actor key and conditional queries.
- **Security against a stolen or misused API token:** this requires the ingress to prove the actor, not just assert it. With the current shared token and an unchanged n8n workflow, the backend cannot tell a legitimate `user_id` from a forged one.

**Chosen: add a minimal ingress proof.** The existing n8n decoder node emits a signed actor assertion. It signs a canonical string of `user_id`, `chat_id`, Telegram `message_id` and a timestamp with HMAC-SHA256 using a secret held outside the exported workflow. The HTTP node sends the signature and timestamp. The backend verifies the signature, the timestamp window and the allowlist before any case operation. The shared API bearer token stays as a transport credential, but a leaked token alone can no longer forge another actor. A full n8n compromise can still sign assertions; that residual risk is accepted and documented.

**Rejected: keep the workflow unchanged.** It would make isolation an application-correctness property under a trusted caller and leave the shared-token impersonation risk in place. The minimal ingress change is now in scope because it is the only way to make per-user isolation a real boundary.

### 2. The database access path is direct Postgres

The only existing database client, `src/db/supabase.js`, is a PostgREST adapter. It requires an authenticated end-user JWT with a UUID `sub` and `role: "authenticated"`, and it rejects service and secret keys. The clinical migration also revokes `service_role` and bases its policies on `auth.uid()`.

The chosen model is one dedicated backend account with its own password. **Chosen: direct Postgres connection** through a dedicated `LOGIN` role with `NOBYPASSRLS`, `NOSUPERUSER`, `NOCREATEROLE`, `NOINHERIT`, explicit grants limited to the case tables and functions, TLS verification, a bounded pool, and a transaction-local actor setting. This adds one runtime dependency (`pg`), a protected connection credential, and pool and timeout configuration. It is the only path that can set the actor inside the same transaction as the write.

**Rejected: PostgREST with a security-definer function per transition.** It would need a replacement for the adapter's JWT guard and still needs a way to inject the actor. It also commits each HTTP call independently, so a transition that touches several tables cannot be atomic without collapsing everything into one function. The existing `src/db/supabase.js` stays for the clinical path and is not reused for case storage.

### 3. `auth.uid()` cannot represent a Telegram actor

Telegram IDs are decimal strings. `auth.uid()` is a UUID from a JWT. The clinical schema's actor columns reference `auth.users`, and its audit trigger writes `actor_id uuid`. A direct connection under one dedicated role has no JWT, so `auth.uid()` is null and every existing policy style would deny or silently return no rows.

Case tables must not depend on `auth.users` or `auth.uid()`. The canonical actor is a normalised text `user_id`, stored on the case row and compared inside the same query or transaction. `chat_id` is checked only to enforce a private chat and must equal `user_id`. The `case-session` pair-scope is collapsed into the same key so the application and the database cannot disagree. RLS is defence in depth behind the signed ingress assertion.

The current code disagrees with itself: `case-session.js` scopes by the pair `(chat_id, user_id)`, while `workflow-service.js` requires `chat_id === user_id` and scopes by `user_id`. The chosen `user_id` key removes that divergence.

### 4. Writes must be atomic, and the current design is not

A confirmed change touches the case row, the observation or resolution payload, the revision, the pending record, reconciliation state and the audit row. PostgREST commits each HTTP call independently. A multi-call sequence leaves the case visible in an intermediate state, and a crash between calls makes that state permanent.

Every mutation must be one transaction or one security-definer function that asserts all of the following in the same predicate:

- case ID
- expected revision
- pending token hash
- pending kind
- actor key
- `expires_at > database now()`

The affected-row count must be checked. A zero-row result is a typed conflict, not a success. Multi-call write sequences must be forbidden.

Concurrency has the same problem at the application layer. `stageResolution` reads, awaits extraction, then writes. `assess` reads, awaits multiple provider calls, then re-checks object identity. After persistence, object identity no longer works. The design needs one authoritative compare-and-swap on `revision`, a database guarantee of at most one pending change per case, and a defined loser outcome. The existing `invalid_input` status is the only compatible public result unless the renderer contract is deliberately changed.

### 5. The persisted state inventory is incomplete

The concept says "two maps", but the behaviour is split across three containers:

- `case-session.js`: cases, expiry, revision, pending message or resolution, resolutions, extraction session, and `messageOwners`.
- `workflow-service.js`: owner, expiry, revision, pending token, pending kind, product change, case field, reconciled revision and product attributes.

A restart that persists only the named list would lose:

- the ordered confirmed message log that feeds extraction
- message-ownership and duplicate-message protection
- pending `kind` (`observation`, `product`, `medications_reset`, `reconciliation`, `resolution`)
- the resolution payload and candidate values
- product attributes used by assessment criteria
- `reconciledRevision`, which gates `assess`
- the rule that non-reconciliation confirmations clear resolutions

The brief must define one authoritative case aggregate and map every current field to either a persisted column or a deliberately volatile value with a reason. The extraction session must be rebuilt from persisted messages without calling a nondeterministic extractor on restart. If extraction output is cached, the cache must be revision-bound and invalidated by new observations.

### 6. Confirmation tokens need a complete lifecycle

The current pending change exists in two places with different fields. The concept says tokens are bound to case, revision and kind but does not define:

- whether the token is hashed and how lookup works
- single-use consumption and the outcome of an exact retry
- what happens to a token after the case expires
- whether a rejected change clears the token and releases the message ID
- how a replayed Telegram message is distinguished from a forged confirmation

The strongest audit finding is that the existing audit trigger copies full old and new row images. Applied to a pending-token row, it would write the token into an immutable, administrator-readable table. Tokens must be stored hashed and must never appear in audit payloads, logs, error messages or metrics. Audit should record a token fingerprint and the transition, not the token.

Replay semantics must be explicit. A lost response after a committed confirmation is not forgery. The repository should store the consumed token, its resulting revision and its outcome, and return the recorded outcome for the same actor. It should fail for unknown, expired, superseded or other-actor tokens. Database uniqueness on `(case_id, token_hash)` and `(case_id, revision)` makes double application impossible.

### 7. Audit needs its own model, and "append-only" needs a stated limit

`clinical_audit_log` cannot represent a Telegram actor without a schema change: `actor_id` is a UUID tied to `auth.users`, and `database_session_user` would record the single backend role for every request. Reusing the clinical audit table would also mix case metadata into a table documented as clinical-only.

A dedicated case audit table is the safer choice. It must record at minimum:

- case creation
- message or resolution staging
- confirmation, rejection and replay rejection
- reconciliation
- expiry refusal
- cross-actor denial
- failed writes

Columns should include actor key, case ID, revision before and after, change kind, outcome, reason code and timestamp. Confirmation tokens and clinical payloads must not be copied. If reconstruction needs clinical detail, use a separate event log with an explicit access policy, not the operator-readable audit table.

Append-only triggers plus revoked `UPDATE` and `DELETE` protect against ordinary application users. They do not protect against the table owner, a migration role, `TRUNCATE` or a role with DDL. **Chosen:** the migration role owns the tables; the runtime role has no DDL, no `TRUNCATE` and no `UPDATE` or `DELETE` on audit. Expired cases and audit rows are retained for 30 days after `expires_at`, then a privileged, separately audited maintenance procedure may purge them. The runtime role cannot purge. This bounds storage and gives a future erasure path without letting the application rewrite history.

### 8. Failure handling must be typed, observable and genuinely closed

Every database failure currently collapses into `service_unavailable`, and every validation failure into `invalid_input`. Expiry is detected by matching the literal string `Case expired`. Against a real database, unique violations, serialization failures, deadlocks, permission denials, authentication failures, timeouts and connection loss would all land in the wrong bucket by accident.

The brief needs a closed reason-code enum and one mapping table from repository outcome to the frozen public status set. At minimum:

`db_unreachable`, `db_timeout`, `db_auth_failed`, `db_permission_denied`, `db_relation_missing`, `db_conflict`, `case_not_found`, `case_owner_mismatch`, `case_expired`, `confirmation_stale`, `confirmation_replay`, `confirmation_forged`, `revision_conflict`.

Cross-user, missing and expired cases must remain indistinguishable to the caller to avoid enumeration, while being distinguishable internally.

Fail-closed also turns the database into a single point of failure. `GET /health` currently returns `ok` without touching the database, and `start.js` supplies no readiness hook. The brief must separate liveness from readiness, make readiness exercise authentication and a permission-bearing read through the runtime role, and define startup behavior when the database is missing or unreachable. A no-op readiness default must not survive into the production path.

Timeouts must nest. The server request race, the handler budget, the database `statement_timeout`, the lock timeout and the n8n HTTP timeout need a single decreasing budget. A timeout that abandons a write without cancelling it can report failure after a commit. That outcome must be detectable, not silently converted to a generic error.

### 9. Expiry semantics change and the clock is undefined

Today the first access to an expired case deletes it and returns `case_expired`; a second access returns `invalid_input`. The concept keeps the row and blocks access, which means `case_expired` can now be returned indefinitely. That is a behaviour change that existing tests encode.

**Chosen:** database time. `expires_at` is stored on the case row, and every read and mutation uses `expires_at > now()` in the same predicate that authorizes the operation. The injected application clock remains a test seam only. TTL is fixed, not renewed. A pending token cannot outlive the case, and a token issued for an older revision is stale even if the case has not expired. An expired case returns `case_expired` on every access until the retention purge; that is a deliberate change from the current first-access deletion behavior, and the affected tests are updated rather than preserved.

### 10. The verification target is credible only on a real Postgres stack

PGlite proves SQL constraints, triggers and policy logic with shims. It cannot prove Supabase Auth claims, real role privileges, `FORCE ROW LEVEL SECURITY`, pooler behaviour, session state, TLS or PostgREST. The concept requires actual database operations, so PGlite alone is not evidence.

The local Supabase stack is the first authoritative target. The linked cloud project remains blocked until a personal access token or database password is available. The report must say which environment produced each result and must mark cloud-only behaviours as unverified rather than satisfied.

The existing test suites also need a seam. `tests/phase1-safety.test.js` calls `createCaseSessions` synchronously and injects arbitrary actors. `tests/workflow-integration.test.js` constructs the service with no database. **Chosen:** `createCaseSessions` remains a synchronous domain module and test double; the workflow service uses a new async repository. Existing direct `createCaseSessions` tests keep working, and service call sites are already async. The PGlite migration test must be extended to apply the new migration and create the new role shim.

### 11. Simplicity, data model and duplication

The reviewers split on table count. The argument for five tables is clarity; the argument for fewer is that the current state machine permits exactly one pending change and treats observations as derived from the message log. **Chosen minimum viable model:**

- one `cases` row with actor key, revision, expiry, pending payload, resolutions, reconciliation revision and product attributes
- one `case_messages` row per confirmed or staged message, with actor-scoped message ID uniqueness and expiry
- one `case_audit` table, append-only and token-free

A separate revisions-history table is not justified by any current read path. If past patient state must be reconstructable, that is a distinct requirement with its own retention and access decision.

`clinical_queries` already stores patient payloads and responses for the n8n workflow under a different identity. **Chosen:** `cases` and `case_messages` are the system of record for safety cases. `clinical_queries` stays as the n8n clinical workflow's audit table and is not dual-written by the safety backend.

The existing clinical migration already implements append-only triggers, role revocation, optimistic locking via `updated_at`, and audit-trigger loops. Reuse the patterns, not the tables.

### 12. Operational economics

The expected request rate is low and this path makes no model calls. The real ceilings are storage growth, connection count and the cost of recomputing extraction on every `check` or `assess`. Audit amplification is the dominant cost: each case change can write the case row, the message or resolution row and one audit row. **Chosen:** audit stores changed field names, actor, revision and outcome only; no clinical images. The capacity model uses 30-day retention and changed-fields-only audit, with a size alarm before the plan ceiling.

A dedicated role also adds a long-lived credential. It must be stored outside git, rotated, and rejected at startup if it looks like the n8n pharmacist credential, a `service_role` key or the local `sb_secret_` key. The runtime role must be distinct from the migration role.

## Goals vs. Non-Goals

### In-scope goals

- Persist cases, observations, revisions, confirmations, resolutions, reconciliation state, product attributes and expiry metadata.
- Enforce per-Telegram-actor ownership on every read and mutation.
- Preserve revision-bound confirmation behavior and reject stale, replayed or forged confirmations.
- Record security-relevant changes in an append-only audit table.
- Fail closed on database unavailability, timeout, invalid credentials, permission denial, missing case, expired case and concurrency conflict.
- Preserve case, revision, confirmation state and audit history across a backend restart.
- Apply migrations and verify against an actual Postgres/Supabase stack with synthetic data.
- Keep clinical recommendations disabled and keep the Telegram reply contract stable.

### Out-of-scope non-goals

- Clinical recommendations, AI-generated advice or dose guidance.
- Real patient data, production activation or a public deployment.
- Phase 2 clinical functionality.
- A shared clinic or multi-tenant view; isolation is per Telegram actor.
- Per-Telegram-user Supabase accounts; one backend account is the chosen model.
- A retention or erasure API for real patient data.
- Rewriting the n8n workflow beyond the minimal ingress change, if that option is chosen.
- A hash-chained audit log, unless the user explicitly requires tamper evidence against privileged operators.

## Alternatives Weighed

**Per-Telegram-user Supabase accounts.** Rejected by the author: Telegram users have no Supabase password and provisioning one account per user adds an identity lifecycle with no current consumer. The chosen model is one dedicated backend account with a per-row actor key.

**Reusing `src/db/supabase.js` unchanged.** Rejected: it requires an authenticated end-user JWT and rejects the dedicated role credential. It cannot carry a transaction-local actor setting.

**Reusing `clinical_audit_log` for case audit.** Rejected: its actor is a UUID tied to `auth.users`, its payload policy is clinical-only, and its read policy exposes rows to administrators. Case audit needs its own actor representation and retention.

**A fully normalized five-table state model.** Rejected for the first cut: the state machine allows one pending change and derives observations from the message log. A `cases` row plus `case_messages` plus `case_audit` is the smaller model that still meets the hard requirements. A revisions-history table is deferred until a read path requires it.

**PGlite as the sole verification target.** Rejected: it cannot prove real role privileges, pooler behaviour, `FORCE RLS`, TLS or Supabase Auth. PGlite stays as a fast constraint and policy test; local Supabase is the authoritative target.

**Keeping both the in-memory maps and the database repository.** Rejected: it creates a third writable copy of case state and silently reintroduces the fallback the requirements forbid.

**One shared PostgREST pharmacist session with `auth.uid()` policies.** Rejected: every Telegram actor collapses to the same `auth.uid()`, so per-user isolation is impossible by construction.

**Hard-deleting expired cases.** Rejected by the author: it destroys the audit trail and makes `case_expired` indistinguishable from a missing case. The chosen model blocks access but retains the row and audit history for 30 days, then allows a privileged purge.

## Key Decisions & Staging for Next Steps

### Decisions already made

1. Case isolation is per Telegram actor. No shared clinic view.
2. One dedicated backend database account with its own password. No per-user Supabase accounts.
3. The runtime credential is not the Supabase `service_role` key and not the local `sb_secret_` key. It has no `BYPASSRLS`, no `SUPERUSER`, no `CREATEROLE` and no DDL.
4. `auth.uid()` is not the case-table identity mechanism. The actor key is normalised text and is injected per transaction.
5. All mutations are single-transaction conditional writes with an affected-row check.
6. Confirmation tokens are hashed, single-use, bound to case, revision and kind, and never written to audit or logs.
7. Case audit is a dedicated append-only table with a Telegram actor key and no clinical payloads.
8. Expiry is evaluated against one authoritative clock and returns an explicit expired result.
9. The production path never falls back to in-memory storage. In-memory storage exists only as an injected test double.
10. Local Supabase is the authoritative verification target. The linked cloud project is an explicit blocker until a management credential is available.

### Resolved decisions

1. **Ingress proof:** the existing decoder emits an HMAC-SHA256 actor assertion over `user_id`, `chat_id`, Telegram `message_id` and a timestamp. The backend verifies the signature and a bounded timestamp window before any case operation. The signing secret stays outside the exported workflow. A full n8n compromise remains a residual risk.
2. **Access path:** direct Postgres through a dedicated least-privilege `LOGIN` role, one `pg` runtime dependency, transaction-local actor setting, TLS and a bounded pool. The existing PostgREST adapter is not reused for case storage.
3. **Actor key:** `user_id` alone. `chat_id` must equal `user_id` and is used only to enforce a private chat.
4. **Retention:** expired cases and audit rows are retained for 30 days after `expires_at`; a privileged, separately audited maintenance procedure may purge after that. The runtime role cannot purge.
5. **Audit detail:** changed field names, actor, revision and outcome only. No clinical images and no tokens.
6. **Extraction reconstruction:** persist the ordered confirmed message log and a revision-bound extraction snapshot. On restart, serve the snapshot until a new observation invalidates it; do not call the extractor during restart.
7. **Test seam:** `createCaseSessions` remains a synchronous domain module and test double. The workflow service uses a new async repository. Existing direct `createCaseSessions` tests keep working; service call sites are already async.

### External blocker

The linked cloud project still needs a personal access token or database password. Local Supabase is the authoritative target until then. This is the only remaining item that can turn a verification result into an unverified claim.

### Staging

1. **Implement the resolved trust boundary and access path.** Add the signed assertion to the existing decoder, the `pg` dependency, the dedicated role and the transaction-local actor setting. No schema work before this.
2. **Write the new forward-only migration.** Create the dedicated role out of band, then add the case tables, constraints, indexes, RLS policies, append-only triggers and role grants. Do not edit the two existing migrations.
3. **Collapse the state model.** Move the second map's fields into the authoritative case aggregate. Remove object-identity concurrency checks.
4. **Implement the repository.** Single-transaction create, stage, confirm, reject, resolve, reconcile, close and expire. Hash tokens. Rehydrate from persisted messages.
5. **Wire the composition root.** Fail-fast configuration, no default memory store, separate readiness probe, typed error mapping and bounded timeouts.
6. **Test.** Keep PGlite for fast SQL and policy checks. Add local Supabase tests for RLS, role denial, pool reuse, concurrent confirmation, expiry boundary, restart persistence, cross-user denial and audit history. Add failure-injection tests for every enumerated condition.
7. **Report.** Record the exact stack and version, migration hash, run evidence, and every requirement that remains unverified. Do not claim cloud verification without actual cloud operations.
8. **Harden the handoff.** Document the runbook, credential rotation, the 30-day retention and purge procedure, and the residual risk from a full n8n compromise.
