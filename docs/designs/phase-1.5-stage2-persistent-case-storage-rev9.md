# Phase 1.5 / Stage 2 — Persistent Case Storage

* **Author:** omarmohamed211
* **Status:** Revision 9, issued 2026-12-29 for operator approval. It has no authority until the freeze record shows its approval and a new G1 closure. Gate status is recorded there, not here
* **Date:** 2026-11-10 (revision 7); 2026-12-29 (revisions 8 and 9)
* **Working file:** `egm_stage2_design/design_draft.md`
* **Companion:** `docs/designs/phase-1.5-stage2-acceptance-matrix-rev4.md`

## Document control

**Revision.** 9 — refuses `/case_new` at the live-case cap without a receipt, because a receipt must reference a real case (§5.4). The cap is now checked before the claim in §7.3. No table, grant or policy changes. Revision 8 — moves testing to local PostgreSQL 18 on a separate throwaway server (DEC-03, DEC-04); adds the missing pending check in §5.2; proves isolation by grants and RLS; extends the exact-grant check to every grantee and to `MAINTAIN`; corrects decision references and logs DEC-03, 04, 07, 08 and 09; assigns OD-4 to G5; assigns the command, renderer and release work to G4, G5 and G7; adds the `cancel` command (DEC-07); limits a `503` to three attempts in all (DEC-08); removes the runtime's `UPDATE` on `expires_at`. Revision 7 — applies OD-3 = Option A (A-plain), decided by Omar Mohammed on 2026-11-10 (`docs/designs/phase-1.5-stage2-od3-decision.md`). The credential column and its co-variance check are removed from §5.2, the staging statement writes no credential in §7.2, the confirmation predicate becomes the revision/kind check, the fingerprint rules in §5.5 and §9.4 become always-null, `validResult` must accept a tokenless confirmation, the residual-risk register closes RR-5, and §16 records the decision. No other behaviour changes. Revision 6 — adds §§12–16: the threat model with adversary classes, a twenty-two-item threat table and an explicit residual-risk register; the testing strategy with five environments, unit, integration, privilege-negative, concurrency, failure-injection, retention, deadline, ingress, envelope, hygiene and invariant families, and a statement of what cannot be tested; the eight sequential implementation gates with entry, exit evidence, rollback and approver; the operations runbook including credential rotation, incident playbooks, restore-and-purge and prohibitions; and the open-decision register. Revision 6 also adds a live-case cap of 20 per actor in §7.3 (new behaviour, threat T-13), a database check enforcing the 24-hour maximum and a supporting index in §5.2, the `case_limit_reached` reason in §§9.3/9.5/11.2 and `S2-TX-09`, all disclosed under Document status and review history. Revision 5 recorded §§7–11: the four transaction shapes and statement order, the one permitted savepoint, isolation and privilege sufficiency, the confirmation state machine with the full three-form OD-3 analysis, the audit taxonomy and its narrowed guarantee, the expiry and retention schedule with batching and the unrecordable failed purge, and the typed failure mapping; it also corrected `case_audit.change_kind`, the §5.7 run-row rule, the §7.8 `FOR UPDATE` privilege rule and the `rate_limited` envelope. Revision 4 recorded the `clock_timestamp()` expiry correction, the durable denial rate limit, the single handler deadline, the object-level sequence matrix, the exact purge ACL and the internal-schema negatives. Revision 3 recorded the receipt-wait, `update_id`, purge-authority, composite-ownership and receipt-payload corrections. Revision 2 recorded the privilege-matrix readiness, replay/idempotency separation, token decision and narrowed audit guarantee.

**Provenance.** This draft is written from a read-only inspection of the working tree on 2026-11-09. The tree is dirty: `.gitignore`, `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md` and `n8n/README.md` are modified, and several review reports plus `concepts_brief.md` are untracked. None of those files is changed by this work.

**Existing Stage 2 material.** `docs/designs/phase-1.5-persistent-case-storage.md` already exists as a reconstructed planning baseline dated 2026-11-05 marked *Proposed*. It is preserved unchanged and treated as historical input. This document is the Stage 2 scope of record; where it differs from that baseline, the difference is called out in §16 rather than silently overwritten.

**Evidence limits.** Documentation claims are cited as documentation, not re-executed. No test, database, cloud service or workflow execution was run for this draft. Statements about behaviour are from source reading; statements about acceptance are from the Stage 1 verification record.

**Requirement language.** MUST / MUST NOT are normative for the future implementation. SHOULD is a strong default that may be waived with a recorded decision. Every normative requirement receives an ID (`S2-*`) and is traced in `phase-1.5-stage2-acceptance-matrix-rev4.md`.

**Scope boundary.** Design only. No application code, migration, workflow, dependency, credential, database, deployment or Git change is authorized by this document.

---

## 1. Executive summary

Stage 2 moves safety-case state out of process memory into PostgreSQL. Today a restart erases every case, revision, pending confirmation, resolution, reconciliation state and duplicate-message record. Stage 1 made the caller's identity trustworthy and made a database connection available, but the case itself is still volatile.

Stage 2 does four things:

1. **Durable case aggregate.** One `cases` row per case holds ownership, revision, expiry, pending confirmation, resolutions, reconciliation state and product attributes. One `case_messages` row per confirmed message holds the ordered log that extraction is rebuilt from. One append-only `case_audit` row records each security-relevant outcome.
2. **A real isolation boundary in the database.** The actor key is set transaction-locally and enforced by row-level security in the same transaction as the write. Application ownership checks remain, but they are defence in depth, not the boundary.
3. **Atomic compare-and-swap.** Every mutation is a single transaction whose predicate checks case identity, actor, expected revision, pending kind, the confirmation state, and database-time expiry. A zero-row result is a typed failure, never a success.
4. **Honest failure.** Unreachable, timed-out, unauthorised, conflicting, expired, forged and replayed outcomes are distinguished internally, mapped to a closed public status set, and never replaced by an in-memory write.

### 1.1 Non-negotiable properties

| ID | Property |
|---|---|
| P-1 | A committed case change survives process restart and is readable with the same revision and state. |
| P-2 | One actor cannot read or mutate another actor's case, even with a forged case ID and a valid API token. |
| P-3 | At most one pending confirmation exists per case, and a confirmation applies at most once. |
| P-4 | A duplicate delivery, a replay, or a retry after a lost response never applies a second mutation; a committed event returns its recorded operational outcome. |
| P-5 | Event identity is the Telegram `update_id`; the signed assertion covers the identity and every field that defines the operation. An assertion that does not cover them is rejected. |
| P-6 | Expiry is decided by current database time (`clock_timestamp()`) after the case row lock is acquired, and re-checked in the mutation predicate. Transaction-start `now()` is not used for this decision. |
| P-7 | Repository-level mutations and applicable domain rejections are audited in the same transaction as their outcome. Pre-database rejections and database-unavailable events are explicitly *outside* that guarantee and use a separate operational logging policy. |
| P-8 | Readiness verifies an exact expected-privilege matrix and fails on a missing grant **and** on an unexpected grant. |
| P-9 | When PostgreSQL is unavailable, case operations fail closed. There is no memory fallback, shadow store or best-effort write. |
| P-10 | An idempotency receipt stores only operational status, case identifier, revision, kind and timestamps. It never stores patient values, renal output, provider text, clinical assessment or a confirmation token. |
| P-11 | Repeated denial of a missing, foreign or purged case is bounded by a durable per-actor rate limit. Exceeding it creates no receipt, writes at most one boundary audit row per window, and never reveals whether the case exists. |

### 1.2 What Stage 2 does not claim

Stage 2 is not persistent *clinical* storage, not a production deployment, not a retention-erasure service, and not a clinical recommendation feature. Clinical recommendations remain disabled. Only synthetic data is allowed. No cloud project is contacted or modified.

It also does not promise a transactional case-audit row for events that never reached a database transaction: a bad HMAC, a malformed body, a database authentication failure, a connection outage or a permission error that aborts the transaction cannot be recorded in the table that the failure prevented. Those events are covered by a separate, privacy-safe operational log policy (§9.4), and an unavailable database is reported as unavailable rather than as audited.

### 1.3 Verification claim boundary

The authoritative environment for role, RLS, transaction, concurrency, pool and failure behaviour is plain local PostgreSQL 18, on a separate throwaway server (DEC-03, DEC-04). It replaces the local Supabase stack on PostgreSQL 17 named in revision 7. Every result records the exact server version (§13.2). Nothing in Stage 2 is tested on Supabase; a return to it needs its own evidence. PGlite and mocked pools can prove SQL logic and TypeScript-free control flow; they cannot prove PostgreSQL privilege enforcement, real RLS, TLS or pool reuse. A Stage 2 result produced only against PGlite MUST be reported as unverified for those properties.

---

## 2. Verified current-state architecture

### 2.1 Request path, as implemented

1. **Ingress.** `n8n/clinova-workflow.json` is the canonical seven-node Stage 1 workflow. `n8n/build/s01_route_incoming.js` decodes the Telegram update, deduplicates against workflow static data (`routeInboundSeen`), applies the allowlist, requires a private chat, and normalises `message`/`callback` payloads.
2. **Assertion.** `n8n/build/generator.mjs` emits the five `X-Clinova-Actor-*` headers from the decoded fields. Signing is a Crypto v2 node with a credential; the Code node never reads the key. `src/security/actor-assertion.js` defines the canonical payload as `clinova-actor-v1\n<user>\n<chat>\n<message>\n<timestamp>\n<text>` and verifies HMAC-SHA256, a 5–300 s skew window (default 60), `chat_id === user_id`, and the request-body identity.
   **Stage 2 requires a v2 payload.** The decoder already computes an `update_id` field (`n8n/build/s01_route_incoming.js` lines 75 and 91), but the v1 canonical string signs `message_id`, not `update_id`, and excludes `update_kind` and callback data. Stage 2's identity requires `clinova-actor-v2\n<user>\n<chat>\n<update_id>\n<update_kind>\n<message_id>\n<callback_data>\n<timestamp>\n<text>`. This is a minimal decoder plus signer-parameter change, not a workflow redesign; it is deferred to an implementation gate and is not performed by this design.
3. **HTTP boundary.** `src/api/server.js` serves `GET /health`, Bearer-gated `GET /ready`, and `POST /v1/workflow/events`. For events it validates the token with a timing-safe compare, caps the body at 16 KiB, rejects duplicate assertion headers, then runs `verify(headers, body)` followed by `service.handle(body)` inside a 30 s race. The result is re-validated against a strict allowlist before it is returned.
4. **Composition.** `src/api/runtime.js` builds the verifier with `createMemoryReplayStore({ maxEntries: 10000 })`, builds the workflow service with the database readiness hook, requires readiness to be `true` before listening, and closes server and database together.
5. **Service.** `src/api/workflow-service.js` enforces the user allowlist, re-checks readiness per event, parses `/case_new` and `/case <uuid> <command>`, and dispatches to the in-memory case domain.

**Critical ordering fact.** The assertion verifier consumes the replay key `<user_id>:<message_id>` *before* `service.handle` runs and never releases it. A service failure, a 503, or an HTTP timeout therefore permanently burns that Telegram message ID for the process lifetime. Stage 1 documents this as acceptable for a synthetic foundation; Stage 2 replaces it with durable event identity and receipts (§4.3, §8), because "retry after uncertain commit" and "duplicate delivery" must not be conflated.

### 2.2 In-memory state inventory

| Container | Contents | Written by | Lost on restart | Consequence today |
|---|---|---|---|---|
| `cases` Map (`src/patient/case-session.js`) | `scope` = `[chat_id,user_id]`, `expires`, `revision`, `pending`, `resolutions` Map, extraction session | `create`, `stageMessage`, `confirmMessage`, `stageResolution`, `confirmResolution`, `rejectMessage`, `close` | Yes | Case and revision disappear; pending token becomes meaningless |
| `messageOwners` Map (`case-session.js`) | `[scope, message_id] → { case_id, expires }` | `stageMessage` | Yes | Duplicate-message protection resets; a redelivered Telegram message can be staged again after restart |
| `state` Map (`workflow-service.js`) | `owner`, `expires`, `revision`, `pending{token,kind,productChange,caseField}`, `reconciledRevision`, `product{}` | `/case_new`, `stage`, `confirm`, `resolve` | Yes | Reconciliation gate and product criteria disappear |
| Extraction session (`src/patient/extraction.js`) | `messages[]`, session `revision` | `addMessage`, `clear` | Yes | Ordered confirmed message log disappears; extraction cannot be reconstructed |

Additional verified details:

- **Two revision authorities.** `case-session.js` increments `c.revision` on confirmation; `workflow-service.js` mirrors the value into `s.revision`. Both are used in predicates (`sessions.stageMessage(..., s.revision)`, `s.revision !== rev`). They agree only because every path updates both.
- **Two pending representations.** `c.pending` holds the domain payload and plaintext token; `s.pending` holds token, kind, product change and case field. They are cleared and set separately.
- **Tokens.** `randomUUID()` plaintext, no hash, no consumed record, single pending slot, never stored outside memory. The token is returned in the HTTP body and rendered verbatim into the Telegram reply (`n8n/build/s43_restricted_status.js` line 19), then echoed back in the `/case ... confirm <token> <revision>` command.
- **Message ownership.** Only staged messages are recorded. A rejected message keeps its `messageOwners` entry until case expiry, so the same Telegram message cannot be restaged; `extraction.addMessage` is idempotent only for identical ID+text.
- **Resolution invalidation.** `confirmMessage` clears all resolutions unless the confirmed text is `@reconcile reviewed` or `@reconcile none`. Reconciliation therefore preserves an earlier conflict choice by design.
- **Expiry.** Application clock (`now()`/`Date.now()`), default TTL 30 minutes, first access deletes the case, and `current()` distinguishes "unavailable" (missing or other actor) from "expired".
- **Unreachable domain operations.** `rejectMessage` and `close` exist in `case-session.js` but no service command reaches them.

### 2.3 Database foundation

`src/db/postgres.js` is a connection foundation, not a repository. Verified behaviour:

- One bounded, recycled pool (`maxUses: 7500`), `search_path=pg_catalog`, `application_name=clinova-safety-api`, explicit `options` so `PGOPTIONS` cannot inject.
- `withActor(actor, fn)` opens `BEGIN`, sets `clinova.actor` with `set_config(..., true)` (transaction-local), sets statement/lock/idle-in-transaction timeouts locally, hands `fn` an immutable scoped query object only, rejects detached work, and releases once after confirmed COMMIT/ROLLBACK.
- Readiness runs `BEGIN READ ONLY`, asserts the runtime role's catalog properties, then rolls back.
- After COMMIT is attempted, a failure is treated as an uncertain outcome and the connection is destroyed; it is never retried transparently.
- The role assertion requires `session_role`/`current_role` to equal the expected role, empty membership, login without inheritance, no superuser/bypass-RLS/createrole/createdb/replication, no database or schema DDL, and **no relation, column or sequence privilege at all**.

Configuration (`src/db/config.js`) is discrete, rejects URLs and platform credentials, requires `verify-full` except explicit loopback `disable`, and defaults: pool max 5 (1–20), connect 5000 ms, statement 5000 ms (must be < 8000), lock 2000 ms, idle-in-transaction 10000 ms.

### 2.4 Readiness policy is a Stage 2 dependency

The readiness probe currently returns `true` only while `no_relation_privileges` and `no_sequence_privileges` remain true for every non-internal application schema. Granting `SELECT/INSERT/UPDATE` on case tables to the runtime role will therefore make the service fail readiness and refuse to start.

Stage 2 MUST replace the blanket denial with an **exact expected-privilege matrix**, not with a permissive check:

- An explicit list of case relations the runtime may touch.
- The exact operation permitted on each relation.
- The exact columns subject to column-level `UPDATE` or `INSERT`, and the columns excluded.
- The identity sequences whose `USAGE` is expected.
- The schema privileges expected (`USAGE` on the case schema, no `CREATE`).
- A global assertion that every relation, column and sequence outside that list has **no** privilege for the runtime role, and that `PUBLIC` holds nothing.
- A catalog assertion that RLS is enabled and forced on every case table, with the expected policy set present.

Readiness MUST fail if an expected grant is missing **and** if an unexpected grant appears. A migration that over-grants must stop the service, not silently widen authority. `auth` is the project's own schema on local PostgreSQL and is checked in full, like any application schema (§6.6 item 5). The existing platform-schema exclusions (`storage`, `vault`, `extensions`, `graphql`, `graphql_public`, `realtime`, `_realtime`, `supabase_functions`, `pgbouncer`) MUST remain deny-by-grant rather than become implicitly allowed. §6.6 specifies the matrix and the check.

### 2.5 The clinical PostgREST path is separate

`src/db/supabase.js` is a small PostgREST client for a real Supabase user JWT. It rejects service-role and secret keys, forwards the user's access token, and relies on RLS and column grants in the clinical migrations. It has no case tables, no case policies, no transaction-local actor concept and no bearer credential for a direct `LOGIN`. It MUST NOT be reused for case persistence.

### 2.6 Evidence inventory

- `supabase/migrations/` contains only `20261031000100_foundation.sql` and `20261031000200_clinical_database.sql`. There is no case schema.
- `tests/database/migrations.test.js` applies both migrations in PGlite with `anon`/`authenticated`/`service_role` shims and `auth.users`; it proves SQL shape and policy logic, not PostgreSQL role enforcement.
- `tests/database/postgres.test.js` uses mocked catalog rows and a fake pool; `tests/database/postgres-tls.test.js` proves the driver's TLS handshake, not SQL.
- `tests/database/postgres-live.mjs` is the explicit-only real PostgreSQL suite (`npm run test:postgres`); it covers login, actor cleanup, permission denial, recycling and the composed runtime.
- `docs/phase1.5-stage1-verification.md` records operator acceptance on 2026-11-08, offline 185/185 (documented, not rerun here), local SQL 1/1 and operator negatives 15/15.
- `README.md` still carries stale unverified wording; the verification record is treated as authoritative for acceptance, and no Cloud claim is relied on.

---

## 3. Persistence gaps

| ID | Gap | Evidence | Consequence | Addressed in |
|---|---|---|---|---|
| G-01 | No case schema, table, migration or repository exists. | `supabase/migrations/`; `src/db/postgres.js` exposes only `checkReadiness`, `withActor`, `close`. | Restart erases all cases. | §4–§6 |
| G-02 | Case state is split across four containers with duplicated revision and pending state. | §2.2. | Partial write can leave the maps inconsistent; persistence must have one authority. | §5, §7 |
| G-03 | No durable ordered message log or message-ownership record. | `extraction.js` messages array; `messageOwners` Map. | Redelivery after restart can duplicate a confirmed observation. | §5.3, §8 |
| G-04 | Confirmation tokens are plaintext, in memory, with no consumed record. | `case-session.js` lines 40, 60; `s43_restricted_status.js` line 19. | Token theft/replay; a retried confirm is indistinguishable from forgery. | §8 |
| G-05 | Concurrency control is object identity plus single-threaded JavaScript. | `workflow-service.js` `caseFor(...) !== s`; `data()` revision recheck. | Breaks across processes; lost update between two API instances. | §7 |
| G-06 | No case ownership or RLS policy exists; the runtime is forbidden every relation privilege. | §2.3, §2.4. | No database-level isolation; readiness blocks the obvious grant. | §4, §6 |
| G-07 | Replay protection is process-local and consumed before execution. | `runtime.js` line 79; `actor-assertion.js` line 132. | Restart re-enables old message IDs; a failed request permanently rejects the retry; a committed request whose response was lost cannot return its recorded outcome. | §4, §8 |
| G-08 | Expiry uses the application clock and deletes on first access. | `case-session.js` lines 16, 21–22. | Multiple instances disagree; expired and missing cases are distinguishable. | §10 |
| G-09 | Failure taxonomy collapses to `invalid_input` / `service_unavailable`, with expiry matched by literal message text. | `workflow-service.js` lines 144–148. | Permission denial, deadlock, unique violation and timeout all look alike. | §11 |
| G-10 | No case audit exists. | No `case_audit` in migrations; clinical `clinical_audit_log` is UUID/`auth.users` based. | No forensic record of staging, confirmation, denial or expiry. | §9 |
| G-11 | No restart recovery and no extraction snapshot; extraction reruns on every `check`/`assess`. | `extraction.js` `extract()`; `case-session.js` line 81. | Nondeterministic extractor output can change after restart; latency and provider dependency per read. | §5.9, §8 |
| G-12 | No retention or purge mechanism. | Absent from migrations and service. | Unbounded growth or ad-hoc deletion with no audit. | §10 |
| G-13 | `rejectMessage`/`close` are unreachable from the API. | `case-session.js` lines 71–76, 93. | Dead code; the public lifecycle has no reject/close path. | §8, §16 |
| G-14 | Actor scope key disagrees between modules. | `case-session.js` scopes by `(chat_id,user_id)`; `workflow-service.js` scopes by `user_id` and requires equality. | Two authorities can disagree if either changes. | §6 |
| G-15 | Readiness is probed per event and conflates "can log in" with "can use case tables". | `workflow-service.js` line 59; `postgres.js` `checkReadiness`. | Extra round trip per message; a legitimate grant set cannot be expressed by the current all-or-nothing check. | §6.6, §11 |
| G-16 | Confirmation tokens transit n8n execution data and Telegram chat text. | `s43_restricted_status.js` line 19; HTTP response allowlist includes `confirmation_token`. | Token exists outside the database in places Stage 2 cannot redact. | §8.7, §16 (OD-3 — closed by Option A: no token exists) |
| G-17 | Event identity is `message_id`, not Telegram `update_id`; the signed payload excludes update kind and callback data. | `s01_route_incoming.js` lines 91, 117; `actor-assertion.js` line 80. | A callback update referring to the same bot message can collide with a message update; an operation-defining field could change without breaking the signature. | §4.4, §8 |

---

## 4. Target architecture

### 4.1 Shape

```text
Telegram update
  → n8n decoder + Crypto v2 signature (unchanged Stage 1 ingress)
  → HTTP boundary: Bearer token, body limits, HMAC + freshness verification (stateless)
  → Event identity + request digest
  → Case service: command parsing, orchestration, external calls outside transactions
  → Case repository: one transaction per mutation, scoped query interface, typed outcomes
  → PostgreSQL case_store: RLS, forced, transaction-local actor, append-only audit
```

The database is the only writable source of truth. The service holds no case state between requests. A request that cannot reach the database fails; it does not write anywhere else.

### 4.2 Layer responsibilities

| Layer | Owns | Must not do |
|---|---|---|
| n8n ingress | Telegram parsing, signature creation, private-chat enforcement, allowlist | Hold the database credential; resend an event except as DEC-08 allows: the identical update, after a `503`, at most three attempts in all, and only from G5 once receipts exist (§11.5) |
| HTTP boundary (`src/api/server.js`) | Bearer authentication, body limits, header duplication rejection, response allowlist | Parse case commands; touch the database |
| Assertion verifier (`src/security/actor-assertion.js`) | HMAC, freshness window, private-chat equality, body/signature identity match | Record durable state; reject a retry because a previous attempt failed |
| Case service (`src/api/workflow-service.js` successor) | Command grammar, actor allowlist, orchestration, external provider calls, public envelope projection | Write case state outside the repository; keep a fallback map |
| Case repository (new) | Transaction boundaries, CAS predicates, audit insertion, receipt claim/completion, typed internal outcomes | Run DDL; hold the owner role; accept raw SQL from callers |
| PostgreSQL (`case_store`) | Ownership isolation, revision concurrency, expiry truth, audit immutability | Enforce clinical meaning |

### 4.3 Five separate mechanisms, deliberately not merged

Stage 2 splits what Stage 1 combined:

| Mechanism | Question | Lifetime | Storage |
|---|---|---|---|
| Authentication | Is this a valid, fresh, signed assertion for this exact operation? | Per request, ≤ `maxSkewSeconds` | None (stateless HMAC v2) |
| Idempotency | Has this logical Telegram update already been decided? | Case lifetime + retention | `case_events` primary key `(actor_key, update_id)` |
| Outcome recovery | What did the earlier attempt return? | Same as idempotency | `case_events.outcome_*` |
| State concurrency | Is the case still at the revision this command assumed? | Per mutation | `cases.revision` CAS |
| Confirmation validity | Is this pending operation still the one being confirmed? | Until superseded, rejected, confirmed or expired | `cases.pending_*` |

**Authentication becomes non-consuming.** `createActorAssertionVerifier` MUST verify the signature, the freshness window, `chat_id === user_id` and body/identity equality without recording the update. The in-memory replay store MUST be removed from the production composition. It may remain as a test double only. Freshness bounds a replay to the skew window; durable receipts cover the window that matters.

**Identity is `update_id`, not `message_id`.** Telegram assigns `update_id` to every update, while `message.message_id` identifies a chat message and can be shared by a `callback_query` that refers to the bot's own message. The event identity is therefore `(actor_key, update_id)`. `telegram_message_id` remains a separate, nullable field used to enforce confirmed-message ownership in `case_messages`. The signed v2 payload covers `update_id`, `update_kind`, `message_id`, callback data and text, so no operation-defining field can change under a valid signature. Stage 2 still accepts message updates only; the identity is general so that enabling callbacks later cannot collide.

**Receipts are not a replay cache.** They are committed decisions tied to the update, not entries that expire after 60 seconds. They survive restart and are shared by every API instance.

**Only mutating commands are receipted.** `case_new`, `set`, `medications_reset`, `reconcile`, `resolve`, `confirm` and `cancel` create or change state. One refusal has no receipt: `/case_new` at the live-case cap, which has no case to reference (§7.3). `check`, `assess` and `renal` are read-only with respect to case identity and revision; they are naturally repeatable and write no receipt. The extraction snapshot they may persist is bound to `log_revision` and is idempotent, so it needs no receipt either.

### 4.4 Event lifecycle

Event identity is `(actor_key, update_id)`. `actor_key === chat_id` because the ingress requires a private chat. The request digest is:

```text
sha256("clinova-event-v1\n" + actor_key + "\n" + update_id + "\n" + update_kind
       + "\n" + message_id + "\n" + callback_data + "\n" + text)
```

The canonical payload is not all headers and not all body. The server rebuilds it from two sources and must then prove the sources agree:

| Canonical field | Source |
|---|---|
| `user`, `chat`, `update_id`, `update_kind`, `message_id`, `callback_data`, `timestamp` | signed `X-Clinova-Actor-*` headers |
| `text` | the request body — the one signed field that is not header-carried |
| `signature` | header; authenticates the reconstructed string, and is not part of it |

Before the HMAC is checked, every header-carried field must equal its body counterpart (`actor.user_id`, `actor.chat_id`, `update_id`, `update_kind`, `message_id`, `callback_data`), exactly as `verify()` already compares actor and message identity. A field that is signed but not compared is not protected, and a field that is compared but not signed is not authenticated. Absent values are the empty string; identifiers are regex-constrained so no field can contain a newline and shift the canonical boundary. The signed header set therefore grows from the five Stage 1 headers (`ACTOR_ASSERTION_HEADERS` in `src/security/actor-assertion.js`) to eight: user, chat, update id, update kind, message id, callback data, timestamp and signature. The decoder already emits `update_kind` and `callback_data` (`s01_route_incoming.js` line 113 and line 77). Its `update_id` field is Telegram's `update.update_id` for message updates (line 91) but is the callback-query id for callbacks (line 68); that branch must be corrected before callbacks are enabled, which Stage 2 does not do.

| Step | Action | Failure result |
|---|---|---|
| 0 | Verify HMAC v2, freshness, body identity | `assertion_*` → 401 before any database access |
| 1 | Derive `(actor_key, update_id)` and the request digest | `assertion_body_invalid` |
| 2 | Open transaction, set `clinova.actor` | `db_*` → typed failure |
| 3 | **Case-scoped commands only:** `select case_id, expires_at from case_store.cases where case_id = $1 and actor_key = current_setting('clinova.actor', true) for update` (`/case_new` skips to step 4) | No row → step 3a; expired per step 3b → step 3b; live row → step 4 |
| 3a | Missing, foreign or already purged: apply the denial rate limit (§4.12), insert a caller-scoped denial audit when under the threshold, commit | No mutation and **no receipt**; `invalid_input`, or `rate_limited` when the threshold is exceeded |
| 3b | Row locked but `expires_at <= clock_timestamp()`: insert audit (`expiry_refused`) and a completed receipt `case_expired` in the same transaction, commit | No mutation; every retry returns the recorded `case_expired` |
| 4 | Claim: `insert into case_store.case_events ... on conflict do nothing` | Claim conflict → step 4b |
| 4a | Row claimed → execute the command with CAS predicates that include `revision = $expected`, the matching `pending_*` tuple and `expires_at > clock_timestamp()` | Domain rejection → audit + completed receipt, commit |
| 4b | Row not claimed → read the completed receipt | Digest equal → return recorded outcome; digest differs → `event_conflict` |
| 4c | Visible row with `completed_at is null` | Invariant violation → `db_conflict`, operational alert, no mutation |
| 5 | Insert `case_audit` in the same transaction | Any failure aborts the mutation |
| 6 | Complete the receipt with outcome, revision and completion time | Failure aborts the mutation |
| 7 | COMMIT once, release once | Uncertain outcome → §4.5 |

**Expiry is a decision, not a lookup failure, and it uses `clock_timestamp()`.**

- The row is selected without an expiry predicate so that an expired case is still distinguishable from a missing one.
- After the lock is acquired, `expires_at` is compared with `clock_timestamp()`, **not** `now()`. `now()` returns the transaction-start timestamp: a transaction can begin before expiry, block on the case-row lock, and acquire the lock after expiry. Comparing against `now()` would then authorise a write to a case that has already expired. `clock_timestamp()` advances and reflects the moment the lock was actually held.
- The same `expires_at > clock_timestamp()` predicate is repeated in the final mutation `UPDATE`, so a case that expires between the check and the write is still refused rather than mutated.
- Transaction time is correct for timestamps that describe the write itself. `created_at`, `updated_at`, `confirmed_at`, `claimed_at` and `occurred_at` default to `now()` so every row written by one transaction carries one consistent instant. Those record when a transaction took effect; they do not decide whether it may proceed.
- An expired case is not a missing case: it produces an audited `case_expired` receipt and no mutation, because the case exists and the caller owns it. If expiry were folded into the `WHERE` clause, an expired case and another actor's case would be indistinguishable and the public `case_expired` status would silently collapse into `invalid_input`. After the row has been purged by retention, the request is genuinely indistinguishable from a missing case and returns `invalid_input`; that is the only point at which `case_expired` stops being reported.

**`/case_new` is the only command with no case to lock.** It checks the live-case cap, claims the receipt, inserts the case with an application-generated `case_id`, writes audit, completes the receipt and commits. The deferred composite foreign key allows the claim to precede the case row inside the same transaction. A duplicate delivery waits on the receipt key and then returns the same `case_id`.

**Claim and completion are one transaction.** A receipt row therefore becomes visible only at COMMIT, already complete. PostgreSQL unique-key conflict handling is a wait on the winner's transaction, not a read of its uncommitted row:

| Concurrent outcome | Observed behaviour |
|---|---|
| Winner commits | The competing `insert ... on conflict do nothing` inserts 0 rows; a following `SELECT` at READ COMMITTED takes a fresh snapshot and sees the completed row → return its outcome |
| Winner rolls back | The competing insert proceeds and inserts 1 row → the command executes normally |
| Winner still running | The competing insert waits on the speculative-insertion lock; it does not see the row |
| Wait exceeds `lock_timeout` or `statement_timeout` | SQLSTATE `55P03` / `57014` → `db_timeout`; connection destroyed; no mutation; retryable |
| Competing request disconnects or is cancelled | Its transaction aborts; the winner is unaffected |

A visible `completed_at is null` row is therefore impossible under this design. If it is ever observed, the atomicity invariant has been broken: return `db_conflict`, raise an operational alert and apply no mutation. If the insert reports 0 rows but the subsequent read finds no row (for example, retention purged it between the two statements), roll back and retry the whole event once; if the inconsistency persists, fail closed with `db_conflict`.

**Nothing needs to be deleted for a missing or foreign case.** The claim is placed only after the case row has been locked and ownership confirmed by RLS. A denial never creates a receipt in the first place. The denial audit is written in the same transaction under the caller's own actor key; the runtime has `INSERT` but no `SELECT` on audit, so the caller cannot read it back or learn whether the attempted case exists. If that transaction itself fails, the denial is not audited — that is the pre-database failure boundary, not a silent success. Because a denial cannot be receipted, repeated attempts are bounded by a durable per-actor rate limit rather than by audit retention alone (§4.12). The limit is keyed only by actor and time window, never by case, so the control itself cannot reveal whether the attempted case exists.

### 4.5 Uncertain commits and retries

| Situation | Durable state | Correct behaviour |
|---|---|---|
| Transaction aborts before COMMIT | No receipt, no mutation | The same event may be retried and may apply |
| COMMIT attempted; connection destroyed or timeout | Receipt may or may not exist | Return `service_unavailable`; do **not** auto-retry inside the request |
| Client retries the same signed identity afterwards | Receipt exists if the first committed | Claim conflicts, read, return recorded outcome |
| Client retries and no receipt exists | First attempt did not commit | The retry applies normally |
| Response lost after COMMIT | Receipt exists | Retry returns the recorded outcome, never a second mutation |

The repository MUST NOT retry a transaction internally after COMMIT has been attempted. The existing `destroy` flag and `database_query_failed` behaviour in `src/db/postgres.js` are retained. "Uncertain" is reported, not guessed. The §4.8 handler deadline is one of the ways this situation arises; it does not change the rule.

### 4.6 Concurrent delivery

Case-scoped commands first lock the case row, so same-case events serialize on `cases` before they reach the receipt. The winner holds the row lock, claims, mutates and commits. The loser then acquires the lock, re-reads the updated row, and its claim either conflicts (returns the recorded outcome) or its CAS fails (`revision_conflict` / `confirmation_stale`). `/case_new` has no case row and serializes on the receipt primary key instead.

Two different `update_id` values from the same actor are therefore never merged, and the same `update_id` is never applied twice. Cross-instance concurrency needs no shared memory and no distributed lock.

### 4.7 External calls stay outside transactions

Extraction, RxNorm and label research are network calls. They MUST NOT run inside a database transaction, because a slow provider would hold a connection and a row lock.

- Reads that need extraction load the case and its ordered messages in one short read transaction, call the provider outside the transaction, then persist the snapshot with `UPDATE ... WHERE log_revision = $observed` in a second short transaction.
- If the second update affects zero rows, a message was confirmed meanwhile. The snapshot is discarded and the read is retried once from fresh state.
- `assess` performs no mutation. It reads, calls providers, and returns a revision; a final read-only check may report `revision_conflict` rather than presenting stale output as current.

### 4.8 One deadline and a decreasing timeout budget

There is exactly one end-to-end handler deadline. Every inner budget is strictly shorter than its parent, so a typed failure is produced before the outer abort fires. The current `requestTimeoutMs = 30 000` is longer than `server.requestTimeout = 10 000` in `src/api/server.js`; it is not "not binding", it is contradictory, because the socket is destroyed while the handler and its database work continue. It is replaced.

| Layer | Budget | Mechanism |
|---|---|---|
| Outer response deadline | 10 000 ms | `server.requestTimeout` / socket close |
| **Handler deadline (effective end-to-end)** | **9 000 ms** | one `AbortController` per request |
| Service operation | 8 000 ms | child of the handler signal (`timeoutMs`) |
| Database operation, including pool acquisition | 7 000 ms | child of the service signal |
| Connection attempt | 5 000 ms | `CLINOVA_DB_CONNECT_TIMEOUT_MS` |
| Statement | 5 000 ms | `CLINOVA_DB_STATEMENT_TIMEOUT_MS` (config already rejects ≥ 8 000) |
| Lock | 2 000 ms | `CLINOVA_DB_LOCK_TIMEOUT_MS` |
| Idle in transaction | 5 000 ms | `CLINOVA_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`, lowered from 10 000 |

**Cancellation actually cancels.** `Promise.race` alone leaves the loser running, so the deadline is not implemented as a race over a promise that cannot be stopped:

1. The handler creates one `AbortController` and starts the 9 000 ms timer.
2. The signal is passed through the service into the repository and into every provider call.
3. On abort, the repository marks the connection `destroy = true`; node-postgres closes the socket instead of returning the connection to the pool.
4. PostgreSQL terminates that backend. An uncommitted transaction rolls back and its row locks are released, so a timed-out request cannot hold the case lock it was waiting for.
5. Provider `fetch` calls receive the same signal and are aborted, so an extraction or label request does not outlive its case operation.

**The commit boundary is explicit.** The repository records whether it is before or after COMMIT was sent:

- Before COMMIT, an abort is a clean failure. Nothing was written; a same-identity retry may apply.
- After COMMIT was sent, an abort is an **uncertain outcome** (§4.5), not proof that nothing happened. The response is `service_unavailable`; a same-identity retry recovers the recorded receipt. The handler must not report `invalid_input` or success in this state.

The n8n HTTP node timeout must exceed the 10 000 ms response deadline, or n8n will abandon a request whose outcome may still be committed. A timeout at any layer is reported as `service_unavailable`; it is never converted into a success.

### 4.9 Liveness, readiness, startup

- `GET /health` remains database-free: it reports process liveness only.
- `GET /ready` remains Bearer-gated and runs the full privilege-and-policy probe (§6.6). Any deviation returns 503.
- Startup requires the probe to return exactly `true` before `listen`. Failure exits non-zero; there is no degraded or read-only-case mode.
- The per-event `readinessCheck()` call in the current service is removed. Catalog probing on every message is waste and can be green while a specific table is unusable. Per-event database failures are typed by the repository instead; `/ready` remains the operational gate. This is a deliberate behaviour change and is listed in §16.

### 4.10 No fallback

There is no memory case store in the production composition, no dual write, no "temporary" map and no queue that pretends a write succeeded. A case operation either commits in PostgreSQL or fails closed. `createCaseSessions` may survive only as a synchronous test double for domain tests, never as a runtime dependency of the safety service.

### 4.11 Trust boundary

The design protects against a stolen API token, a forged or replayed request, another Telegram actor, a buggy service instance and a compromised connection pool. It does not protect against a compromised n8n instance that can sign arbitrary assertions, a Telegram account takeover, the database owner, or a platform operator who can disable RLS or triggers. Those are stated residual risks (§12), not solved properties.

### 4.12 Denial rate limiting

A denial cannot be receipted, so it needs a bound that is not audit retention. The control is a durable per-actor counter in PostgreSQL; no process memory is involved, so it behaves identically across restarts and instances.

| Property | Specification |
|---|---|
| Enforced for | Missing, foreign and purged cases only (step 3a). Never for an owned case, `/case_new`, or a read command |
| Attribution | After HMAC verification; the actor is the verified `user_id`, so unauthenticated traffic cannot consume or poison another actor's budget |
| Storage | `case_store.denial_counters (actor_key, window_start, denials)` (§5.6); no case id, no text, no clinical value |
| Window | Fixed 60-second window anchored at the Unix epoch: `date_bin('1 minute', clock_timestamp(), timestamptz 'epoch')`, derived from database time so clock skew between API instances is irrelevant |
| Threshold | 10 denials per actor per window. One constant in repository code, not a table row |
| Count at or below threshold | Upsert the counter, insert one `ownership_denied` audit row, return `invalid_input` |
| Count exactly threshold + 1 | Upsert the counter, insert one `ownership_denied` audit row with `reason_code = 'denial_rate_limited'`, return `rate_limited` |
| Count above threshold + 1 | Upsert the counter only; no audit row; return `rate_limited` |
| Response | HTTP 429, `{version:1,status:"rate_limited",retry_after:<1..60>}`, no `case_id`, and `Retry-After` set from `retry_after` to the remaining seconds in the window |
| Existence signal | None. Missing, foreign and purged cases take the same path and produce the same response |
| Bounded growth | At most one counter row per actor per minute, purged after one day; actor cardinality is already bounded by the ingress allowlist |
| Counter failure | Fail closed with `service_unavailable`; no audit row is claimed and no mutation occurs |
| Receipt | Never created. `rate_limited` is not a receipt status and is never read back as an outcome |

`rate_limited` is added to the closed public status set. The HTTP allowlist and the status-to-code map in `src/api/server.js` must be extended in the same implementation gate; until then the current server would reject the envelope. The counter is an operational control, not evidence: the audit row records the boundary, and the counter records the count.

---

## 5. Database model

### 5.1 Schema, naming and ownership

- A dedicated schema `case_store`, **not** `public`. Plain PostgreSQL has no API layer that hides a schema, so isolation is proved from the live catalog at G2:
  1. `USAGE` on `case_store` is held only by its owner, `clinova_runtime` and `clinova_purge`; `CREATE` only by its owner; `PUBLIC` holds neither.
  2. Every grant inside it matches §6.2 and §6.3 exactly, for every grantee (§6.6 item 4).
  3. No other non-superuser role has any effective privilege there, tested with the `has_*_privilege` functions so that rights gained through membership also count. The built-in `pg_read_all_data`, `pg_write_all_data` and `pg_maintain` roles hold such rights by design; they are acceptable only while they have no non-superuser member.
  4. No role is a member of `clinova_runtime`. `clinova_case_owner` has no member except a recorded migration role, and `clinova_purge` none except the named operator login.
  5. RLS is enabled and forced on all six tables, and every policy applies only to `clinova_runtime` or `clinova_case_owner`, never to `PUBLIC`.

  A superuser bypasses all of this. That is the owner-trust boundary (§4.11, RR-2), not something this proof covers.
- The schema and all objects are owned by `clinova_case_owner` (NOLOGIN). Migrations are applied by the platform migration role acting as owner; the runtime role is never a member and never owns anything.
- New forward-only migration file, dated after `20261031000200`. The two existing migrations are not edited.
- `pgcrypto` is already installed by the foundation migration; `gen_random_uuid()` is available. Request-digest hashing happens in application code with `node:crypto`, so no secret is sent to the database. Under Option A there is no confirmation credential, so no token or token hash is computed at all.

### 5.2 `case_store.cases`

One row per case. Design sketch:

```sql
create table case_store.cases (
  case_id uuid primary key default gen_random_uuid(),
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  revision integer not null default 0 check (revision between 0 and 1000000),
  log_revision integer not null default 0 check (log_revision between 0 and revision),
  expires_at timestamptz not null,
  pending_kind text check (pending_kind in
    ('observation','product','medications_reset','reconciliation','resolution')),
  pending_revision integer,
  pending_payload jsonb,
  pending_created_at timestamptz,
  resolutions jsonb not null default '{}'::jsonb,
  reconciled_revision integer check (reconciled_revision between 0 and revision),
  product jsonb not null default '{}'::jsonb,
  extraction_snapshot jsonb,
  extraction_log_revision integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, actor_key),
  check ((pending_kind is null) = (pending_payload is null)),
  check ((pending_kind is null) = (pending_revision is null)),
  check ((pending_kind is null) = (pending_created_at is null)),
  check (pending_revision is null or pending_revision = revision),
  check ((extraction_snapshot is null) = (extraction_log_revision is null)),
  check (extraction_log_revision is null or extraction_log_revision <= log_revision),
  check (expires_at > created_at),
  check (expires_at <= created_at + interval '24 hours')
);
create index cases_actor_updated on case_store.cases (actor_key, updated_at desc);
create index cases_actor_expiry on case_store.cases (actor_key, expires_at);
create index cases_expiry on case_store.cases (expires_at);
```

`chat_id` is not stored. The ingress verifies `chat_id === user_id` and the verifier re-checks it; storing both would create a second authority that can drift (G-14).

The `expires_at` checks make the 24-hour maximum a database invariant rather than a constructor rule, and the `cases_actor_expiry` index supports the per-actor live-case cap in §7.3.

**This sketch reflects the OD-3 decision (Option A, A-plain).** There is no credential column and no credential co-variance check; the pending tuple is bound by `pending_kind`, `pending_revision`, `pending_payload` and `pending_created_at`. The A2 variant, if ever adopted, would add `pending_fingerprint` by migration and requires its own decision (§8.3).

### 5.3 `case_store.case_messages`

The ordered confirmed log. Every row is immutable.

```sql
create table case_store.case_messages (
  message_row_id bigint generated always as identity primary key,
  case_id uuid not null,
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  message_seq integer not null check (message_seq between 1 and 1000000),
  telegram_message_id text not null check (telegram_message_id ~ '^[0-9]{1,30}$'),
  body text not null check (char_length(body) between 1 and 4000),
  confirmed_revision integer not null check (confirmed_revision between 1 and 1000000),
  confirmed_at timestamptz not null default now(),
  unique (case_id, message_seq),
  unique (actor_key, telegram_message_id),
  foreign key (case_id, actor_key)
    references case_store.cases (case_id, actor_key) on delete cascade
);
create index case_messages_order on case_store.case_messages (case_id, message_seq);
```

- `message_seq` is assigned from the post-update `log_revision`, so ordering is deterministic and gap-free per case.
- `unique (actor_key, telegram_message_id)` makes a Telegram message reusable by the same actor only once, across all their cases. This reproduces and strengthens the current `messageOwners` rule and survives restart.
- The composite foreign key makes it impossible to attach a message to a case owned by a different actor, independently of code.
- `confirmed_revision` records the case revision after the confirmation, which is the revision the snapshot and audit refer to.

### 5.4 `case_store.case_events`

The durable idempotency and outcome-recovery ledger. This table is not append-only; it is claimed and then completed inside the same transaction that performs the mutation.

```sql
create table case_store.case_events (
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  update_id bigint not null check (update_id > 0),
  update_kind text not null check (update_kind in ('message','callback')),
  telegram_message_id text check (telegram_message_id ~ '^[0-9]{1,30}$'),
  request_digest bytea not null check (octet_length(request_digest) = 32),
  case_id uuid not null,
  outcome_status text,
  outcome_payload jsonb,
  resulting_revision integer,
  claimed_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (actor_key, update_id),
  foreign key (case_id, actor_key)
    references case_store.cases (case_id, actor_key)
    on delete cascade deferrable initially deferred,
  check ((outcome_status is null) = (completed_at is null)),
  check (outcome_status is null or outcome_status in
    ('case_created','confirmation_required','change_confirmed','change_cancelled','case_expired','invalid_input')),
  check (outcome_payload is null or not (outcome_payload ? 'confirmation_token')),
  check (outcome_payload is null or
    (outcome_payload - 'status' - 'case_id' - 'revision' - 'kind') = '{}'::jsonb)
);
create index case_events_case on case_store.case_events (case_id);
create index case_events_claim on case_store.case_events (claimed_at);
```

- `update_id` is Telegram's per-bot unique update identifier. It is stored as `bigint`; `pg` returns `int8` as a string, which the repository binds back unchanged.
- `update_kind` is **not** part of the primary key. It is a signed, digest-covered operation-defining field: a different value for the same `(actor_key, update_id)` changes the digest and is rejected as `event_conflict`, never applied. The key is the Telegram update; the digest binds the operation to it.
- `telegram_message_id` is nullable and deliberately **not** part of the primary key. Confirmed-message ownership is enforced separately by `case_messages` `unique (actor_key, telegram_message_id)`.
- The composite foreign key `(case_id, actor_key)` means a receipt can only reference its own actor's case. It is deferred so `/case_new` can claim before inserting the case. `case_id` is `NOT NULL`, so a receipt cannot exist without a case; a missing or foreign case never produces one.
- `outcome_status` covers only mutating commands. Read commands (`check`, `assess`, `renal`) create no receipt, so their statuses never appear here.
- `outcome_payload` is a restricted projection: `status`, `case_id`, `revision`, `kind` only. It excludes the confirmation token by constraint and excludes `renal`, unresolved counts, provider output and any clinical value by the subtraction check. A replayed renal request is recomputed deterministically from persisted case state; nothing clinical is recovered from the ledger.
- The allowlist check prevents a future field, a clinical payload or prose from being stored as an "outcome".

### 5.5 `case_store.case_audit`

Append-only security record. It has no foreign key to `cases` on purpose: deleting a case must not silently delete the evidence that the deletion happened.

```sql
create table case_store.case_audit (
  audit_id bigint generated always as identity primary key,
  case_id uuid,
  update_id bigint check (update_id is null or update_id > 0),
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$' or actor_key = 'system:retention'),
  revision_before integer check (revision_before is null or revision_before >= 0),
  revision_after integer check (revision_after is null or revision_after >= 0),
  change_kind text not null check (change_kind in
    ('case_created','message_staged','message_confirmed','message_rejected',
     'resolution_staged','resolution_confirmed','reconciliation_confirmed',
     'product_updated','expiry_refused','ownership_denied','confirmation_rejected','pending_cancelled',
     'revision_conflict','event_conflict','snapshot_written','retention_purge')),
  outcome text not null check (outcome in ('applied','rejected','denied','conflict','expired','purged')),
  reason_code text,
  confirmation_fingerprint bytea check (confirmation_fingerprint is null or octet_length(confirmation_fingerprint) = 32),
  field_name text check (field_name is null or field_name ~ '^[a-z_]{1,50}$'),
  occurred_at timestamptz not null default now(),
  retain_until timestamptz not null,
  check (revision_after is null or revision_before is null or revision_after >= revision_before),
  check (retain_until >= occurred_at)
);
create index case_audit_case on case_store.case_audit (case_id, occurred_at desc);
create index case_audit_retention on case_store.case_audit (retain_until);
```

- `confirmation_fingerprint` is a 32-byte, values-only correlation value that is **always null** under Option A (A-plain). It is retained for a possible future A2 keyed fingerprint and must not be populated without that decision. The credential itself never appears, and a fingerprint is never accepted as a credential.
- `field_name` is the only clinical-adjacent value: a bounded field identifier, never a value, quote or note.
- `reason_code` uses the closed internal vocabulary from §9.5; it is not free text.
- `retain_until` is `case.expires_at + 30 days` for case events, `now() + interval '31 days'` for pre-case denials, and `now() + interval '1 year'` for the purge record (§10.3). It is never caller-supplied.

### 5.6 `case_store.denial_counters`

The durable bound for repeated denial of a missing, foreign or purged case (§4.12).

```sql
create table case_store.denial_counters (
  actor_key text not null check (actor_key ~ '^[1-9][0-9]{0,19}$'),
  window_start timestamptz not null,
  denials integer not null default 0 check (denials between 0 and 1000000),
  primary key (actor_key, window_start)
);
create index denial_counters_retention on case_store.denial_counters (window_start);
```

The whole mechanism is one upsert, executed in the same transaction as the denial:

```sql
insert into case_store.denial_counters as c (actor_key, window_start, denials)
values ($1, date_bin('1 minute', clock_timestamp(), timestamptz 'epoch'), 1)
on conflict (actor_key, window_start)
do update set denials = c.denials + 1
returning denials;
```

- No `case_id`, no `update_id`, no text and no outcome: the counter cannot reveal which case was attempted, because it never records one.
- `RETURNING denials` requires `SELECT` on the table; `UPDATE` is granted only on `denials`, so `actor_key` and `window_start` are immutable.
- The 60-second window is computed from `clock_timestamp()` on the database, so two API instances with skewed clocks still count into the same window. `date_bin` requires PostgreSQL 14+; §13.2 requires 17 or newer.
- The threshold (10) and the window length are repository constants, not rows; changing them does not require a migration.
- It is not a receipt and is never read to recover an outcome. A case the actor owns never touches it.
- Rows are deleted by the purge function after one day (`window_start < now() - interval '1 day'`), not by cascade.
- Cardinality is bounded by the ingress actor allowlist. If arbitrary actor keys could reach this table, growth would be unbounded; that is why the counter is written only after a verified assertion.

### 5.7 `case_store.retention_runs`

A purge that deletes its own evidence is unauditable. Each privileged run that commits writes one row. A run that aborts writes nothing, including its own failure row (§10.5).

```sql
create table case_store.retention_runs (
  run_id bigint generated always as identity primary key,
  cutoff timestamptz not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  deleted_cases integer not null default 0 check (deleted_cases >= 0),
  deleted_messages integer not null default 0 check (deleted_messages >= 0),
  deleted_events integer not null default 0 check (deleted_events >= 0),
  deleted_audit_rows integer not null default 0 check (deleted_audit_rows >= 0),
  deleted_denial_counters integer not null default 0 check (deleted_denial_counters >= 0),
  outcome text not null check (outcome in ('completed','failed')),
  performed_by text not null default session_user
);
create index retention_runs_started on case_store.retention_runs (started_at desc);
```

`performed_by` records `session_user`, not `current_user`: inside a `SECURITY DEFINER` function `current_user` is the function owner (`clinova_case_owner`), while `session_user` is the operator login that ran `SET ROLE clinova_purge`. Recording the owner would make the column useless.

### 5.8 Constraints and indexes at a glance

| Table | Primary key | Uniqueness | Ordering / lookup |
|---|---|---|---|
| `cases` | `case_id` | `(case_id, actor_key)` for the composite FK | `(actor_key, updated_at desc)`, `(expires_at)` |
| `case_messages` | `message_row_id` | `(case_id, message_seq)`, `(actor_key, telegram_message_id)` | `(case_id, message_seq)` |
| `case_events` | `(actor_key, update_id)` | same | `(case_id)`, `(claimed_at)` for retention |
| `case_audit` | `audit_id` | none required | `(case_id, occurred_at desc)`, `(retain_until)` |
| `denial_counters` | `(actor_key, window_start)` | same | `(window_start)` for retention |
| `retention_runs` | `run_id` | none | `(started_at)` |

### 5.9 State mapping

Every field that is in memory today has one home or an explicit reason to disappear.

| Current field | Location today | Persistent home | Notes |
|---|---|---|---|
| case identity | `cases` key / `state` key | `cases.case_id` | UUID, generated before insert |
| actor scope | `cases[].scope` pair | `cases.actor_key` | `user_id` only; equality with chat enforced at ingress |
| owner | `state[].owner` | `cases.actor_key` | Duplicate removed |
| expiry | `cases[].expires`, `state[].expires` | `cases.expires_at` | DB time |
| revision | `cases[].revision`, `state[].revision` | `cases.revision` | One authority |
| message-log revision | `session.revision` | `cases.log_revision` | Increments only on confirmed messages |
| pending message/resolution | `cases[].pending`, `state[].pending` | `pending_kind`, `pending_revision`, `pending_payload`, `pending_created_at` | One authority |
| pending credential | plaintext token in both maps | **none** | Option A: no credential exists |
| pending product change / case field | `state[].pending.productChange/caseField` | `pending_payload.product`, `pending_payload.field` | Same JSON shape validated in code |
| resolutions | `cases[].resolutions` Map | `resolutions` jsonb | One entry per conflict field |
| reconciled revision | `state[].reconciledRevision` | `reconciled_revision` | Gates `assess` |
| product attributes | `state[].product` | `product` jsonb | Used as assessment criteria |
| ordered messages | `session.messages[]` | `case_messages` rows | Survives restart |
| message ownership | `messageOwners` Map | `unique (actor_key, telegram_message_id)` | Survives restart |
| extraction result | recomputed on every read | `extraction_snapshot` + `extraction_log_revision` | Recovered, not recomputed, when valid |
| event dedupe | `createMemoryReplayStore` | `case_events` PK `(actor_key, update_id)` | Durable |

### 5.10 Invalidation rules

| Transition | `revision` | `log_revision` | Resolutions | Reconciled | Snapshot | Product |
|---|---|---|---|---|---|---|
| Message confirmed (observation/product) | +1 | +1 | Cleared unless reconciliation text | Cleared | Stale (log changed) | Set for the parsed product field; cleared when `target_drug` changes |
| Resolution confirmed | +1 | unchanged | Set for that field | Cleared | Still valid | unchanged |
| Reconciliation confirmed | +1 | +1 | Preserved | = new revision | Stale | unchanged |
| Message rejected (reserved; no command reaches it) | unchanged | unchanged | unchanged | unchanged | unchanged | unchanged |
| Pending change cancelled | +1 | unchanged | unchanged | Not written, so it no longer equals `revision`: reconcile again before `assess` | Still valid | unchanged |
| Expiry | unchanged | unchanged | unchanged | unchanged | unchanged | unchanged |

The rule "non-reconciliation confirmation clears resolutions" is today's behaviour (`case-session.js` line 49) and is preserved deliberately. The snapshot is bound to `log_revision`, not `revision`, so confirming a resolution does not force a provider call.

### 5.11 Why five additional objects are justified

| Object | Why a column on `cases` is not enough |
|---|---|
| `case_messages` | Unbounded ordered list, read as a log, needs per-message uniqueness and ordering. |
| `case_events` | Must be claimed before a mutation, read by a different request, survive restart, and carry an `update_id` identity that is not derivable from the case; audit is write-only and therefore cannot serve as a receipt. |
| `case_audit` | Append-only, operator-facing, must survive case deletion, and must never be readable by the runtime. |
| `denial_counters` | Must survive restart, be shared by every instance, and be readable without granting the runtime read access to audit. A per-process counter would reset and diverge; the audit table cannot be read back. |
| `retention_runs` | The purge must leave evidence that does not get purged by the same operation. |

A separate revisions-history table is still not justified: no current read path needs past patient state. If that becomes a requirement, it needs its own retention and access decision.

### 5.12 Deletion behaviour

- `case_messages` and `case_events` cascade when a case row is deleted. Only the purge function and the owner can delete.
- `case_audit` has no cascade. Its rows disappear only when `retain_until < now()`.
- `denial_counters` has no cascade and is not case-scoped. The purge function deletes rows with `window_start < now() - interval '1 day'`.
- The runtime role has no `DELETE` and no `TRUNCATE` anywhere.

---

## 6. RLS and permission design

### 6.1 Roles

| Role | Attributes | Purpose |
|---|---|---|
| `clinova_case_owner` | `NOLOGIN`, owns `case_store`, all tables, sequences and the purge function | Schema and function authority; not usable by the service |
| `clinova_runtime` | `LOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`, `NOCREATEDB`, `NOREPLICATION`, empty membership | Application identity |
| `clinova_purge` | `NOLOGIN`, owns nothing, empty membership, `USAGE` on `case_store`, `EXECUTE` on the purge function only | Retention entry point; never touches tables directly |
| Operator role | Platform migration authority | Applies DDL and may `SET ROLE clinova_purge`; never runs the service |

`clinova_runtime` MUST NOT be a member of `clinova_case_owner`, `clinova_purge` or any Supabase platform role. The existing `membership_empty` readiness check stays.

The purge function is `clinova_case_owner`'s object, is `SECURITY DEFINER`, and is the only path by which deletion happens. `clinova_purge` cannot read or write any case table; it can only call that function. The operator gains `clinova_purge` with `SET` and invokes `SET ROLE clinova_purge; select case_store.purge_expired($1);`. Because the function runs as its owner, the owner policies (not the caller's privileges) govern its table access. §6.10 specifies the function and the proof that the runtime cannot reach it.

### 6.2 Expected-privilege matrix

This is the authoritative allowlist. Readiness compares the live catalog to this table exactly.

| Object | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | REFERENCES | TRIGGER | MAINTAIN |
|---|---|---|---|---|---|---|---|---|
| schema `case_store` (no relation) | — | — | — | — | — | — | — | — |
| `case_store.cases` | yes | yes | column-level only | no | no | no | no | no |
| `case_store.case_messages` | yes | yes | no | no | no | no | no | no |
| `case_store.case_events` | yes | yes | column-level only | no | no | no | no | no |
| `case_store.case_audit` | no | yes | no | no | no | no | no | no |
| `case_store.denial_counters` | yes | yes | column-level only (`denials`) | no | no | no | no | no |
| `case_store.retention_runs` | no | no | no | no | no | no | no | no |

Schema privileges: `USAGE` on `case_store` = yes; `CREATE` = no. `USAGE` on `public` = yes (Stage 1); `CREATE` on `public` = no.

Sequence privileges are listed by object, not by wildcard:

| Sequence | Privilege |
|---|---|
| `case_store.case_messages_message_row_id_seq` (identity behind `case_messages.message_row_id`) | `USAGE` |
| `case_store.case_audit_audit_id_seq` (identity behind `case_audit.audit_id`) | `USAGE` |
| every other sequence in `case_store`, including `retention_runs_run_id_seq` | none |

Readiness resolves the two permitted sequences with `pg_get_serial_sequence` rather than assuming the default name, then requires every other sequence in the database to have no runtime privilege. `case_events`, `denial_counters` and `cases` have no identity sequence.

Function privileges:

| Grantee | Object | Privilege |
|---|---|---|
| `clinova_runtime` | `case_store.purge_expired(timestamptz)` | none |
| `clinova_purge` | `case_store.purge_expired(timestamptz)` | `EXECUTE` |
| `clinova_case_owner` | `case_store.purge_expired(timestamptz)` | owner; implicit `EXECUTE`, an explicit ACL entry is permitted |
| `PUBLIC` | `case_store.purge_expired(timestamptz)` | none (explicitly revoked) |
| any other role | `case_store.purge_expired(timestamptz)` | none; an unexpected grantee fails readiness |
| `clinova_purge` | schema `case_store` | `USAGE` |

Absent everywhere: `MAINTAIN` on any relation, for `clinova_runtime` and `clinova_purge` alike; any privilege on `public` tables (including clinical tables), on `auth`, `storage`, `vault`, `extensions`, `graphql`, `graphql_public`, `realtime`, `_realtime`, `supabase_functions`, `pgbouncer`, and on any relation added in future without an explicit matrix change. These absences are asserted by the readiness probe (§6.6), not assumed; `auth` is the project's own schema locally and is checked in full. `clinova_purge` holds no table privilege anywhere.

### 6.3 Column restrictions

`UPDATE` on `case_store.cases` is granted per column, never at table level:

- Granted: `revision`, `log_revision`, `pending_kind`, `pending_revision`, `pending_payload`, `pending_created_at`, `resolutions`, `reconciled_revision`, `product`, `extraction_snapshot`, `extraction_log_revision`, `updated_at`.
- Not granted: `case_id`, `actor_key`, `created_at`, `expires_at`. Ownership, identity and expiry are therefore immutable to the runtime even if a query tries. Tests that backdate `expires_at` do so as the owner, never as the runtime.

`UPDATE` on `case_store.case_events` is restricted to `outcome_status`, `outcome_payload`, `resulting_revision`, `completed_at`. `update_id`, `update_kind`, `request_digest`, `case_id`, `actor_key`, `telegram_message_id` and `claimed_at` cannot be rewritten, so a receipt's identity and digest are fixed at claim time.

`UPDATE` on `case_store.denial_counters` is restricted to `denials`. `actor_key` and `window_start` cannot be rewritten, so a counter cannot be moved to another actor or another window.

`INSERT` is granted at table level for `cases`, `case_messages`, `case_events`, `case_audit` and `denial_counters`. `case_audit` is insert-only: the runtime cannot read back what it wrote, which prevents the audit table from becoming an actor-visible cross-case oracle.

### 6.4 Row-level security

Every table in `case_store` gets:

```sql
alter table case_store.<table> enable row level security;
alter table case_store.<table> force row level security;
```

`FORCE` matters because the owner also bypasses policies otherwise.

Actor predicate:

```sql
actor_key = nullif(current_setting('clinova.actor', true), '')
```

Policies:

```sql
create policy cases_select on case_store.cases for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy cases_insert on case_store.cases for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy cases_update on case_store.cases for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

create policy messages_select on case_store.case_messages for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy messages_insert on case_store.case_messages for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

create policy events_select on case_store.case_events for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy events_insert on case_store.case_events for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy events_update on case_store.case_events for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

create policy denial_select on case_store.denial_counters for select to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy denial_insert on case_store.denial_counters for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
create policy denial_update on case_store.denial_counters for update to clinova_runtime
  using (actor_key = nullif(current_setting('clinova.actor', true), ''))
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));

create policy audit_insert on case_store.case_audit for insert to clinova_runtime
  with check (actor_key = nullif(current_setting('clinova.actor', true), ''));
-- No SELECT, UPDATE or DELETE policy on case_audit.
```

**Owner policies are required, not a loophole.** `FORCE ROW LEVEL SECURITY` also subjects the table owner to policies, so each table additionally gets one permissive policy `for all to clinova_case_owner using (true) with check (true)`. Without it, migrations and the security-definer purge function could not delete expired rows or counter rows. It does not widen runtime authority: the runtime is not the owner and is not a member. It does record the honest limit that the owner can rewrite history; that is a platform-trust boundary, not something RLS can prevent.

`case_store.retention_runs` has no runtime grant and no runtime policy; only the owner policy exists. `case_store.denial_counters` has actor-scoped runtime policies because the runtime must read its own counter back from `RETURNING denials`, and it has no `DELETE` policy.

`case_messages` does not need a join to `cases`: the composite foreign key guarantees that `(case_id, actor_key)` matches a real case row, so an actor-scoped insert cannot attach to another actor's case even if the service is wrong. `case_events` uses the same composite key, so a receipt cannot reference another actor's case; the constraint is deferred only to allow `/case_new` to claim before inserting its case.

Because RLS makes foreign rows invisible, a foreign `case_id` yields zero rows, not an authorization error. This is what makes "missing" and "someone else's" indistinguishable to the caller.

### 6.5 Actor context and pool hygiene

- `clinova.actor` is set with `set_config('clinova.actor', $1, true)` inside the transaction, as Stage 1 already does. It resets at COMMIT/ROLLBACK, so a pooled connection cannot carry an actor into the next checkout.
- The scoped query interface continues to reject session-level commands. The repository publishes only parameterised statements.
- Readiness asserts `current_setting('clinova.actor', true)` is empty at session level before a probe, which catches a leaked session GUC.
- `search_path` is pinned to `pg_catalog` at connection time; every repository statement schema-qualifies `case_store` objects. A malicious `search_path` cannot redirect a table reference.
- If a future change enables a session-level pooler mode, the design must be re-reviewed: transaction-local GUCs are the reason the current pool is safe.

### 6.6 Readiness algorithm

The probe runs in the read-only transaction that already exists, and returns `true` only if all of the following hold:

1. **Role properties** (unchanged): expected `session_role` and `current_role`, login, no inheritance, no superuser/bypass-RLS/createrole/createdb/replication, empty membership, no database/schema/relation/function ownership, no database/schema DDL, no `TEMP`, empty session actor.
2. **Schema privileges**: `USAGE` on `public` and `case_store` true; `CREATE` on both false.
3. **Expected grants present**: for every `(relation, privilege)` and every `(relation, column, privilege)` in §6.2/§6.3, including `denial_counters`, `has_table_privilege` / `has_column_privilege` is true.
4. **Expected grants exact, for every grantee**: list every ACL entry on the `case_store` schema and on every relation, column, sequence and function in it. Do not filter by role. Set aside only entries whose grantee is the object's owner, and require that owner to be `clinova_case_owner`. The rest must equal the 31 entries of §6.2 and §6.3, with no grant option on any of them. Any other grantee, privilege, object or grant option fails. An owner entry is permitted but not required, because the owner's rights are implicit; the check must not fail merely because the owner is absent from the ACL. An unset ACL is read through `acldefault`: an unset function ACL means `PUBLIC` may execute it, and `aclexplode` of null would return no rows and hide that.
5. **No privileges elsewhere**: for every relation, column and sequence in every other schema that is not internal, `has_*_privilege` is false for every privilege, `MAINTAIN` included. This replaces `no_relation_privileges` without weakening it. `auth` is one of these schemas: it is the project's own, holding the table that links logins to people, so it is checked in full, and `USAGE` and `CREATE` on it are also false. Internal means only `pg_*`, `information_schema` and the schemas in item 6. Function `EXECUTE` outside `case_store` keeps the Stage 1 policy and is not newly denied.
6. **Internal schemas are explicit negatives**: for each of `storage`, `vault`, `extensions`, `graphql`, `graphql_public`, `realtime`, `_realtime`, `supabase_functions` and `pgbouncer`, if the schema exists, `has_schema_privilege` is false for `USAGE` and `CREATE`, and `has_*_privilege` is false on every relation, column and sequence in it, `MAINTAIN` included. An absent schema is skipped because there is nothing to deny; it is not treated as automatically allowed. This replaces the Stage 1 `app_schemas` exclusion, which skipped those schemas: skipping is not a negative assertion. A platform grant that cannot be removed must be added to the matrix with a written reason instead of being excluded from the probe.
7. **Sequences exact**: `USAGE` on the two sequences resolved by `pg_get_serial_sequence` for `case_messages.message_row_id` and `case_audit.audit_id`; every other sequence in `case_store` and elsewhere has none.
8. **RLS posture**: `relrowsecurity` and `relforcerowsecurity` are true on all six tables; the policy names and commands match the expected set exactly, including the owner policy on every table and the absence of any runtime `DELETE` policy.
9. **Purge separation**: `clinova_purge` holds `USAGE` on `case_store` and `EXECUTE` on the function, and no relation privilege anywhere, `MAINTAIN` included; `PUBLIC` holds no `EXECUTE`; no role other than `clinova_purge` and the owner holds `EXECUTE`; the runtime cannot `SET ROLE` to the owner or purge role because its membership is empty.

The probe returns a single boolean. It never returns a partial reason to an unauthenticated caller, and it does not leak schema details in logs beyond a fixed code.

Item 4 can be read with one query. This is a sketch, like the rest of this document:

```sql
with ns as (
  select oid, nspacl, nspowner from pg_catalog.pg_namespace where nspname = 'case_store'
), entry as (
  select 'schema' as object, ns.nspowner as owner, a.*
    from ns cross join lateral pg_catalog.aclexplode(
      coalesce(ns.nspacl, pg_catalog.acldefault('n', ns.nspowner))) a
  union all
  select c.relname::text, c.relowner, a.*
    from pg_catalog.pg_class c join ns on ns.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault(
      (case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  union all
  select c.relname || '.' || t.attname, c.relowner, a.*
    from pg_catalog.pg_attribute t
    join pg_catalog.pg_class c on c.oid = t.attrelid join ns on ns.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(t.attacl) a   -- unset means no column grant
  union all
  select p.oid::regprocedure::text, p.proowner, a.*
    from pg_catalog.pg_proc p join ns on ns.oid = p.pronamespace
    cross join lateral pg_catalog.aclexplode(
      coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
)
select object, grantee, privilege_type, is_grantable from entry where grantee <> owner;
-- grantee 0 is PUBLIC. The result must equal the 31 expected entries; ownership is checked separately.
```

### 6.7 SQL injection and statement construction

- All values are bind parameters. No string interpolation of actor keys, case IDs, message text or tokens.
- Relation and column names are constants in repository code; no dynamic identifier construction.
- The repository exposes named operations (`createCase`, `stageMessage`, `confirmMessage`, `stageResolution`, `confirmResolution`, `reconcile`, `cancelPending`, `readCase`, `recordSnapshot`, `claimEvent`), not a general query builder.
- The scoped query interface already rejects non-string SQL and non-array parameters; that is a guard rail, not the security boundary.

### 6.8 What PostgreSQL enforces versus what code enforces

| Control | Enforced by |
|---|---|
| Actor cannot see or change another actor's row | RLS + `FORCE RLS` + column grants |
| Actor key cannot be reassigned | Column grant excludes `actor_key`; `WITH CHECK` |
| Message cannot attach to a foreign case | Composite foreign key |
| Duplicate Telegram message per actor | Unique constraint |
| Duplicate event application | Receipt primary key + single transaction |
| Lost update | `UPDATE ... WHERE revision = $expected` |
| Expiry | `expires_at > clock_timestamp()` after the row lock, repeated in the mutation predicate |
| Repeated denial growth | `denial_counters` upsert keyed by actor and window; never a receipt, never case-keyed |
| Audit cannot be rewritten by the runtime | No `UPDATE`/`DELETE`/`TRUNCATE` grant, no policy |
| Token is not stored in plaintext | No plaintext column exists; under the selected Option A no credential is stored, hashed or transmitted at all |
| Confirmation is the current pending operation | `pending_revision` + `pending_kind` (§8.5); no credential predicate under Option A |
| Command grammar and allowed fields | Application code |
| No clinical payload in audit | Application projection + constraints on `field_name`/`outcome` |

Application checks MUST still exist, because RLS answers "whose row is this", not "is this revision current" or "is this pending operation still valid". Neither layer is allowed to be treated as a substitute for the other.

### 6.9 Applying grants and rolling back

Grants are applied only by a forward migration run as the owner. The migration is idempotent (`grant`/`revoke` are naturally repeatable) and includes the RLS policies in the same file, so a database can never be left with grants but no policies.

Rollback is a new forward migration that revokes the matrix and drops the schema objects; it is not a down-migration. Before any production-like use, the operator must be able to restore the prior two-migration state from backup, because the case schema is additive.

### 6.10 Retention purge authority

The only deletion path is one function:

```sql
create function case_store.purge_expired(p_cutoff timestamptz)
returns table (deleted_cases integer, deleted_messages integer,
               deleted_events integer, deleted_audit_rows integer,
               deleted_denial_counters integer)
language plpgsql
security definer
set search_path = pg_catalog, case_store
as $$
begin
  if p_cutoff is null or p_cutoff > now() - interval '30 days' then
    raise exception 'retention cutoff must be at least 30 days old';
  end if;
  -- delete cases with expires_at < p_cutoff (cascades messages and events);
  -- delete audit rows with retain_until < now();
  -- delete denial_counters with window_start < now() - interval '1 day';
  -- insert one retention_runs row and one case_audit row;
  -- return the five counts.
end
$$;
revoke all on function case_store.purge_expired(timestamptz) from public;
grant execute on function case_store.purge_expired(timestamptz) to clinova_purge;
```

| Property | Resolution |
|---|---|
| Function owner | `clinova_case_owner`, the schema owner |
| Execution identity | `SECURITY DEFINER`, so table access uses the owner's privileges |
| `search_path` | Fixed to `pg_catalog, case_store`; all objects are schema-qualified |
| RLS during the call | `FORCE RLS` is still on; the owner policies `using (true)` permit the deletes. `row_security` is **not** disabled |
| Table access | `DELETE` on `cases` (cascades to `case_messages` and `case_events`), `DELETE` on `case_audit`, `DELETE` on `denial_counters`, `INSERT` on `retention_runs` and `case_audit` |
| Cutoff guard | Rejects a cutoff newer than `now() - 30 days`; a purge cannot shorten retention |
| Audit of the purge | One `retention_runs` row with counts, plus one `case_audit` row with `actor_key = 'system:retention'`, `change_kind='retention_purge'`, `outcome='purged'`, `retain_until = now() + interval '1 year'` |
| Atomicity | The function call is one transaction; a failure deletes nothing and commits no run row |
| Runtime denial | No `EXECUTE`; `PUBLIC` revoked; readiness asserts the runtime holds no `EXECUTE` on any owner-owned function; `NOINHERIT` plus empty membership blocks `SET ROLE` |
| Purge-role denial | `clinova_purge` has `USAGE` and `EXECUTE` only; it has no table privilege and no policy targets it, so a direct table statement fails with `42501` |
| Operator access | The operator is granted `clinova_purge` with `SET` and invokes `SET ROLE clinova_purge` for the call only |

Proof obligations for the real-PostgreSQL gate: the runtime calling the function fails; the runtime `SET ROLE` to owner or purge fails; the purge role inserting, selecting or deleting a case table fails; a too-recent cutoff raises and deletes nothing; a valid cutoff removes only expired cases, cascades their messages and receipts, deletes only matured audit rows and counters older than one day, and writes exactly one run row plus one retained audit row.

### 6.11 Requirement register for Sections 4–6

These IDs are the traceability anchors for `phase-1.5-stage2-acceptance-matrix-rev4.md`.

| ID | Requirement | Section |
|---|---|---|
| S2-ID-01 | Event identity is `(actor_key, update_id)`; `telegram_message_id` is separate and nullable | §4.3, §5.4 |
| S2-ID-02 | The signed v2 assertion covers `update_id`, `update_kind`, `message_id`, callback data and text | §2.1, §4.3 |
| S2-ID-03 | Authentication is stateless; no in-memory replay store in the production path | §4.3 |
| S2-ID-04 | Claim and completion of a receipt occur in the same transaction as the mutation | §4.4, §5.4 |
| S2-ID-05 | A digest mismatch for an existing identity is a conflict and applies nothing | §4.4 |
| S2-ID-06 | Missing, foreign or purged cases create no receipt | §4.4 |
| S2-ID-07 | Denial audit is caller-scoped, committed, and not readable by the caller | §4.4, §9 |
| S2-ID-08 | An uncertain commit is never auto-retried; a later same-identity retry returns the recorded outcome | §4.5 |
| S2-ID-09 | `check`, `assess` and `renal` are not receipted and write no clinical outcome | §4.3, §5.4 |
| S2-ID-10 | Receipt payload is limited to `status`, `case_id`, `revision`, `kind`; token and clinical values are forbidden by constraint | §5.4 |
| S2-ID-11 | An expired case is decided on the locked row and yields an audited `case_expired` receipt; it is never conflated with a missing case | §4.4, §5.2 |
| S2-ID-12 | Every v2-signed field is either header-carried and matched to the body or body-carried and signed; no signed field is uncompared | §2.1, §4.4 |
| S2-ID-13 | Expiry is decided with `clock_timestamp()` after the row lock and repeated in the mutation predicate; transaction-start `now()` is never used for authorisation | §4.4, §6.8 |
| S2-ID-14 | Repeated denial is bounded by a durable per-actor counter with a 60-second window, threshold 10, `rate_limited` 429 response, and no receipt or existence signal | §4.12, §5.6 |
| S2-DB-01 | `case_store` is a non-exposed schema owned by `clinova_case_owner` | §5.1 |
| S2-DB-02 | `cases` holds one authoritative revision, log revision, pending state, resolutions, reconciliation, product and snapshot binding | §5.2, §5.9 |
| S2-DB-03 | `case_messages` is ordered by `message_seq`, unique per actor/message, and composite-FK bound to the case owner | §5.3 |
| S2-DB-04 | `case_events` uses a non-null composite `(case_id, actor_key)` deferred FK | §5.4 |
| S2-DB-05 | `case_audit` is append-only, token-free, and survives case deletion | §5.5 |
| S2-DB-06 | `retention_runs` records each privileged purge and the operator's `session_user` | §5.7 |
| S2-DB-07 | Every current in-memory field is mapped or explicitly dropped | §5.9 |
| S2-DB-08 | State transitions invalidate resolutions, reconciliation and snapshot exactly as specified | §5.10 |
| S2-DB-09 | `denial_counters` is actor- and window-keyed, carries no case or clinical value, and is not a receipt | §5.6 |
| S2-SEC-01 | Owner, runtime and purge roles are separate with empty runtime membership | §6.1 |
| S2-SEC-02 | Readiness checks the exact expected-privilege matrix and fails on under- and over-grant | §6.2, §6.6 |
| S2-SEC-03 | Runtime `UPDATE` is column-restricted; identity, actor and expiry columns are immutable | §6.3 |
| S2-SEC-04 | RLS is enabled and forced with actor-scoped policies; audit has no read policy | §6.4 |
| S2-SEC-05 | Actor context is transaction-local and cannot leak through the pool | §6.5 |
| S2-SEC-06 | Readiness also checks RLS posture and the purge boundary | §6.6 |
| S2-SEC-07 | The purge function is owner-executed, `search_path`-fixed, `PUBLIC`-revoked and unreachable by the runtime | §6.10 |
| S2-SEC-08 | All repository values are bind parameters; identifiers are constants | §6.7 |
| S2-SEC-09 | PostgreSQL-enforced and application-enforced controls are explicitly separated | §6.8 |
| S2-SEC-10 | Readiness names the two permitted sequences, requires `clinova_purge` to be the only non-owner grantee with `EXECUTE` on the purge function, and asserts explicit negatives on the named internal schemas | §6.2, §6.6 |
| S2-OPS-01 | One 9 000 ms handler deadline inside the 10 000 ms response deadline; every inner budget is shorter; cancellation destroys the connection and aborts an uncommitted transaction; a post-COMMIT abort is uncertain | §4.8 |
| S2-OPS-02 | Liveness is database-free; readiness is full; startup fails closed | §4.9 |
| S2-OPS-03 | No in-memory fallback exists in the production composition | §4.10 |
| S2-OPS-04 | External provider calls occur outside database transactions | §4.7 |
| S2-OPS-05 | Same-case events serialize on the case row; same-identity events serialize on the receipt key | §4.6 |

---

## 7. Atomic transaction design

§4.4 defines the event lifecycle. This section fixes the transaction that implements it: statement order, isolation, lock order, compare-and-set predicates, the one permitted savepoint, and the exact point at which an outcome becomes uncertain.

### 7.1 Four transaction shapes

| Shape | Commands | Receipt | Case row lock | Writes | Success |
|---|---|---|---|---|---|
| **T1 case mutation** | `set`, `medications_reset`, `reconcile`, `resolve`, `confirm`, `cancel` | yes | yes, first | `case_events`, `cases`, `case_messages` (confirm only), `case_audit` | one COMMIT |
| **T2 create** | `/case_new` | yes | none (no case yet) | `case_events`, `cases`, `case_audit` | one COMMIT |
| **T3 denial** | any case-scoped command whose case is missing, foreign or purged | **no** | none | `denial_counters`, sometimes `case_audit` | one COMMIT |
| **T4 read** | `check`, `assess`, `renal` | **no** | none | `check` may write a snapshot in a second short transaction | one read-only transaction, plus optionally one short write transaction |

No transaction touches more than one case. That is what makes the lock order and the deadlock argument trivial.

**Some rejections happen before any transaction, and they are not receipted.** Assertion failure, wrong content type, oversized body, unknown command, malformed command grammar, an actor outside the allowlist, and a message over the length limit are all decided before the repository is called. They produce `invalid_input` or `assertion_*` deterministically and write nothing. That is deliberate and it has one consequence worth stating: because no receipt is claimed, a later correctly signed request with the same `update_id` but a different body is not a digest conflict. The first request changed nothing, and altering the body requires the signing key. It is also structurally necessary: a malformed body may not contain a parseable `case_id`, so there is nothing to attach a receipt to. These events are outside the narrowed audit guarantee for the same reason (§9.2).

### 7.2 T1: the case-scoped mutation

The repository executes these statements in this order on one connection, inside one transaction.

1. `BEGIN`, `set_config('clinova.actor', $actor, true)`, statement/lock/idle timeouts (§4.8). Existing `withActor` does this.
2. Lock and read the case:

```sql
select case_id, revision, log_revision, expires_at,
       pending_kind, pending_revision,
       pending_payload, pending_created_at,
       resolutions, reconciled_revision, product, extraction_log_revision
  from case_store.cases
 where case_id = $1
 for update;
```

RLS makes a foreign row invisible, so "missing" and "someone else's" both return zero rows. `FOR UPDATE` requires `UPDATE` on at least one column of the table, which the matrix provides (§7.8).

3. **Zero rows → T3.** The denial path runs in this same transaction (§7.4). No receipt is created.
4. **Row returned but `expires_at <= clock_timestamp()` → expired path.** Claim the receipt as in steps 5–6. If the claim conflicts, return the recorded outcome and commit; if it succeeds, insert audit `expiry_refused`, complete the receipt as `case_expired`, COMMIT. No mutation. The claim is safe because the case row exists and is owned.
5. Claim the event:

```sql
insert into case_store.case_events
  (actor_key, update_id, update_kind, telegram_message_id, request_digest, case_id)
values ($1, $2, $3, $4, $5, $6)
on conflict (actor_key, update_id) do nothing
returning actor_key;
```

6. **Zero rows claimed → read the existing receipt** (`select request_digest, outcome_status, outcome_payload, resulting_revision, completed_at ... where actor_key = $1 and update_id = $2`). Digest differs → `event_conflict`, audit, no mutation, COMMIT. Digest equal and completed → return the recorded outcome and COMMIT. Digest equal and not completed → invariant violation: abort and return `db_conflict`. Because the primary key begins with `actor_key`, the row it conflicted with is always this actor's; if the follow-up select cannot see it, the atomicity invariant is broken.
7. `savepoint s2_mutation`.
8. Execute the mutation. Staging first checks message ownership for the actor, because a doomed confirmation should be refused before a pending operation is created:

```sql
select 1 from case_store.case_messages
 where actor_key = $1 and telegram_message_id = $2;
```

A hit → `invalid_input`, reason `duplicate_message`, audit `message_staged` (rejected), no pending operation. This check is stable for messages already confirmed into this case, because the case row is locked. It is not stable across cases: another case of the same actor is a different lock, so a concurrent confirmation can still insert the same `telegram_message_id` after this check. That race is the one the unique index catches, and §7.7 recovers it at confirmation time.

Staging then updates the case:

```sql
update case_store.cases
   set pending_kind       = $3,
       pending_revision   = revision,
       pending_payload    = $4::jsonb,   -- Option A: no credential column
       pending_created_at = now(),
       updated_at         = now()
 where case_id = $1
   and revision = $2
   and pending_kind is null
   and expires_at > clock_timestamp()
returning revision;
```

Message confirmation, as one statement so the message row and the revision cannot diverge:

```sql
with applied as (
  update case_store.cases
     set revision            = revision + 1,
         log_revision        = log_revision + 1,
         pending_kind        = null,
         pending_revision    = null,
         pending_payload     = null,
         pending_created_at  = null,
         resolutions         = $6::jsonb,
         reconciled_revision = case when $7::boolean then revision + 1 else null end,
         product             = $8::jsonb,
         updated_at          = now()
   where case_id = $1
     and revision = $2
     and pending_kind = $3
     and pending_revision = $2
     /* the confirmation predicate of §8.5 */
     and expires_at > clock_timestamp()
  returning revision, log_revision
)
insert into case_store.case_messages
  (case_id, actor_key, message_seq, telegram_message_id, body, confirmed_revision)
select $1, $4, log_revision, $5, $9, revision from applied
returning message_row_id;
```

`message_seq` comes from the post-update `log_revision`, so it is gap-free per case. A zero-row result means either expiry crossed between the lock and the statement, or the confirmation predicate failed; step 9 distinguishes them. Resolution confirmation is a plain `UPDATE` with `jsonb_set(resolutions, array[$field], $value, true)` and `reconciled_revision = null`.

`resolutions` clearing is driven by the stored `pending_kind = 'reconciliation'`, not by the message text. Today `case-session.js` inspects the text; the persisted kind is the same fact with one authority.

Cancellation clears the pending operation and applies nothing:

```sql
update case_store.cases
   set revision           = revision + 1,
       pending_kind       = null,
       pending_revision   = null,
       pending_payload    = null,
       pending_created_at = null,
       updated_at         = now()
 where case_id = $1
   and revision = $2
   and pending_kind is not null
   and pending_revision = $2
   and expires_at > clock_timestamp()
returning revision;
```

The cancelled kind is taken from the row read under the lock in step 2, never from the command. `log_revision`, `resolutions`, `reconciled_revision`, `product` and the snapshot are not written. The staged payload is gone once this commits.

9. **Zero rows affected → diagnose on the still-locked row:**

```sql
select expires_at <= clock_timestamp() as expired, revision, pending_kind
  from case_store.cases where case_id = $1;
```

`expired` → complete as `case_expired`; otherwise complete as `invalid_input` with reason `confirmation_stale` or `pending_operation_exists`. For `cancel`, a different `revision` gives `revision_mismatch`, and the same revision with no pending kind gives `no_pending_operation`. In every case, audit and COMMIT; nothing was mutated.

10. **A constraint violation inside the savepoint** is handled by §7.7. Only the message-ownership unique violation is recoverable; everything else aborts the transaction.
11. Insert `case_audit` in the same transaction.
12. Complete the receipt:

```sql
update case_store.case_events
   set outcome_status = $3, outcome_payload = $4::jsonb,
       resulting_revision = $5, completed_at = now()
 where actor_key = $1 and update_id = $2 and completed_at is null;
```

Exactly one row must be affected. Zero or two is an invariant violation; abort.
13. `COMMIT`, once. No statement runs after it inside the transaction.

### 7.3 T2: `/case_new`

`/case_new` has no case to lock, so it serializes on the receipt key. The application generates `case_id` before the transaction.

1. `BEGIN`, set actor.
2. **Cap the actor's live cases, before the claim.** Without a bound, one authenticated actor can create rows without limit: every case is a durable row plus a receipt plus audit, retained 30 days after it expires.

```sql
select count(*) as live
  from case_store.cases
 where actor_key = $1
   and expires_at > clock_timestamp();
```

`live >= 20` → read the receipt for this event, as in step 4. If one exists, return its recorded outcome, so a repeat of an earlier success still returns that case, or `event_conflict` when the digest differs. If none exists, audit `case_created` (rejected, reason `case_limit_reached`, no `case_id`), return `invalid_input`, COMMIT. Nothing is claimed and no case is created.

This refusal has no receipt, because a receipt must reference a real case (§5.4) and there is none. A repeated delivery is therefore counted again: it is refused again, with another audit row, or it creates the case if room has appeared. Either is correct, because the first delivery changed nothing.

The bound is soft under concurrency: two simultaneous `/case_new` calls by the same actor can both count 19 and both insert, so the live set can reach 21 at most for that actor, and it decays as cases expire. A hard bound would require serialising the actor across transactions, which the design does not do (§7.6).

3. Claim with the generated `case_id`:

```sql
insert into case_store.case_events
  (actor_key, update_id, update_kind, telegram_message_id, request_digest, case_id)
values ($1, $2, $3, null, $4, $5)
on conflict (actor_key, update_id) do nothing
returning actor_key;
```

The composite foreign key is deferred, so the claim may precede the case row.
4. Zero rows claimed → read the existing receipt. Same digest and completed → return its `case_id`. Different digest → `event_conflict`. Not completed → `db_conflict`.
5. Insert the case; the database owns the clock:

```sql
insert into case_store.cases (case_id, actor_key, expires_at)
values ($1, $2, now() + make_interval(secs => $3))
returning revision;
```

6. Audit `case_created` (applied), complete the receipt as `case_created` with revision 0, COMMIT.

A concurrent duplicate waits on the receipt key (§4.4), then either returns the winner's `case_id` or, if the winner rolled back, claims and creates its own. The deferred foreign key is checked at COMMIT, by which time the case row exists.

### 7.4 T3: the denial path

Entered only from step 3 of T1, after RLS has already hidden the row. There is no case id in the counter, so the control cannot reveal whether the case exists.

1. Upsert the window counter (§4.12) and read it back:

```sql
insert into case_store.denial_counters as c (actor_key, window_start, denials)
values ($1, date_bin('1 minute', clock_timestamp(), timestamptz 'epoch'), 1)
on conflict (actor_key, window_start) do update set denials = c.denials + 1
returning denials;
```

2. `denials <= 10` → insert one `case_audit` row (`ownership_denied`, outcome `denied`, reason `case_unavailable`), return `invalid_input`, COMMIT.
3. `denials = 11` → insert one audit row with reason `denial_rate_limited`, return `rate_limited`, COMMIT.
4. `denials > 11` → no audit row, return `rate_limited`, COMMIT.
5. If the counter write fails, the transaction aborts and the response is `service_unavailable`. Nothing is claimed and nothing is mutated; failing closed is preferred to an unbounded denial path.

### 7.5 T4: reads and the snapshot

A read command sets the actor, reads the case and its ordered messages in one short `READ ONLY` transaction, and never holds that transaction across a provider call (§4.7). Expiry is decided with `clock_timestamp()` after the read; an expired case returns `case_expired` without a receipt, because read commands are not receipted.

`check` then calls extraction outside any transaction and persists the snapshot in a second short transaction:

```sql
update case_store.cases
   set extraction_snapshot = $2::jsonb,
       extraction_log_revision = $3,
       updated_at = now()
 where case_id = $1
   and log_revision = $3
   and expires_at > clock_timestamp();
```

Zero rows means a message was confirmed meanwhile or the case expired: discard the snapshot and retry the read once from fresh state (§4.7). The snapshot write is not receipted and is audited only when it actually advances `extraction_log_revision`, so repeated reads at one revision write no audit rows.

The current `run(actor, fn, readOnly)` in `src/db/postgres.js` is the readiness probe, not a general read path: it deliberately does not set `clinova.actor` and it asserts the current role policy. Stage 2 needs an actor-scoped read-only transaction that sets the transaction-local GUC and skips the role assertion. That is an implementation-gate change, not something this design performs.

### 7.6 Isolation, lock order, deadlocks

- **Isolation is `READ COMMITTED`.** The guarantees come from the case-row lock, the receipt primary key, the CAS predicates and the unique constraint on message ownership, not from snapshot isolation. `SERIALIZABLE` would introduce `40001` retry loops that the 9 000 ms deadline cannot absorb.
- **Lock order is fixed:** case row → receipt claim → mutation → audit → receipt completion. `/case_new` uses receipt → case, but it can never contend with a case-scoped transaction for the same keys: the case does not exist yet, and the event key is a different `update_id`.
- No command locks two case rows. There is no `FOR SHARE`, no advisory lock, and no lock escalation. The purge is the only operation that touches many case rows, and it skips locked ones (§10.4).
- A deadlock (`40P01`) or a serialization failure (`40001`) is impossible under this design; if either occurs it is a defect, so it aborts the transaction, returns `service_unavailable` and raises an alert (§11.6). It is never silently retried.
- `lock_timeout = 2 000 ms` bounds every wait for the case row and for the receipt key. `statement_timeout = 5 000 ms` bounds the transaction's statements. Both are shorter than the 7 000 ms database operation budget (§4.8).

### 7.7 The one savepoint, and which violations are recoverable

An error inside a PostgreSQL transaction aborts the whole transaction; a receipt cannot be written afterwards. The design therefore uses exactly one savepoint, placed after the claim and before the mutation, and recovers only the one violation that is a legitimate domain outcome:

| Condition | SQLSTATE | Action | Receipt | Public result |
|---|---|---|---|---|
| `case_messages` unique `(actor_key, telegram_message_id)` | `23505` | `rollback to savepoint s2_mutation`, then audit + complete | `invalid_input`, reason `duplicate_message` | 400 |
| CAS affected zero rows | none | diagnose (step 9), then audit + complete | `invalid_input` or `case_expired` | 400 / 200 |
| Any other unique violation | `23505` | abort whole transaction | none | 503 |
| Foreign-key violation | `23503` | abort; invariant alert | none | 503 |
| Check or not-null violation | `23514`, `23502` | abort; invariant alert | none | 503 |
| Lock timeout | `55P03` | abort; connection destroyed | none | 503 |
| Statement timeout / cancellation | `57014` | abort; connection destroyed | none | 503 |
| Permission denied | `42501` | abort; permission alert | none | 503 |
| Serialization / deadlock | `40001`, `40P01` | abort; defect alert | none | 503 |

`ROLLBACK TO SAVEPOINT` keeps the case-row lock and the claim; only the failed statement is undone. The savepoint is never nested and is never used to implement retries.

### 7.8 Privilege sufficiency of the matrix

The matrix in §6.2 must be sufficient for every statement above, otherwise readiness is green and the service still fails. The documented rules and the corresponding grants:

| Statement family | PostgreSQL requirement | Matrix provides |
|---|---|---|
| `select ... for update` on `cases` | `SELECT`, plus `UPDATE` on at least one column | table `SELECT`; column `UPDATE` on 12 columns |
| `update cases ... where ...` | `UPDATE` on the set columns, `SELECT` on referenced columns | both |
| `insert case_messages ... returning message_row_id` | `INSERT`; `SELECT` on the returned column | both |
| `insert case_events ... on conflict (actor_key, update_id) do nothing` | `INSERT`; `SELECT` on the conflict target | both |
| `update case_events ... returning` | `UPDATE` on 4 columns; `SELECT` | both |
| `insert case_audit` | `INSERT` only; no `RETURNING` is used | `INSERT` |
| `insert denial_counters ... on conflict ... returning denials` | `INSERT`, `SELECT`, `UPDATE (denials)` | all three |
| read transactions | `SELECT` | table `SELECT` |
| snapshot advance | `UPDATE` on 3 columns; `SELECT` | both |

No statement needs `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` or table-level `UPDATE`, and the matrix denies exactly those. `case_messages` is never locked, so its missing `UPDATE` grant does not matter. This is also a readiness-test obligation: the real-PostgreSQL gate must execute each statement family as `clinova_runtime`, not infer permission from the grant list.

### 7.9 Point of no return

The repository records whether `COMMIT` has been sent. Before it, an abort is a clean failure and the same event may apply on retry. After it, an abort is an uncertain outcome: the transaction may be durable. The response is `service_unavailable`, never success and never `invalid_input`, and the caller recovers through the receipt on a same-identity retry (§4.5, §4.8). No internal retry is permitted after `COMMIT` has been attempted.

---

## 8. Confirmation and replay lifecycle

### 8.1 The pending-operation state machine

A case has at most one pending operation, and the schema enforces it: `pending_kind`, `pending_revision`, `pending_payload` and `pending_created_at` are either all present or all absent (§5.2).

| State | `pending_kind` | Next legal transitions |
|---|---|---|
| idle | null | stage (message, resolution, reconciliation) |
| staged | one of five kinds | confirm → applied; cancel → cancelled; case expiry → expired; purge → deleted |
| applied | null | stage again at the new revision |
| cancelled | null | stage again at the new revision |
| expired | unchanged | purge only; no transition back |
| purged | row gone | none |

Staging is refused while a pending operation exists (`pending_operation_exists`). Confirmation is the only transition that applies a pending operation. Confirmation and cancellation each increment `revision` by one. Message confirmation also increments `log_revision`; resolution confirmation does not.

**Cancellation (DEC-07).** `cancel <revision>` clears the pending operation without applying it. Pending can be cleared only by confirmation, cancellation or case expiry, and both commands increment `revision`, so it remains impossible to have two different pending operations at the same revision. That property is what lets Option A bind a confirmation to `(revision, kind)` without a secret (§8.3): after a cancel, a confirmation written for the cancelled change names a revision that has passed and can never apply to a later one, even of the same kind. A confirm and a cancel for one pending operation serialise on the case row; whichever commits first wins, and the other is receipted as `invalid_input`. Repeating a cancel with a new update changes nothing. `rejectMessage` in `case-session.js` stays unreachable and is not the model for this command, because it leaves the revision unchanged.

### 8.2 What a confirmation binds to

A confirmation is valid only when all of the following hold, on the row locked by T1:

1. the verified actor owns the case (RLS and the composite key, not application code);
2. the case is live at `clock_timestamp()`;
3. `pending_kind` equals the kind in the signed command text;
4. `pending_revision` equals the revision in the signed command text;
5. the confirmation predicate of §8.5 holds — under Option A that is the revision/kind check, under B it adds the credential check;
6. the receipt identity has not been used for a different digest.

The payload that is applied is the server-stored `pending_payload`, never a value supplied by the confirmation message. The confirmation text carries only the revision and the kind. `case-session.js` already re-reads the pending payload rather than accepting it again from the caller; the persisted design keeps that property.

### 8.3 OD-3: confirmation-credential exposure — decided: Option A

**Decided 2026-11-10 by Omar Mohammed: Option A, A-plain** (`docs/designs/phase-1.5-stage2-od3-decision.md`). Nothing secret is sent to Telegram or written to n8n execution history, no `confirmation_secret` exists, and `case_audit.confirmation_fingerprint` is always null. The three forms are retained below because the decision's rationale rests on the comparison.

| Form | `confirmation_required` carries | Stored verifier | Staging recovery after uncertain commit | New secret | Grammar |
|---|---|---|---|---|---|
| **A — withheld** | `case_id`, `revision`, `kind` | none (A-plain; a keyed fingerprint was considered as A2 and not adopted) | **works**: retry returns revision + kind; confirm needs nothing secret | no | `confirm <revision> <kind>` |
| **B1 — random, returned — not selected** | credential (128-bit, UUID-shaped) | `sha256(credential)` | **cannot work**: the receipt may not store the credential, and the hash cannot be inverted | no | `confirm <credential> <revision>` |
| **B2 — derived, returned — not selected** | credential (128-bit, UUID-shaped) | none, or the same hash for constant-time compare | **works**: the credential is re-derived from the locked pending row | yes | `confirm <credential> <revision>` |

**Option A** is the privacy position: nothing secret is ever sent to Telegram or written to n8n execution history, and the server does not need a confirmation secret for verification. Its cost is a command-grammar change in the ingress and a schema change: the credential column and its co-variance check are removed. The audit-fingerprint variant **A2** — `HMAC-SHA256(confirmation_secret, case_id ‖ revision ‖ kind ‖ pending_created_at)`, truncated to 128 bits — was considered alongside A and **not adopted**, because the audit row already carries `case_id`, `revision`, `change_kind`, `update_id` and `occurred_at`, and A2 would add a credential and a rotation procedure to duplicate them. It remains reachable by a later decision, which would be a schema migration plus a credential decision. An unkeyed digest of `(case_id, revision, kind)` is recomputable by anyone who can read the prompt, so it is an identifier, not a secret, and must never be described as one.

**Option B1** preserves today's grammar and schema exactly. It is the strongest credential — random, not derivable from anything stored — but it breaks outcome recovery for staging commands: if `set` commits and the response is lost, the retry finds a completed `confirmation_required` receipt, which by constraint cannot contain the credential, and the stored hash cannot be turned back into a usable credential. The actor would have to send a new update, which would be refused because a pending operation already exists. Recovering B1 requires either storing the credential reversibly (rejected by P-10) or adding a credential-reissue command with its own receipt and rate limit (not in scope).

**Option B2** is B1 with the credential derived by A2 and returned. Recovery works and the grammar is unchanged, but the credential is exposed in the chat and in n8n logs, and it is stable for the life of the pending row.

**Selected: Option A.** It removes the exposure, preserves recovery without storing anything secret, and removes a column rather than adding one. The acceptance matrix rows were re-issued in revision 2, and B1 is recorded as incompatible with durable staging recovery. §8.4 lists the invariant properties that would apply to any form; §8.5 gives the predicate and grammar, of which the A row is now the operative one.

### 8.4 Credential properties, invariant across forms

These are the properties any form that uses a credential must satisfy. The selected Option A has no credential, so they hold vacuously and are retained unchanged: a future B-form, or a later A2 fingerprint, must meet them rather than re-derive them.

- 128 bits of entropy, rendered as a UUID-shaped string so the existing envelope validator continues to accept it. Under Option A there is no credential in the envelope at all.
- Constant-time comparison of the presented value or its hash; never `===` on a secret.
- Never written to `case_audit`, `case_events`, structured logs or error messages. The audit stores only a keyed fingerprint, or nothing under Option A.
- Never stored in plaintext. B1 and B2 store at most `sha256(credential)`; A stores nothing.
- Single-use is enforced by state, not by a used-token table: the same transaction that applies the mutation clears `pending_*`, so a second confirmation at the old revision fails the CAS.
- A credential from another case, another actor or another revision fails the predicate. RLS makes another actor's case invisible before the predicate is even evaluated.
- Under B2 (not selected), rotating `confirmation_secret` invalidates every outstanding credential: those confirmations return `invalid_input` until the operation is restaged. That is an operational consequence, not a silent failure.
- Under B1 (not selected), there is no secret to rotate, and no way to recover a lost credential.

### 8.5 Confirmation predicate and command grammar

| Form | Predicate on the locked row | Command |
|---|---|---|
| A | `pending_kind = $kind and pending_revision = $revision` | `confirm <revision> <kind>` |
| B1 (not selected) | `pending_kind = $kind and pending_revision = $revision and pending_token_hash = $hash` | `confirm <credential> <revision>` |
| B2 (not selected) | same as B1, with the expected credential re-derived from the locked row | same as B1 |

Under Option A, binding to `(revision, kind)` is sufficient because §8.1 makes two pending operations at one revision impossible. Under B1 and B2 the credential is an additional factor, not a replacement for the revision check.

`cancel <revision>` has the same form in every option and carries no credential and no kind, because one revision has at most one pending operation. In both commands the revision is `0` or a whole number up to 1 000 000 without a sign or leading zero. A missing or extra argument is malformed and is refused before any transaction (§7.1).

### 8.6 Replay matrix

| Replayed event | Durable state | Outcome |
|---|---|---|
| Any mutating event, first delivery, commits | completed receipt | original outcome |
| Same event, concurrent delivery | winner holds the key | waits, then returns the recorded outcome; the loser applies nothing |
| Same `update_id`, different digest | receipt exists | `event_conflict`, audited, no mutation |
| `set`/`resolve`/`reconcile` replay after commit | receipt `confirmation_required` | returns revision + kind; under the selected A the client confirms with them (B2 would re-derive a credential; B1 was the unrecoverable case) |
| `confirm` replay after commit | receipt `change_confirmed` | returns the same revision and kind; the pending operation is gone, but the receipt answers first |
| `cancel` replay after commit | receipt `change_cancelled` | returns the same revision and kind; nothing moves, and a change staged since is untouched |
| Staging replay after that change was cancelled | receipt `confirmation_required` | returns the old revision and kind; confirming them is refused, because the revision has passed |
| Same event after case expiry | receipt `case_expired` | returns `case_expired` for as long as the case row exists |
| Same event after purge | receipt and case are gone | treated as a new event: denial path, `invalid_input`, counter incremented; no existence signal |
| `check`/`assess`/`renal` replay | no receipt | recomputed from persisted state; no clinical value is ever recovered from the ledger |

The purge case is the only one where idempotency is lost, and it is bounded by 30 days after expiry. It cannot reveal whether the case once existed, because the denial path returns the same response as a case that never existed.

### 8.7 Staging recovery is the deciding property

The disputed case is an uncertain commit on a staging command. The receipt is complete and says `confirmation_required`; the response that carried the outcome is lost. Under the selected Option A the retry returns everything the actor needs — revision and kind — and the operation can be confirmed without a second mutation. B1 fails exactly here: the credential is not in the receipt, not derivable from the hash, and a fresh `set` is refused because a pending operation exists, so the actor is stuck. B2 would also recover, by re-deriving the credential, but it exposes that credential and was not selected. This is why B1 is recorded as incompatible with P-8 rather than as merely less convenient.

### 8.8 No confirmation without a case

A confirmation is a case-scoped command, so it takes the T1 path: lock, then claim. A missing, foreign or purged case never creates a receipt and never reaches the predicate. A confirmation for an expired case produces the audited `case_expired` receipt. This is the same rule as every other mutating command; confirmation is not special.

---

## 9. Audit design

### 9.1 Purpose and non-purpose

The audit table answers "what did the system decide, for which actor, at which revision, and why was it refused". It is not a receipt ledger, not a clinical record and not a debugging log. Receipts are readable by the runtime; audit is not. Case content is readable through the case tables and never through audit.

### 9.2 The guarantee, stated precisely

**Atomic with the decision:** every audit row for an in-transaction event is written in the same transaction as the mutation or rejection it describes. That covers staging, confirmation, cancellation, revision conflicts, stale confirmations, duplicate messages, expiry refusal, ownership denial under the threshold, snapshot advance and the purge itself. If the transaction aborts, neither the decision nor its audit row exists.

**Not covered:** events that never reach a transaction. These are assertion failures, malformed bodies, unknown or unparsable commands, disallowed actors, and any request that fails while the database is unavailable. The design does not claim an audit row for them. The denial path is a partial exception: it is audited when the counter transaction commits, and not audited when that transaction fails.

This is narrower than "every request is audited" and it is the only claim the mechanism can keep.

### 9.3 Event taxonomy

| `change_kind` | Written by | `outcome` | Notes |
|---|---|---|---|
| `case_created` | `/case_new` | `applied` or `rejected` | `case_id`, revision 0; rejected, with neither, when the actor is at the live-case cap (reason `case_limit_reached`) |
| `message_staged` | `set`, `medications_reset`, `reconcile` | `applied` or `rejected` | rejected for pending, revision or a pre-checked duplicate message |
| `message_confirmed` | `confirm` (message kinds) | `applied` or `rejected` | `field_name` when a product field changed; rejected when a duplicate raced the staging pre-check |
| `resolution_staged` | `resolve` | `applied` or `rejected` | `field_name` |
| `resolution_confirmed` | `confirm` (resolution) | `applied` or `rejected` | `field_name`; rejected when the predicate fails |
| `reconciliation_confirmed` | `confirm` (reconciliation) | `applied` or `rejected` | sets `reconciled_revision` |
| `pending_cancelled` | `cancel` | `applied` or `rejected` | applied: `revision_after` = `revision_before` + 1; rejected: reason `no_pending_operation` or `revision_mismatch`. `field_name` is null; the staging row at the same revision says what was staged |
| `expiry_refused` | T1 step 4 | `expired` | `case_expired` receipt |
| `ownership_denied` | T3 | `denied` | caller-scoped; reason `case_unavailable` or `denial_rate_limited` |
| `event_conflict` | T1 step 6 | `conflict` | reason `digest_mismatch`; added to the §5.5 vocabulary in this revision |
| `snapshot_written` | T4 snapshot advance | `applied` | only when `extraction_log_revision` advances |
| `retention_purge` | purge function | `purged` | `actor_key = 'system:retention'` |
| `revision_conflict` | — | — | reserved; a CAS failure is recorded on the attempted operation with reason `revision_mismatch` |
| `confirmation_rejected` | — | — | reserved; a failed confirmation is recorded on the attempted confirmation with outcome `rejected` |
| `message_rejected` | — | — | reserved; a cancelled change is recorded as `pending_cancelled` |
| `product_updated` | — | — | reserved; a product change is recorded on `message_confirmed` with `field_name` |

`revision_conflict` is retained in the check constraint but is not written in Stage 2: a CAS failure is not a separate event, it is the outcome of the operation that was attempted, so it is recorded on that operation's row with `outcome = 'rejected'` and `reason_code = 'revision_mismatch'` or `'pending_operation_exists'`. `event_conflict` is written, and it is separate because a digest conflict is a different fact from a failed predicate: the same identity arrived with different content. Recording it as a revision conflict would corrupt the taxonomy.

### 9.4 Field rules

- `case_id` is null only for a pre-case denial; every other row carries it, including rows written after the case row is locked.
- `update_id` is the signed Telegram update identity. It is not a receipt: the audit row is never read back by the runtime.
- `revision_before` and `revision_after` are the case revision around the decision. A rejection writes the same value twice or leaves `revision_after` null.
- `confirmation_fingerprint` is always null under Option A (A-plain); it is reserved for a future A2 keyed fingerprint and must not be populated. No credential ever appears.
- `field_name` is the only clinical-adjacent value: a bounded identifier matching `^[a-z_]{1,50}$`. It never carries a value, a quote, a note or a medication name.
- `reason_code` is a closed internal vocabulary (§9.5), not free text.
- `occurred_at` defaults to `now()`, deliberately: one transaction writes one consistent instant. It records when the decision took effect; it never authorises the decision.
- `retain_until` is set from the case expiry (§10.3), not from a caller-supplied value.

Never recorded: message text, patient identifiers beyond `actor_key`, renal output, extraction output, provider text, clinical assessment, SQL, stack traces, credentials or IP addresses.

### 9.5 Reason-code vocabulary

`case_unavailable`, `denial_rate_limited`, `case_expired`, `revision_mismatch`, `pending_operation_exists`, `no_pending_operation`, `confirmation_stale`, `duplicate_message`, `invalid_confirmation`, `digest_mismatch`, `case_changed`, `case_limit_reached`, `retention_cutoff_too_recent`, `snapshot_stale`.

The list is closed in code and asserted in tests. §5.5 has no database check on `reason_code`; adding one is optional at the implementation gate, because the application already restricts it and a check constraint would need a migration to extend.

### 9.6 Read path and tamper evidence

- The runtime has `INSERT` and no `SELECT`, `UPDATE` or `DELETE` on `case_audit`. It cannot read back what it wrote, so audit cannot become an actor-visible cross-case oracle.
- There is no service endpoint that reads audit. Operators read it with the owner role over a protected connection; the readiness probe never reads it.
- `FORCE RLS` applies to the owner too, so owner policies are required (§6.4). The owner can rewrite history; that is the platform-trust boundary, not something RLS can prevent.
- A hash chain was rejected for Stage 2. It serialises every insert on one head row, adds write amplification to the hot path, and the owner could still rewrite the chain. A write-once external sink is the only real answer and is out of scope; it is recorded in §16.

### 9.7 Volume and retention

One row per mutating event, one per in-transaction rejection, at most eleven per actor per minute for denials (ten under the threshold plus the boundary row), one per snapshot advance and one per purge run. Reads that do not advance the snapshot write nothing. Retention is §10.3.

---

## 10. Expiry and retention

### 10.1 Case lifetime

- Default TTL is 30 minutes, matching `createCaseSessions` (`ttlMs = 30 * 60 * 1000`). The configured maximum stays 24 hours: the constructor enforces it and the `cases` table now refuses insert beyond `created_at + interval '24 hours'` (§5.2), so a bind-parameter bug cannot create a longer-lived case.
- `expires_at` is fixed at creation (`now() + make_interval(secs => $ttl)`) and never extended; the runtime has no `UPDATE` on it (§6.3). Confirming a message does not slide the window. A longer-lived case requires a new `/case_new`, which is the current behaviour and avoids an unbounded session.
- Expiry is a property of the case, not of the connection or the process. A restart neither extends nor shortens it.

### 10.2 Expiry is not deletion

Today `current()` deletes an expired case on first access (`case-session.js` line 16). The persisted design does **not** delete on read:

- The expired row stays until the purge, so `case_expired` is a stable answer for as long as the row exists, and a receipt recorded against it remains readable.
- Expiry is decided with `clock_timestamp()` after the row lock and repeated in the CAS predicate (§4.4). `now()` is transaction time and can be older than the moment the lock was acquired; it is not used for authorisation.
- A pending operation on an expired case is never auto-confirmed. The case is expired; a later confirmation receives `case_expired`.
- Expiry does not scrub clinical content. The staged payload and confirmed messages persist until the purge, which is the retention policy, not an oversight. If the operator wants expiry to erase content, that is a separate decision with its own retention consequence.

### 10.3 Retention schedule

| Data | Retained until | Basis |
|---|---|---|
| `cases`, `case_messages`, `case_events` | 30 days after `expires_at` | enough to recover a receipt after the case is unusable |
| `case_audit` (case-related) | `expires_at + 30 days` | aligned with the case; matures exactly when the case becomes purgeable |
| `case_audit` (pre-case denial) | `now() + 31 days` | no case to anchor to |
| `case_audit` (purge record) | `now() + 1 year` | evidence of the purge must outlive the purge |
| `denial_counters` | 1 day | the window is 60 seconds; one day is ample |
| `retention_runs` | kept | one row per successful run; deleting purge evidence defeats the table |

The minimum lifetime is therefore 30 minutes plus 30 days. The maximum is the configured TTL plus 30 days.

### 10.4 Purge algorithm

One function, one transaction, owner-executed (§6.10). The function batches so that a large backlog cannot hold locks for an unbounded time:

```sql
for batch in 1..10 loop
  select array_agg(case_id) into victim_ids
    from (select case_id
            from case_store.cases
           where expires_at < p_cutoff
           order by expires_at
           limit 500
           for update skip locked) s;
  exit when victim_ids is null;

  delete from case_store.case_messages where case_id = any(victim_ids);
  get diagnostics n = row_count; deleted_messages := deleted_messages + n;
  delete from case_store.case_events   where case_id = any(victim_ids);
  get diagnostics n = row_count; deleted_events   := deleted_events + n;
  delete from case_store.cases         where case_id = any(victim_ids);
  get diagnostics n = row_count; deleted_cases    := deleted_cases + n;

  exit when cardinality(victim_ids) < 500;
end loop;
```

- The victim selection takes `FOR UPDATE SKIP LOCKED` on the case rows and holds those locks until COMMIT, so a runtime request racing the purge either finishes first or, after the purge commits, re-evaluates its locked select and finds no row. It never observes a half-deleted case. A case locked by a runtime request is skipped, not waited for.
- The child deletes are separate statements, so `ROW_COUNT` gives exact per-table counts. Deleting the case alone would cascade and the counts would be unavailable.
- The function loops until it deletes fewer than 500, or until a fixed maximum of ten batches (5 000 cases) per call. The operator repeats the call if the maximum is reached.
- After the batches: delete matured `case_audit` rows (`retain_until < now()`), delete `denial_counters` older than one day, insert one `retention_runs` row with the accumulated counts, and insert one `case_audit` row (`retention_purge`, `system:retention`, `retain_until = now() + interval '1 year'`).
- The cutoff guard is `p_cutoff <= now() - interval '30 days'`; a newer cutoff raises and deletes nothing.

### 10.5 A failed purge cannot record its own failure

`retention_runs.outcome` includes `failed`, but the Stage 2 function cannot write it: the run row is written in the same transaction as the deletions, so an exception rolls the row back with everything else. The `failed` value is therefore **reserved and never written**; it exists only for a future two-phase runner that records a run before deleting and completes it afterwards. No acceptance criterion may claim a failed run is recorded. Failure is detected by absence:

- the operator's external scheduler alerts if no successful run exists in the last 25 hours;
- the operator's external scheduler alerts if the oldest case with `expires_at < now() - interval '31 days'` still exists.

That is weaker than a failure row and it is stated as such.

### 10.6 Operator procedure

```sql
set role clinova_purge;
set statement_timeout = '10min';
select * from case_store.purge_expired(now() - interval '30 days');
reset role;
```

The operator session needs `SET` on `clinova_purge` and nothing else. The runtime never calls the function. `performed_by` records `session_user`, so the run identifies the operator login rather than the function owner. If `pg_cron` is adopted later, it must connect as a role that holds `clinova_purge`, not as the owner; that is a new credential decision, not part of Stage 2.

### 10.7 Transaction time is correct for retention

The purge uses `now()` for its guard, for audit maturity and for the counter age. That is deliberate and different from the runtime expiry decision: those are retention predicates over timestamps that were themselves written with `now()`, not authorisation to mutate a live case. Mixing the two would make the purge non-deterministic within a run.

---

## 11. Failure handling

### 11.1 The closed public vocabulary

The envelope stays closed. Internal failure detail never crosses the API boundary.

| Public status | HTTP | Meaning | Retryable with the same identity |
|---|---|---|---|
| `case_created`, `confirmation_required`, `change_confirmed`, `change_cancelled` | 200 | normal mutating outcome | n/a |
| `case_incomplete`, `clarification_required`, `reconciliation_required` | 200 | normal read outcome | n/a |
| `assessment_unavailable`, `renal_calculated`, `renal_incomplete` | 200 | normal read outcome | n/a |
| `case_expired` | 200 | the case exists, is owned, and is past `expires_at` | no |
| `invalid_input` | 400 | domain rejection or malformed command | no |
| `rate_limited` | 429 | denial threshold exceeded; `Retry-After` present | after the window |
| `service_unavailable` | 503 | infrastructure failure, timeout, uncertainty, invariant breach | yes |
| assertion failure | 401 | bad or stale signature | no |
| unknown path | 404 | — | no |

`rate_limited` requires three server changes, all in the same implementation gate: add the status to `validStatuses`, allow it without `case_id` in `validResult`, and map it to 429 with a `Retry-After` header. The remaining seconds must travel in a validated field (`retry_after`, integer 1–60) because the current validator admits no unknown keys; the header is set from that field, not guessed. Under the OD-3 decision, `validResult` must stop requiring `confirmation_token` for `confirmation_required`, and must reject a token if one is present.

`change_cancelled` is added to `validStatuses` at the same gate. It requires `case_id`, `revision` and one of the five kinds, and a token on it is refused.

The renderer's replies for the new shapes are fixed. `<kind>` in a sentence is the renderer's existing description, and the standing safety notice still follows every reply:

| Status | Reply |
|---|---|
| `confirmation_required` | `Confirm the staged <kind>. Case: <case-id>. Confirm with /case <case-id> confirm <revision> <kind-code>. Cancel with /case <case-id> cancel <revision>.` |
| `change_cancelled` | `Staged <kind> cancelled; it was not applied. Case: <case-id>. Revision: <revision>.` |
| `rate_limited` | `Too many requests. Wait <retry_after> seconds, then try again.` |

No reply shows a staged value (DEC-06), and the `rate_limited` reply says nothing about whether a case exists.

### 11.2 SQLSTATE and driver-failure mapping

| Condition | Internal code | Public status | Receipt | Alert |
|---|---|---|---|---|
| Duplicate message ownership | `duplicate_message` | `invalid_input` | completed | no |
| CAS zero rows | `revision_conflict`, `confirmation_stale`, `no_pending_operation` | `invalid_input` | completed | no |
| Live-case cap reached | `case_limit_reached` | `invalid_input` | none | no |
| Digest mismatch for an existing identity | `event_conflict` | `invalid_input` | existing receipt untouched | yes |
| Foreign-key, check or not-null violation | `db_conflict` | `service_unavailable` | none | yes |
| `42501` | `database_permission` | `service_unavailable` | none | yes |
| `55P03` lock timeout | `database_timeout` | `service_unavailable` | none | no |
| `57014` statement timeout/cancel | `database_timeout` | `service_unavailable` | none | no |
| `28xxx` | `database_authentication` | `service_unavailable` | none | yes |
| `08xxx`, `57P01`, `57P02`, `57P03`, `25P03`, local query timeout | `database_unavailable` | `service_unavailable` | none, unless COMMIT was sent | yes if repeated |
| `40001`, `40P01` | `database_unavailable` | `service_unavailable` | none | yes (defect) |
| Detached/pending query | `database_pending_query` | `service_unavailable` | none | yes |
| Actor GUC or nesting violation | `database_actor_invalid`, `database_nested_transaction` | `service_unavailable` | none | yes |
| Configuration/role invalid at startup | `database_config_invalid`, `database_role_invalid` | process exits | none | yes |

The mapping preserves the existing `classification()` and `uncertainQuery()` behaviour in `src/db/postgres.js`. A driver message is never echoed; the HTTP body is always `{version:1,status}`.

### 11.3 Provider failures

Extraction, RxNorm and label research run outside transactions (§4.7). A provider failure therefore cannot leave a half-written case:

- `check` fails with `service_unavailable`; no snapshot is written; the transaction boundary is untouched.
- `assess` fails with `service_unavailable`; no receipt exists, so a retry recomputes from the same persisted state.
- `renal` is local calculation; a failure there is a defect, not a provider failure.
- `resolve` and `reconcile` perform a provider read before T1. If that read fails, no receipt is claimed and no mutation occurs; the retry recomputes. If it succeeds and T1 then commits, the receipt covers the staged operation.

No clinical output, partial assessment or provider prose is ever returned on a failure path.

### 11.4 Uncertainty is reported, not resolved by guessing

The §4.5 table and the §4.8 commit boundary are the whole rule. A timeout before `COMMIT` is a clean failure. A timeout after `COMMIT` has been sent is `service_unavailable` with an unknown outcome. The handler never inspects the database to "decide" whether the commit landed inside the same request: that read would be a second, differently-timed observation and could turn an uncertain outcome into a confident wrong answer. The next same-identity request recovers through the receipt.

### 11.5 Retry policy for the caller

- Retry only `503`. Never retry `400`, `401` or `404`. Do not retry `429` immediately: wait for `Retry-After` and then reissue the same identity, or let the user resend.
- Reuse the exact signed body and the same `update_id`. Regenerating the identity creates a second logical event and defeats idempotency.
- At most three attempts for `503`: the first request and two identical resends (DEC-08). Wait 250 ms before attempt 2 and 1 000 ms before attempt 3. A `429` wait is outside that count.
- A transport timeout is not a rollback instruction. Treat it as `service_unavailable` and retry with the same identity.
- Do not retry a read command differently from a mutating command; both are safe to reissue, but only the mutating one consults a receipt.
- Automatic resending is allowed only from G5, once receipts exist. Before that there is no recorded outcome to recover, so it stays off.
- An unchanged request keeps its signed timestamp, so the whole sequence must fit inside the freshness window (`maxSkewSeconds`, default 60 s). A `401` ends it. The n8n request timeout must be chosen with this in mind.

### 11.6 Logging and alerting

Logs carry the event name, the internal code, `update_id`, duration and the outcome class. They never carry message text, patient values, renal output, the credential, SQL text or driver messages. `actor_key` is logged as a truncated hash, not as the raw identifier.

| Alert | Trigger | Severity |
|---|---|---|
| Permission or role drift | `database_permission`, `database_role_invalid`, readiness false | page |
| Invariant breach | `db_conflict`, `database_pending_query`, `completed_at is null` | page |
| Digest conflict | `event_conflict` | page |
| Repeated timeout | `database_timeout` above a small rate | ticket |
| Purge overdue | no successful run in 25 h, or a 31-day-old expired case | page |
| Provider outage | `assessment_unavailable` rate above a small threshold | ticket |
| Readiness failure at startup | process exit | page |

### 11.7 Startup and shutdown

- Startup runs the full readiness probe and exits non-zero on any deviation (§4.9). The process never listens with a partial privilege set.
- Shutdown stops accepting connections, cancels in-flight operations through the repository's existing `close()` cancellation, waits for completion, and ends the pool. A cancelled operation destroys its connection; an uncommitted transaction rolls back.
- There is no degraded mode, no memory fallback (§4.10) and no queue that acknowledges a write before it commits.

### 11.8 Requirement register for Sections 7–11

| ID | Requirement | Section |
|---|---|---|
| S2-TX-01 | Four transaction shapes; no transaction spans two cases | §7.1 |
| S2-TX-02 | Case row is locked before the receipt is claimed; missing/foreign cases never claim | §7.2 |
| S2-TX-03 | Mutation, audit and receipt completion are one transaction; no receipt survives without a decision | §7.2 |
| S2-TX-04 | CAS predicates include revision, the pending tuple and current database expiry | §7.2, §4.4 |
| S2-TX-05 | One savepoint, used only for the message-ownership unique violation; all other constraint failures abort | §7.7 |
| S2-TX-06 | `READ COMMITTED`; no internal retry; no serialization/deadlock retry loop | §7.6 |
| S2-TX-07 | `/case_new` claims on the receipt key before inserting the case, relying on the deferred composite FK | §7.3 |
| S2-TX-08 | Every statement family is executable with exactly the §6.2 grants, including `SELECT ... FOR UPDATE` via column-level `UPDATE` | §7.8 |
| S2-TX-09 | `/case_new` refuses an actor at 20 live cases, as `invalid_input` with audit reason `case_limit_reached` and no receipt; the bound is soft only under same-actor concurrency | §7.3 |
| S2-CF-01 | One pending operation per case, enforced by schema and CAS | §8.1 |
| S2-CF-02 | Confirmation binds actor, case, revision, kind and the server-stored payload | §8.2 |
| S2-CF-03 | OD-3 is decided as A on 2026-11-10; the credential is withheld and B1 is recorded as incompatible with durable staging recovery | §8.3 |
| S2-CF-04 | Under A no credential is generated, transmitted, stored or compared; the 128-bit, constant-time and no-plaintext rules are retained for a future B-form | §8.4 |
| S2-CF-05 | Single use is enforced by clearing pending in the same transaction as the mutation | §8.4 |
| S2-CF-06 | The replay matrix holds for every command and every durable state | §8.6 |
| S2-CF-07 | Staging recovery after an uncertain commit holds: a same-identity retry returns revision and kind and confirmation needs no secret | §8.7 |
| S2-CF-08 | `cancel <revision>` clears the pending operation, applies nothing and increments `revision` by one, so no earlier confirmation can apply to a later change | §7.2, §8.1, §8.5 |
| S2-CF-09 | HMAC-key rotation consequences are defined; no confirmation secret exists under A, so there is no credential expiry to manage | §8.4, §15.4 |
| S2-AU-01 | Audit is append-only for the runtime: insert only, no read policy | §9.6, §6.4 |
| S2-AU-02 | Audit is atomic with the decision it records; denials, snapshots and purges are atomic with their own writes | §9.2 |
| S2-AU-03 | Pre-database and database-unavailable events are explicitly outside the audit guarantee | §9.2 |
| S2-AU-04 | `change_kind`, `outcome` and `reason_code` are closed vocabularies | §9.3, §9.5 |
| S2-AU-05 | Audit never stores text, credentials, clinical values or arbitrary prose | §9.4 |
| S2-AU-06 | Audit retention is 30 days after expiry, 31 days for pre-case rows, 1 year for the purge record | §9.3, §10.3 |
| S2-AU-07 | There is no service read path to audit; tamper evidence is limited to the owner trust boundary | §9.6 |
| S2-RT-01 | TTL is fixed at creation, default 30 minutes, maximum 24 hours, never slid by confirmation | §10.1 |
| S2-RT-02 | Expiry uses `clock_timestamp()` and does not delete the row | §10.2 |
| S2-RT-03 | Case data is retained 30 days after expiry; audit matures on the same boundary | §10.3 |
| S2-RT-04 | Purge batches with `SKIP LOCKED`, deletes children explicitly for exact counts, and never exposes a half-deleted case | §10.4 |
| S2-RT-05 | Cutoff guard rejects a shorter retention; one run row per successful run; `failed` is reserved and never written | §10.4, §10.5 |
| S2-RT-06 | Purge overdue and backlog are detectable without a failure row | §10.5, §10.6 |
| S2-RT-07 | Denial counters live one day; retention runs are kept | §10.3 |
| S2-ER-01 | The public status set is closed and includes `rate_limited` with a validated `retry_after` | §11.1 |
| S2-ER-02 | SQLSTATE and driver failures map to internal codes and public statuses exactly as tabulated | §11.2 |
| S2-ER-03 | Recoverable domain rejections are receipted; invariant breaches abort without a receipt | §7.7, §11.2 |
| S2-ER-04 | Provider failures never leave a partial case and never return clinical output | §11.3 |
| S2-ER-05 | A post-COMMIT failure is uncertain and is never auto-retried | §11.4 |
| S2-ER-06 | Caller retry reuses the same identity and retries only `503`, at most three attempts in all and only from G5 (DEC-08) | §11.5 |
| S2-ER-07 | Logs and alerts exclude patient data, credentials, SQL and driver text | §11.6 |
| S2-ER-08 | Startup fails closed; shutdown cancels and rolls back | §11.7 |

---

## 12. Threat model

### 12.1 Method and limits

The model is asset-driven: for each asset, which adversary class can reach it, through which path, with which control, and what remains after the control. It covers the system this document specifies — ingress, service, PostgreSQL, the purge role — and stops at the boundaries the operator controls: Telegram, n8n, the platform, and anyone holding owner credentials.

It is not a penetration-test report and claims no empirical attack results. Every "control" below is a design property with an acceptance test (§13); every "residual" is a statement that the property does not hold against that adversary, not a mitigation.

### 12.2 Assets

| Asset | Why it matters | Where it lives |
|---|---|---|
| Case content (messages, resolutions, product) | Clinical-adjacent; identifies a patient's medication situation | `cases`, `case_messages` |
| Confirmation credential (under B1/B2) | Authorises applying a staged change | In flight only; hash or nothing at rest |
| Actor identity and allowlist membership | Decides whose case is whose | `actor_key`, ingress configuration |
| Receipt ledger | Idempotency and outcome recovery; reveals that an update was decided | `case_events` |
| Audit trail | Evidence of decisions and denials | `case_audit` |
| HMAC signing key | Mints any actor assertion | n8n and service configuration |
| Runtime database credential | Reads and writes case data under RLS | Service configuration |
| Purge credential | Deletes expired data | Operator session |
| Availability | A case in progress is unusable while the service is down | Whole path |

### 12.3 Adversary classes

| ID | Adversary | Capability assumed |
|---|---|---|
| A1 | Unauthenticated network caller | Can send arbitrary HTTP; no valid bearer token, no signing key |
| A2 | Another Telegram actor with a valid assertion | Valid HMAC for their own identity; can guess case IDs |
| A3 | The legitimate actor, maliciously or by accident | Valid assertion for their own identity; can replay, resend, or script requests |
| A4 | Holder of the runtime database credential | Direct SQL as `clinova_runtime`; can set the actor GUC |
| A5 | Holder of the HMAC signing key | Can mint assertions for any actor |
| A6 | Holder of the purge credential | Can execute `purge_expired` |
| A7 | Database owner or platform operator | Can disable RLS, read and rewrite everything |
| A8 | Network or log observer | Sees HTTP metadata, n8n execution data, logs |

### 12.4 Threats, controls, residuals

| ID | Threat | Path | Control | Residual |
|---|---|---|---|---|
| T-01 | Forged request without the key | A1 → API | Bearer gate, HMAC v2, freshness window, body/header equality | None material; unsigned traffic never reaches the database |
| T-02 | Replay of a captured valid request | A1/A8 → API | Freshness bounds it to `maxSkewSeconds`; a later replay of the same `update_id` returns the recorded outcome and applies nothing | Within the skew window a replay is indistinguishable from a duplicate delivery by design |
| T-03 | Same `update_id`, different content | A3 | Digest comparison → `event_conflict`, audited, no mutation | Requires the signing key, so this is an actor-side or key-compromise event |
| T-04 | Reading or mutating another actor's case by guessing its id | A2 → API | RLS on every case table, composite ownership FK, no receipt for foreign cases, uniform `invalid_input` | A valid actor learns nothing about existence, but can still burn their own denial budget |
| T-05 | Existence oracle through response differences | A2 → API | Missing, foreign and purged cases are identical; expired is distinguishable only for an owned case; denial counter and 429 | Timing differences between the RLS path and the expired path are not measured or equalised |
| T-06 | Credential theft from chat or n8n history (B1/B2) | A8 | Bound to case, revision and kind; single use by state; RLS; short TTL | Under B1/B2 the credential is visible to anyone who can read the chat or execution history; Option A removes it |
| T-07 | Confirmation replayed after it applied | A3 | CAS fails at the new revision; the receipt answers first | None |
| T-08 | Stale confirmation after a new staging | A3 | `revision` changes on apply and on cancel; `pending_revision = revision` fails | None |
| T-09 | Receipt ledger used as a clinical oracle | A4/A2 | Payload restricted to `status`, `case_id`, `revision`, `kind`; no clinical value by constraint | The ledger reveals that an update happened and its class |
| T-10 | **Runtime credential used to read every actor's cases** | A4 | RLS keys on a client-set GUC, so this credential can set it to any actor and read that actor's cases; mitigations are network isolation, rotation, no audit read, no purge, and detection by anomaly | **RLS protects against application bugs, not against a holder of the runtime credential.** Stated, not solved |
| T-11 | Actor GUC leaking between pooled requests | Bug | `set_config(..., true)` is transaction-local; readiness asserts an empty session actor; the pool is drained on shutdown | A statement run outside a transaction would see no actor and fail closed |
| T-12 | SQL injection | A1/A2 | Bind parameters only; command grammar allowlist; no interpolation of ids, text or tokens | None identified |
| T-13 | Unbounded case creation by one actor | A3 | 20 live cases per actor, enforced in T2 with a receipted rejection; TTL ≤ 24 h; purge after 30 days | Soft under same-actor concurrency (§7.3) |
| T-14 | Purge credential used to destroy data | A6 | Only `EXECUTE` on the function; no table grants; cutoff guard; one audit row per run; counts recorded | Destruction is possible and is detected by overdue-purge and disappearance alerts, not prevented |
| T-15 | Owner or platform operator reads or rewrites history | A7 | `FORCE RLS` and owner policies; audit has no runtime read path | **Not solvable inside the database.** Recorded as accepted platform trust |
| T-16 | Data exfiltration through logs or errors | A8 | No text, values, credentials, SQL or driver messages in logs or HTTP bodies; `actor_key` hashed; a closed status vocabulary | Log infrastructure access is out of scope |
| T-17 | HMAC key compromise | A5 | None inside the service; a compromised key can assert any actor | Detection by anomaly and rotation; this is the highest-impact non-owner compromise |
| T-18 | Telegram account takeover | A3 | Actor identity is Telegram identity; TTL bounds the window | Out of scope; the service cannot distinguish the real user from the account holder |
| T-19 | Restore resurrects purged data | Operator | Restore procedure requires an immediate purge to the current cutoff (§15.6) | Retention is violated until that purge runs |
| T-20 | Connection exhaustion or leak | A1/A3 | Pool bounds, statement and lock timeouts, `destroy = true` on uncertain connections, idle-in-transaction timeout | Sustained load can still saturate the pool; the health endpoint is unaffected |
| T-21 | Long-lived case through a forged TTL | A3 | TTL validated in code and bounded by a database check at insert | None |
| T-22 | Version downgrade of the assertion scheme | A1 | The verifier requires the v2 scheme and the eight-header set; v1 headers are rejected | None |

### 12.5 Closed surfaces

These are properties of the design, each with a negative test in §13:

- `case_store` is reachable only by its owner, `clinova_runtime` and `clinova_purge`. This is proved from grants, role membership and RLS on the live database (§5.1), not from any API configuration.
- The runtime holds no `SELECT` on `case_audit`, no `DELETE` or `TRUNCATE` anywhere, and no `EXECUTE` on the purge function or on any owner-owned function.
- `clinova_purge` holds `EXECUTE` on one function and no relation privilege.
- No service endpoint reads audit.
- No command mutates `case_messages`; the table has no runtime `UPDATE` or `DELETE` grant.
- No client-supplied value reaches a mutation payload on confirmation; the stored `pending_payload` does.

### 12.6 Residual risk register

| ID | Residual | Severity | Accepted because |
|---|---|---|---|
| RR-1 | Runtime credential holder can read any actor's case (T-10) | High | RLS cannot distinguish the service from the credential; isolation and rotation are the real controls |
| RR-2 | Owner can rewrite audit (T-15) | High | In-database tamper evidence cannot bind the owner; an external sink is out of scope (§16) |
| RR-3 | HMAC key compromise allows impersonation (T-17) | High | Instantaneous by construction; rotation and anomaly detection only |
| RR-4 | Purge credential can destroy data (T-14) | Medium | Necessary privilege; detection only |
| RR-5 | Credential exposure under B1/B2 (T-06) | Closed | Option A was selected on 2026-11-10; no credential exists to expose. A future A2 would reopen a narrower version of this risk |
| RR-6 | Timing oracle not equalised (T-05) | Low | Differences are sub-millisecond and the response is identical |
| RR-7 | Restore resurrects purged data (T-19) | Medium | Operational procedure, verified by the post-restore purge |
| RR-8 | Telegram account takeover (T-18) | Medium | Identity is delegated; out of scope |

RR-1 and RR-2 are the two that a reader is most likely to assume away. They are the reason §4.11 is worded as a trust boundary rather than a security claim.

### 12.7 Threat-model requirement register

| ID | Requirement | Section |
|---|---|---|
| S2-TM-01 | Signature, freshness, header/body equality and scheme version are checked before any database call | §12.4 T-01, T-22 |
| S2-TM-02 | A foreign, missing or purged case is indistinguishable in status, body and audit class from a case that never existed | §12.4 T-04, T-05 |
| S2-TM-03 | The runtime credential's ability to impersonate any actor through the GUC is recorded as a residual risk, not claimed as prevented | §12.4 T-10, §12.6 RR-1 |
| S2-TM-04 | Owner rewrite of audit is recorded as a platform trust boundary, not a prevented threat | §12.4 T-15, §12.6 RR-2 |
| S2-TM-05 | A per-actor live-case cap prevents unbounded row growth from one authenticated actor | §12.4 T-13, §7.3 |
| S2-TM-06 | No log, error body or receipt carries text, clinical values, credentials, SQL or driver messages | §12.4 T-16 |
| S2-TM-07 | The closed-surface list is asserted by negative tests, not by inspection | §12.5, §13.5 |

## 13. Testing strategy

### 13.1 Principles

1. **The real database decides.** Role, RLS, transaction, constraint, lock, pool and failure behaviour are tested against a real local PostgreSQL, because that is where those behaviours are defined. PGlite, `pg-mem` and a mocked `pg` client cannot show that a grant is missing, that a policy hides a row, that a unique key blocks a second writer, or that a cancelled statement rolls back. Where the design says "PostgreSQL does X", a test must observe X.
2. **Synthetic data only.** No real patient data, no production dump, no linked cloud project. Fixtures are generated with a fixed seed and are obviously synthetic.
3. **Every negative is a test.** Missing privileges, hidden rows, refused transitions and closed vocabularies are asserted, not inspected. A matrix that only proves what is allowed cannot detect privilege drift.
4. **Evidence is an artifact.** A requirement is accepted only with a named test and a stored result; the acceptance matrix maps each requirement to one.

### 13.2 Environments

| Env | Contains | Used for |
|---|---|---|
| E1 | Node test runner, no database | Parsing, grammar, envelope validation, canonical payload, digest determinism |
| E2 | Plain local PostgreSQL 18 (DEC-03), on a separate throwaway server (DEC-04), in a database named `clinova_g2_*`, migrated from empty after the bootstrap below | Schema, RLS, grants, statement families, single-connection behaviour |
| E3 | E2 plus two or more independent connections | Concurrency, blocking, CAS, purge overlap |
| E4 | E2 plus deliberate faults: `pg_terminate_backend`, revoked grant, tight timeouts, killed provider | Failure mapping, rollback, uncertainty, alerting |
| E5 | E2 with a mutated privilege set | Readiness matrix in both directions |
| E6 | Source tree only | Secret scanning, log-scrub assertions, forbidden-pattern checks |

**Version.** Every run records `version()` and `server_version_num` in its artifact and stops unless `server_version_num >= 170000`. The floor is 17 because the `MAINTAIN` privilege (§6.2) does not exist before it; `date_bin` needs only 14. Acceptance evidence comes from major version 18.

**Database guard.** Before any change, the G2 apply step and every harness run check the connection that will do the work. They abort unless `current_database()` starts with `clinova_g2_`, and also if the server holds a database named `clinova_dev`, because that means it is the operator's own server. The guard is in the apply step and harness, not in the migration, which must remain applicable to the real database later.

**Bootstrap.** The two existing migrations expect the `auth` schema and the `anon`, `authenticated` and `service_role` roles that Supabase supplied. The disposable database gets them from its own bootstrap, and the one pgvector line is left out as in `db/local/build.mjs`. `db/local/bootstrap.sql` cannot be reused unchanged, because it accepts only `clinova_dev`. The migration files themselves are not edited.

### 13.3 Unit tests (E1)

| ID | Proves | Method |
|---|---|---|
| S2-T-U01 | Command grammar accepts exactly the specified forms and rejects everything else | Table of accepted and refused strings, including the per-form `confirm` grammar and `cancel <revision>` (§8.5) |
| S2-T-U02 | Canonical payload reconstruction is deterministic and order-stable | Property test over field permutations; byte-identical output |
| S2-T-U03 | Every header-carried field must equal its body counterpart | One-field-at-a-time mismatch yields a verification failure before any database call |
| S2-T-U04 | The digest covers `actor_key`, `update_id`, `update_kind`, `message_id`, `callback_data` and `text` | Change each field, assert the digest changes |
| S2-T-U05 | The envelope validator accepts only the closed status set and the defined key sets | Includes `rate_limited` with `retry_after`, `change_cancelled` with `case_id`, `revision` and `kind`, and `confirmation_required`: accepted without a token, refused with one |
| S2-T-U06 | TTL validation rejects 0, negative, non-integer and greater than 24 hours | Boundary values |

### 13.4 Real-database integration (E2)

| ID | Proves | Method |
|---|---|---|
| S2-T-I01 | The migration applies from empty and is forward-only | Apply in order on a fresh database; existing migrations unmodified |
| S2-T-I02 | Applying the grant/policy migration twice is idempotent and leaves the same ACL | Apply twice, compare `relacl`/`attacl`/`proacl` |
| S2-T-I03 | Every §7.8 statement family executes as `clinova_runtime` | Execute each literal statement with realistic binds; assert success, not inferred permission |
| S2-T-I04 | A foreign case returns zero rows under RLS | Two actors, one case; `select ... where case_id = $1` as the other actor returns zero |
| S2-T-I05 | `SELECT ... FOR UPDATE` succeeds with column-level `UPDATE` only | Lock the row as runtime; assert no `42501` |
| S2-T-I06 | The full T1 happy path commits once and leaves receipt, revision, message and audit consistent | Assert all four rows and the single revision increment |
| S2-T-I07 | The expired path claims a receipt and writes audit but mutates nothing | Backdate `expires_at`; assert revision and content unchanged |
| S2-T-I08 | `/case_new` with a deferred FK commits only when the case row exists | Force the insert to fail; assert no receipt row survives |
| S2-T-I09 | The live-case cap refuses the 21st case with `invalid_input`, one audit row, no case and no receipt | Seed 19 live cases and create the 20th; repeat the 20th's event and get the same case, both afterwards and while the first is still open; issue a 21st twice and assert the status, both audit rows and the absence of a case or receipt; expire one case and assert the refused event can then create one |
| S2-T-I10 | A receipt payload can never contain a forbidden key | Attempt an insert with `confirmation_token` or a clinical key; expect a constraint violation |
| S2-T-I11 | `case_audit` accepts only the closed `change_kind` and `outcome` values | Insert each legal value; assert an illegal value fails |
| S2-T-I12 | `expires_at` beyond 24 hours is refused by the database | Insert directly with a 25-hour expiry; expect a check violation |

### 13.5 Privilege and RLS negatives (E2/E5)

Each of these is an assertion that an operation fails, with the exact SQLSTATE where the design names one.

| ID | Proves |
|---|---|
| S2-T-P01 | `clinova_runtime` cannot `SELECT` from `case_audit` (`42501`) |
| S2-T-P02 | `clinova_runtime` cannot `UPDATE` or `DELETE` `case_messages` (`42501`) |
| S2-T-P03 | `clinova_runtime` cannot `DELETE` or `TRUNCATE` `cases` (`42501`) |
| S2-T-P04 | `clinova_runtime` cannot `UPDATE` a `cases` column outside the granted list, including `expires_at` (`42501`) |
| S2-T-P05 | `clinova_runtime` cannot `EXECUTE` `purge_expired` (`42501`); `PUBLIC` holds no `EXECUTE` |
| S2-T-P06 | `clinova_purge` holds no relation privilege on `cases`, `case_messages`, `case_events`, `case_audit`, `denial_counters`, `retention_runs` |
| S2-T-P07 | Sequence privileges are exactly the two named identity sequences; `retention_runs_run_id_seq` is unusable by the runtime |
| S2-T-P08 | Readiness fails when an expected grant is missing (`revoke`, probe false) |
| S2-T-P09 | **Readiness fails when an unexpected grant is added** (`grant` one extra column or table, probe false) |
| S2-T-P10 | Readiness fails when an explicit negative is violated: a grant on `auth`, `storage`, `vault`, `extensions`, `graphql`, `graphql_public`, `realtime`, `_realtime`, `supabase_functions` or `pgbouncer` |
| S2-T-P11 | Readiness fails on role drift: superuser, `BYPASSRLS`, membership, ownership of any object, `CREATE` on a schema, or a non-empty session actor |
| S2-T-P12 | The purge function's `ACL` names `clinova_purge` as the only non-owner grantee, and an absent owner entry does not fail the probe |
| S2-T-P13 | `FORCE RLS` applies to the owner: an owner-session query without the owner policy returns no rows |
| S2-T-P14 | Readiness fails when `MAINTAIN` is granted to `clinova_runtime` or to `clinova_purge`, on a case table, a `public` table or `auth.users`. Each grant is tried alone, and readiness returns once it is revoked |
| S2-T-P15 | Readiness fails when an unexpected role holds anything in `case_store`. A temporary role with no other rights is given, one at a time: `USAGE` on the schema, `SELECT` and `TRUNCATE` on a table, `UPDATE` on one column, `USAGE` on a sequence, `EXECUTE` on the purge function. A grant option added to an expected grant also fails; an owner entry does not. The role is dropped afterwards |

### 13.6 Concurrency (E3)

These tests need two real connections and a deterministic ordering point. Each asserts both the final state and the observed mechanism.

| ID | Proves | Method |
|---|---|---|
| S2-T-C01 | A duplicate delivery waits on the receipt key, then returns the recorded outcome and applies nothing | Connection A claims and holds; B sends the same `update_id`; assert B blocks (no result within 200 ms), A commits, B returns the same payload, revision unchanged, one message row |
| S2-T-C02 | A loser whose winner rolled back claims and creates its own case | A claims, then rolls back; B proceeds and returns a different `case_id` |
| S2-T-C03 | Expiry is decided at lock acquisition, not transaction start | A locks the case and sleeps past `expires_at`; B starts before expiry, blocks, then sees `case_expired`; assert no mutation |
| S2-T-C04 | Two confirms at the same revision produce exactly one apply | Both connections confirm; one `change_confirmed`, one `invalid_input`/`confirmation_stale`; `revision` incremented once |
| S2-T-C05 | Two stagings at the same revision produce exactly one pending operation | Second returns `pending_operation_exists` |
| S2-T-C06 | The same Telegram message confirmed into two cases trips the unique index exactly once | Both confirm concurrently; one succeeds, the other is receipted `duplicate_message` via the savepoint |
| S2-T-C07 | The denial counter is exact under concurrency | 11 parallel denials by one actor: final `denials = 11`, exactly one boundary audit row, at least one 429 |
| S2-T-C08 | The purge skips a locked case and never exposes a half-deleted case | Purge selects while A holds the case lock; assert skip, then A commits or rolls back and the next purge pass takes it |
| S2-T-C09 | A request waiting behind the purge re-evaluates and takes the denial path | Assert `invalid_input`, no receipt, counter incremented |
| S2-T-C10 | Two `/case_new` calls by one actor near the cap do not exceed 21 | Assert the soft bound and record the observed overshoot |
| S2-T-C11 | A cancel racing a confirm produces exactly one winner | Two connections, both orders: one `change_cancelled` or `change_confirmed`, one `invalid_input`; revision moves once; for a staged message, its row exists only if the confirm won. Repeat with two cancels: one `change_cancelled` |
| S2-T-C12 | A repeated cancel returns its recorded outcome and moves nothing | Send the same `update_id` during and after the first: same payload, revision moved once, one audit row. Repeat after a new change is staged: that change is untouched, and the confirmation for the cancelled one is refused |

### 13.7 Failure injection (E4)

| ID | Proves |
|---|---|
| S2-T-F01 | `pg_terminate_backend` mid-transaction rolls back every write: no receipt, no revision change, no audit row |
| S2-T-F02 | Termination after `COMMIT` is sent returns `service_unavailable` and the next same-identity request recovers the committed outcome from the receipt |
| S2-T-F03 | `statement_timeout` and `lock_timeout` map to `service_unavailable` and destroy the connection (`destroy = true`) |
| S2-T-F04 | A revoked grant mid-flight (`42501`) raises the permission alert and never returns success |
| S2-T-F05 | A provider timeout during `check`/`assess` leaves no snapshot and no receipt, and the retry recomputes |
| S2-T-F06 | A constraint violation other than the message-ownership unique aborts the whole transaction and writes no receipt |
| S2-T-F07 | Readiness failure at startup exits non-zero and never listens |
| S2-T-F08 | Shutdown cancels an in-flight handler and rolls back its transaction |

### 13.8 Retention and purge (E2/E3)

| ID | Proves |
|---|---|
| S2-T-R01 | The cutoff guard rejects `now() - 29 days` and deletes nothing |
| S2-T-R02 | Purge deletes only cases with `expires_at < cutoff`, and counts per table are exact |
| S2-T-R03 | Batching stops at 500 per pass and at ten passes, leaving the remainder for the next call |
| S2-T-R04 | A run row and one `retention_purge` audit row are written on commit; neither exists on rollback |
| S2-T-R05 | `retention_runs.outcome = 'failed'` is never written by the function |
| S2-T-R06 | Audit rows mature on `retain_until`; pre-case rows at 31 days; the purge record at 1 year |
| S2-T-R07 | Denial counters older than one day are deleted; newer ones are kept |
| S2-T-R08 | After a purge, a replay of the purged case's event takes the denial path and never reveals prior existence |
| S2-T-R09 | Overdue detection fires: no successful run in 25 hours, and a 31-day-old expired case |

### 13.9 Deadline and cancellation (E4)

| ID | Proves |
|---|---|
| S2-T-D01 | One 9 000 ms handler deadline bounds the whole request; an 11 000 ms provider yields `service_unavailable` before the 10 000 ms socket timeout |
| S2-T-D02 | Cancellation propagates to the repository and the provider; the connection is destroyed and the transaction rolls back |
| S2-T-D03 | No statement runs after `COMMIT` is attempted, including on the abort path |
| S2-T-D04 | The timeout budget is decreasing: service 8 000, database 7 000, connection and statement 5 000, lock 2 000 |

### 13.10 Ingress and canonical payload (E1/E6)

| ID | Proves |
|---|---|
| S2-T-N01 | The ingress signs exactly the eight-header v2 set and the body `text`, and the service reconstructs a byte-identical string |
| S2-T-N02 | A v1 assertion is rejected rather than downgraded |
| S2-T-N03 | A body field that disagrees with its signed header is rejected before the database |
| S2-T-N04 | `update_kind` is covered by the digest: the same `update_id` with a different kind is `event_conflict` |
| S2-T-N05 | Under the selected Option A the ingress requires no credential in the confirmation command, and rejects one if supplied |

### 13.11 API envelope (E1)

| ID | Proves |
|---|---|
| S2-T-A01 | Only the closed status set is emittable; an unknown status fails the validator |
| S2-T-A02 | `rate_limited` is 429, carries `retry_after` in 1–60, sets `Retry-After`, and carries no `case_id` |
| S2-T-A03 | `service_unavailable` bodies are exactly `{version:1,status}` with no internal detail |
| S2-T-A04 | A `confirmation_required` envelope without `confirmation_token` passes the validator; the same envelope with a token is rejected |
| S2-T-A05 | A `change_cancelled` envelope has exactly `version`, `status`, `case_id`, `revision` and `kind`; a token, a staged value or any other key is rejected |

### 13.12 Data hygiene and static checks (E6)

| ID | Proves |
|---|---|
| S2-T-H01 | No source file contains a real credential, token or actor id; the scanner runs on every change |
| S2-T-H02 | Captured logs and envelopes contain no message text, `field_name` value, renal output, credential or `actor_key` in clear |
| S2-T-H03 | The receipt and audit column sets match the closed lists; no free-text column exists |
| S2-T-H04 | The migration contains no `GRANT` to `PUBLIC` and no `SECURITY INVOKER` purge function |

### 13.13 Property-based and invariant tests (E1/E2)

| ID | Proves |
|---|---|
| S2-T-V01 | `revision` is monotonically non-decreasing per case under any command order |
| S2-T-V02 | `log_revision` never exceeds `revision`, and `message_seq` is gap-free and unique per case |
| S2-T-V03 | A pending tuple is either fully present or fully absent at every commit point |
| S2-T-V04 | No committed receipt exists with `completed_at is null` |
| S2-T-V05 | Every committed mutation has exactly one audit row of the matching kind |
| S2-T-V06 | The digest function is deterministic across runs and field orderings |

### 13.14 What Stage 2 cannot test, and does not claim

- A live Telegram round trip, a live n8n workflow edit, and a linked Supabase cloud project are outside this design's authority. They are exercised only after the operator authorises a deployment gate.
- Real clinical review of extraction or renal output is not a persistence property and is not covered.
- Owner-level tamper resistance and runtime-credential isolation (RR-1, RR-2) cannot be proven by any test in this suite; they are residual risks.
- Retention over real 30-day wall-clock time is not run in CI. Tests backdate rows and assert the predicates; the schedule itself is an operational check (§15).

### 13.15 Evidence and acceptance mapping

Each `S2-*` requirement in §§1–16 maps to at least one test ID in the acceptance matrix. A requirement with no executable test is marked `design-only` and must be accepted explicitly by the operator, not silently carried. The matrix never marks a requirement "passed"; it records the test that must pass and the environment that must run it.

### 13.16 Testing requirement register

| ID | Requirement | Section |
|---|---|---|
| S2-TS-01 | All role, RLS, transaction, concurrency, pool and failure behaviour is tested against real PostgreSQL | §13.1 |
| S2-TS-02 | No mocked database may satisfy a database-behaviour requirement | §13.1 |
| S2-TS-03 | Every expected grant and every unexpected grant is asserted in both directions | §13.5 |
| S2-TS-04 | Every statement family is executed as the runtime role, not inferred from the ACL | §13.4 |
| S2-TS-05 | Duplicate delivery, expiry-during-wait, CAS races, message-ownership races, denial threshold and purge overlap each have a two-connection test | §13.6 |
| S2-TS-06 | Failure injection covers pre-COMMIT rollback, post-COMMIT uncertainty, timeout, permission denial and provider failure | §13.7 |
| S2-TS-07 | Retention tests backdate rows and assert exact counts, the cutoff guard, batch limits and the absence of a failure row | §13.8 |
| S2-TS-08 | The deadline and cancellation path is tested end to end, including no work after `COMMIT` | §13.9 |
| S2-TS-09 | Canonical payload and digest coverage are tested field by field | §13.10 |
| S2-TS-10 | Log, envelope and receipt hygiene is asserted by scanning captured output | §13.12 |
| S2-TS-11 | Every requirement is mapped to a test or explicitly marked design-only | §13.15 |

## 14. Implementation gates

### 14.1 Gate model

Stage 2 is delivered as eight sequential gates. A gate is a stop point, not a sprint boundary: it may not start until the previous gate's exit evidence is recorded and the named approver has signed it, and no gate may be merged with another to save time. **This document authorizes none of them.** It specifies what each must contain so that the operator can authorize them one at a time, and so that a failure at gate *n* does not require unwinding gate *n+1*.

Every gate has the same shape: entry criteria (what must be true before work starts), deliverables (what exists afterwards), exit evidence (what a reviewer can inspect), and rollback (what is undone if the gate fails). Rollback never means editing a migration that has run; migrations are forward-only and a failed gate is corrected by a new forward migration (except G2, which may be rolled back because it runs only against a disposable database).

### 14.2 The eight gates

| Gate | Name | Purpose | Blocking decision |
|---|---|---|---|
| G1 | Design freeze | Record operator approval of this document, resolve OD-3 and the provisional values, freeze requirement IDs | none (every decision made; G1 reopened by revision 9, see the freeze record) |
| G2 | Schema, roles and policies | Forward-only migration for `case_store`, roles, grants, RLS, purge function | none |
| G3 | Verification harness | Disposable real-PostgreSQL environment that can run §13 | none |
| G4 | Ingress v2 | Canonical payload v2, HMAC v2, eight headers, body/header equality; Stage 2 replies and resend built, not published | none (OD-3 grammar decided: `confirm <revision> <kind>`) |
| G5 | Repository | T1–T4, CAS, receipts, savepoint, deadlines, typed failures | none (OD-4 decided: 20, enforced here) |
| G6 | Readiness replacement | Exact matrix, both-direction checks, statement-family execution | none |
| G7 | HTTP envelope | Closed status set with `rate_limited`, `retry_after`, tokenless Option-A confirmation, `change_cancelled`; end-to-end release | none (OD-3 decided) |
| G8 | Operational activation | Purge schedule, alerts, runbook, acceptance run | OD-6 |

### 14.3 Gate detail

**G1 — Design freeze.**
- Entry: operator approval of §§1–16. Freeze the revision; no wording change after this point without a new revision and a delta review.
- Work: record OD-3 and the provisional choices in §16 as decisions with dates (OD-3 is recorded: Option A, A-plain, 2026-11-10, in `phase-1.5-stage2-od3-decision.md`); confirm the requirement-ID set is final; confirm the acceptance matrix rows match (matrix revision 3).
- Exit evidence: the signed OD-3 decision record; a signed list of every OD with its resolution; the frozen document hash; the matrix hash.
- Rollback: none needed; a later change reopens G1 rather than editing silently.
- Approver: the operator.

**G2 — Schema, roles and policies.**
- Entry: G1 closed; a separate throwaway PostgreSQL 18 server available, not the one holding `clinova_dev` (DEC-04), and the §13.2 guard shown to refuse both a wrong name and a server that holds `clinova_dev`; no production credentials in the environment.
- Work: one forward migration creating the schema, six tables, indexes, constraints, the deferred composite FK, the purge function, both roles' grants, the owner and runtime policies, and the explicit `REVOKE ... FROM PUBLIC`. Roles themselves are created by the operator procedure, not by the migration, so the migration cannot silently create a login.
- Exit evidence: the captured server version; migration applies from empty; the §5.1 isolation proof; the §6.6 item 4 listing of every grantee; `\dp`/`\df+` output for every object; the role property query; a diff showing the two existing migrations untouched.
- Rollback: delete the throwaway server, which removes its databases, roles and credentials. The operator's own server and `clinova_dev` are never touched.
- Approver: operator, with the readiness owner reviewing the ACL.

**G3 — Verification harness.**
- Entry: G2 green.
- Work: the E2–E5 environments with the §13.2 version check and database guard, fixtures with a fixed seed, the two-connection harness, the fault injection helpers, and the report format the matrix consumes.
- Exit evidence: the harness runs §13.4–13.9 suites and produces per-test artifacts; a deliberately broken build fails at least one test in each family (a harness that cannot fail is not evidence).
- Rollback: delete the worktree; no shared state.
- Approver: operator.

**G4 — Ingress v2.**
- Entry: G1 closed; the n8n workflow source is available for review but not modified without authorization.
- Work: `clinova-actor-v2` canonical string with the eight-header set and body `text`; the decoder emits `update.update_id` for messages and rejects callbacks; the signing change is applied to the workflow source in a separate, reviewable change.
- Replies and resend: this gate also builds, in the workflow source, the fixed replies of §11.1 for the tokenless `confirmation_required`, `change_cancelled` and `rate_limited`, and the resend of §11.5. The renderer refuses a token, an unknown kind and a `retry_after` outside 1–60.
- Not published here: the live workflow and the deployed verifier both stay at v1 until G7 releases them together. The resend therefore cannot run before G5's receipts exist.
- Exit evidence: byte-identical reconstruction test; v1 rejected; header/body mismatch rejected; digest covers `update_kind`; a captured v2 request and its verification result; the n8n harness showing the exact reply for each new status and the "Service unavailable" reply for each refused shape.
- Rollback: revert the workflow change and the verifier together; a mixed fleet is not permitted, because the verifier rejects v1.
- Approver: operator, with a note that this gate touches `n8n`, which this design otherwise does not authorize.

**G5 — Repository.**
- Entry: G2 and G3 green; G4 merged.
- Work: the four transaction shapes, actor-scoped transaction helper, CAS statements, receipt claim/complete, the single savepoint, the denial counter, the snapshot write, the deadline budget, typed failures and the audit projection; the `confirm <revision> <kind>` and `cancel <revision>` command parsing; the cancel operation (§7.2).
- Exit evidence: §13.4, §13.6, §13.7 and §13.13 pass; the post-COMMIT uncertainty test is demonstrated; no statement family runs with an inferred privilege.
- Rollback: revert the application change; the schema remains (it is additive and unused).
- Approver: operator.

**G6 — Readiness replacement.**
- Entry: G2 and G5 green.
- Work: replace the current `no_relation_privileges`/`no_sequence_privileges` policy with the §6.6 matrix; add both-direction assertions, the internal-schema negatives, the every-grantee listing, the `MAINTAIN` denial, the full `auth` check, the sequence resolution via `pg_get_serial_sequence`, and the purge `ACL` check that tolerates an absent owner entry.
- Exit evidence: S2-T-P08 through S2-T-P15 pass; readiness is false with the Stage 1 policy in place, proving the replacement is real; startup exits non-zero on each deviation.
- Rollback: revert to the previous probe; the database is unchanged.
- Approver: operator.

**G7 — HTTP envelope.**
- Entry: G4, G5 and G6 green; OD-3 decided.
- Work: add `rate_limited` to the status set and the map, allow it without `case_id`, carry `retry_after` 1–60 and set `Retry-After`; under the OD-3 decision, remove the `confirmation_token` requirement for `confirmation_required` and reject the key if it is present.
- Also add `change_cancelled` to the status set, requiring `case_id`, `revision` and `kind` and refusing a token.
- Release: the server change, the v2 verifier and the workflow built at G4 go live together, unchanged since their gates, after a separate operator approval to publish.
- Exit evidence: S2-T-A01 through S2-T-A05 and S2-T-U05 pass; one synthetic case staged, confirmed and cancelled end to end; an unknown status and an unknown key are still refused.
- Rollback: revert the server, the verifier and the workflow together; no schema impact.
- Approver: operator.

**G8 — Operational activation.**
- Entry: G1–G7 green; synthetic-only data confirmed; purge credential provisioned; scheduler decision (OD-6) made.
- Work: the purge schedule, the four alerts, the runbook, the credential inventory, and one supervised acceptance run executing every matrix row that requires a live environment.
- Exit evidence: a completed acceptance run with artifacts for every row; a purge run with exact counts and its audit row; an induced overdue condition that fires the alert; a restore-then-purge rehearsal.
- Rollback: disable the schedule and the new deployment; the schema and data remain, and retention is the operator's decision.
- Approver: operator.

### 14.4 What no gate may do

- Modify or drop an existing migration, or edit one that has run.
- Grant a privilege by hand outside the migration, or "temporarily" disable RLS.
- Run the service with the owner role, or the purge with the runtime role.
- Enable a clinical recommendation path, or point at a real patient dataset.
- Deploy to a linked cloud project or a shared environment without a separate, explicit authorization.

### 14.5 Gate requirement register

| ID | Requirement | Section |
|---|---|---|
| S2-GT-01 | Eight sequential gates, each with entry, deliverables, exit evidence, rollback and approver; none may be merged | §14.1, §14.3 |
| S2-GT-02 | G1 freezes the design and resolves every open decision before implementation | §14.3 |
| S2-GT-03 | G2 is the only schema change; it is forward-only and leaves the two existing migrations untouched | §14.3 |
| S2-GT-04 | G3 must demonstrate that each test family can fail, not only pass | §14.3 |
| S2-GT-05 | G4 is the only gate that touches n8n, and it requires separate authorization | §14.3 |
| S2-GT-06 | G6 must show readiness false under the previous policy, proving the replacement is real | §14.3 |
| S2-GT-07 | G8 is not complete until a live acceptance run and an induced alert exist as artifacts | §14.3 |
| S2-GT-08 | No gate may perform a manual grant, disable RLS, or run a role outside its purpose | §14.4 |

## 15. Operations

### 15.1 Ownership

| Function | Owner | Notes |
|---|---|---|
| Service runtime | Application operator | Deploys, restarts, watches health and readiness |
| Database schema and roles | Platform database operator | Applies migrations as owner; never the runtime role |
| Retention purge | Operator on duty, named in the run log | Uses `clinova_purge`; `performed_by` records the login |
| Alert response | On-call | Follows §15.5 |

The runtime role is never used interactively, and the owner role is never used by the service. A person who needs both is two people or two sessions with different credentials.

### 15.2 Routine checks

| Cadence | Check | Expected |
|---|---|---|
| Continuous | `GET /health` | 200 |
| Continuous | `GET /ready` | 200; any 503 is a paging event |
| Daily | Purge ran and wrote a `retention_runs` row | One row per day, counts non-negative |
| Daily | Oldest expired, unpurged case | Younger than 31 days |
| Daily | Denial counters per actor in the last hour | Below the threshold; a sustained spike is investigated, not muted |
| Weekly | `event_conflict` count | Zero or explained |
| Weekly | Any receipt with `completed_at is null` | Zero |
| Weekly | Grant diff against the frozen matrix | Empty |
| Monthly | Restore rehearsal on a disposable instance, including the post-restore purge | Completes within the retention rule |

### 15.3 Purge operation

```sql
set role clinova_purge;
set statement_timeout = '10min';
select * from case_store.purge_expired(now() - interval '30 days');
reset role;
```

The call returns the counts it recorded. Verification, as owner:

```sql
select run_id, cutoff, started_at, completed_at,
       deleted_cases, deleted_messages, deleted_events,
       deleted_audit_rows, deleted_denial_counters, outcome, performed_by
  from case_store.retention_runs
 order by run_id desc limit 1;

select count(*) from case_store.cases
 where expires_at < now() - interval '31 days';
```

The second query must be zero. If it is not, the run either hit the ten-batch ceiling or failed; repeat the call and, if it still does not converge, stop and escalate rather than lowering the cutoff.

### 15.4 Credentials and rotation

| Credential | Holder | Blast radius if leaked | Rotation |
|---|---|---|---|
| HMAC signing key | n8n and service | Mint any actor assertion (RR-3) | Maintenance window; in-flight assertions fail 401 and are retried by the actor; a dual-key acceptance window is an open decision (OD-13) |
| Runtime DB password | Service | Read any actor's case through the GUC; write as runtime (RR-1) | `ALTER ROLE`, rolling restart; rotate on any suspicion, not on a calendar |
| Purge credential | Operator | Destroy data within the cutoff; write purge audit (RR-4) | Per-operator, short-lived; revoke on rotation of duty |
| `confirmation_secret` (B2 only — **not provisioned under Option A**) | Service | Forge a confirmation for a known pending operation | Invalidates every outstanding credential; outstanding operations must be restaged; rotate outside active hours |
| Bearer API token | n8n | Submit events as the workflow | Rotate with the HMAC key |

A leaked runtime credential is the highest-impact non-owner event: it grants case read for every actor (RR-1). The response is rotation plus an audit of access, not a database change, because no grant can distinguish the service from the credential.

### 15.5 Incident playbooks

| Symptom | First check | Action |
|---|---|---|
| Readiness false | Probe output naming the failing assertion | Do not restart in a loop. Fix the grant or role through a migration, then restart. A restart cannot fix a permission |
| Permission drift alert | `relacl` diff against the frozen matrix | Identify the hand grant, revoke it, and find who granted it |
| `event_conflict` spike | Digest conflicts by actor | Suspect a replay with altered content or a client bug; a key-compromise suspicion rotates the HMAC key |
| `db_conflict` / FK / check violation | Internal code and event id | Treat as an invariant breach: freeze the gate, capture the row, do not "fix" data by hand |
| Receipt with `completed_at is null` | Oldest such row | Invariant breach; the transaction did not complete atomically. Stop writes, investigate before resuming |
| Timeout storm | Pool saturation, lock waits | Confirm a single slow query; never raise `statement_timeout` above the 5 000 ms budget without revisiting the 9 000 ms deadline |
| Provider outage | `assessment_unavailable` rate | Reads degrade; writes are unaffected. No retry amplification inside the service |
| Purge overdue | No run in 25 h | Run the purge manually; if it fails, escalate. Do not shorten retention to make it "fit" |
| Suspected actor impersonation | Audit rows for that actor across cases | Rotate the HMAC key and the runtime credential; preserve audit before any restore |
| Suspected purge misuse | `retention_runs` history and cutoff values | The cutoff guard limits damage to data older than 30 days; preserve the run rows |

### 15.6 Backup, restore and retention

A point-in-time restore resurrects rows the purge deleted, so it silently violates retention. The procedure is therefore: restore to an isolated instance, verify the restore, then immediately run `purge_expired` with the *current* cutoff before the instance serves traffic, and record the run. A restore that is reattached without that purge is a retention incident and is reported as one.

A forensic copy must stay isolated, must not be reattached, and must be destroyed on a stated date; it is the only sanctioned copy of purged data.

### 15.7 Monitoring

| Metric | Why | Threshold |
|---|---|---|
| Readiness state | Privilege or role drift | Any false → page |
| Status counts by public status | Detects a new failure mode | `service_unavailable` above a small rate → ticket |
| 429 rate per actor | Denial abuse or a broken client | Sustained > 0 for one actor → investigate |
| `event_conflict` | Replay with altered content | Any → page |
| `db_conflict`, `database_pending_query` | Invariant breach | Any → page |
| Timeout counts by class | Pool or lock pressure | Above baseline → ticket |
| Handler latency p95 | Margin against 9 000 ms | Above 6 000 ms → ticket |
| Pool saturation | Capacity | Sustained > 80% → ticket |
| Purge age | Retention | > 25 h since last successful run → page |
| Oldest expired case | Backlog | > 31 days → page |
| Audit insert failures | Evidence gap | Any → page |

### 15.8 Capacity

No traffic figure is asserted here, because none was measured. Size from the row model instead:

- per case: one `cases` row (well under 2 KB), one `case_messages` row per confirmed message (body is the largest field), one `case_events` row per mutating update (payload is four small keys), and roughly one `case_audit` row per decision.
- retention holds cases for TTL + 30 days, so steady-state storage is `daily new cases × (TTL + 30 days) × bytes per case`.
- connections: the pool must stay below the database limit with headroom for the purge and an operator session. The purge holds one connection and up to 500 case row locks per batch.

The cap of 20 live cases per actor (§7.3) bounds one actor's footprint; it does not bound the aggregate, which is bounded only by the ingress allowlist.

### 15.9 Change management

- Schema changes are forward-only migrations, reviewed like code, applied by the owner, never edited after they run.
- Grants and policies ship in the same migration as the tables they protect (§6.9); no hand grant is ever part of a fix.
- A rollback of the service is a code revert. A rollback of a migration is a new forward migration.
- The acceptance matrix is re-run at every gate; a gate that cannot reproduce its evidence is not closed.

### 15.10 Operations must never

- Grant a privilege to the runtime to "unblock" a feature.
- Disable RLS, `FORCE RLS`, or a policy to debug.
- Run the service as the owner, or the purge as the runtime.
- Read `case_audit` from the service or expose it through an endpoint.
- Lower the retention cutoff, or edit `retain_until` to make a purge succeed.
- Restore a backup into the serving instance without the post-restore purge.

### 15.11 Operations requirement register

| ID | Requirement | Section |
|---|---|---|
| S2-OP-01 | One 9 000 ms handler deadline, real cancellation, connection destruction and rollback; no work after `COMMIT` | §4.8, §13.9 |
| S2-OP-02 | Purge runs under the purge credential with the cutoff guard, and its counts and `performed_by` are recorded | §15.3 |
| S2-OP-03 | Purge is verified by the newest run row and a zero 31-day backlog | §15.3 |
| S2-OP-04 | Every credential has a named holder, a blast radius and a rotation procedure | §15.4 |
| S2-OP-05 | A restore is followed by an immediate purge to the current cutoff before serving | §15.6 |
| S2-OP-06 | Alerts cover readiness, drift, invariant breach, timeouts, purge age, backlog and audit failure | §15.7 |
| S2-OP-07 | Schema changes are forward-only; grants ship with policies in the same migration | §15.9 |
| S2-OP-08 | The prohibited operations are stated and are not exceptions to be granted verbally | §15.10 |

## 16. Open decisions

### 16.1 Status

OD-3 is decided: Option A, A-plain, on 2026-11-10. The other twelve were accepted as written by the operator on 2026-12-29 (DEC-09), so for each one the Recommendation column is the decision. None was silently defaulted. The Blocks column names the gate that must implement the decision or wait for it. OD-10 and OD-11 still stand in front of any real data.

### 16.2 Decision register

| ID | Decision | Options | Recommendation | Blocks | If deferred |
|---|---|---|---|---|---|
| **OD-3** | Confirmation-credential exposure — **decided: A (A-plain)** on 2026-11-10 by Omar Mohammed | A withheld (B1 and B2 rejected) | A, applied | **Closed** — no remaining gate | Applied in revision 7 and matrix revision 2; rationale and blast radius in `phase-1.5-stage2-od3-decision.md`. B1 is recorded as incompatible with durable staging recovery |
| OD-1 | Denial-limit parameters | 60 s window / 10 threshold (accepted, DEC-09) vs other values | Keep 60/10 until measured | G5 tuning | Decided; changing it later is a constant, not a migration |
| OD-2 | Database check on `reason_code` | Closed `check` vs application-only | Application-only for Stage 2 | none | A new reason needs a migration if a check exists; absence is documented |
| OD-4 | Live-case cap per actor | 20 (accepted, DEC-09) vs other values vs no cap | 20 | **G5**, which builds the transaction that enforces it (§7.3) | Decided; changing it later is a constant |
| OD-5 | Audit tamper evidence beyond owner trust | Accept owner trust vs write-once external sink | Accept for Stage 2 | none | RR-2 stands |
| OD-6 | Purge scheduler | External scheduler vs `pg_cron` | External for Stage 2 | **G8** | Manual purge only; overdue alert covers it |
| OD-7 | Expiry scrubbing of clinical content | Keep content until purge vs scrub at expiry | Keep until purge | none | Content lives TTL + 30 days, as documented |
| OD-8 | Recording a failed purge run | Absence detection vs two-phase runner | Absence detection | none | `retention_runs.outcome='failed'` stays reserved |
| OD-9 | Break-glass audit read | Owner session vs a separate read-only role | Owner session | none | Audit stays unreadable to the service |
| OD-10 | Real patient data and clinical output | Remains disabled vs a governed deployment | Remains disabled | any real deployment | Stage 2 is synthetic-only |
| OD-11 | Restore and retention policy | Procedure in §15.6 vs a formal data-handling policy | Formalize before real data | OD-10 | §15.6 is the operative rule |
| OD-12 | Actor allowlist source of truth | Static config vs a table | Static config for Stage 2 | none | Config change requires a deployment |
| OD-13 | HMAC rotation window | Hard cutover vs a dual-key acceptance window | Hard cutover for Stage 2 | none | Rotation causes a short 401 window |

### 16.3 OD-3 in one paragraph

Under **A** the response carries no secret, the credential column disappears, and staging recovery works because the retry re-reads `(revision, kind)` from the locked row. Under **B1** the response carries a random credential, the hash is stored, and an uncertain commit on a staging command is unrecoverable without reversible storage or a reissue command. Under **B2** the credential is derived and returned, recovery works, and the credential is exposed in the chat and in n8n history. **A was selected on 2026-11-10** (`phase-1.5-stage2-od3-decision.md`); this paragraph records the comparison the decision rested on, not an open choice.

### 16.4 Decision log — approved, not open

| Decision | Revision | Consequence |
|---|---|---|
| Durable idempotency keyed `(actor_key, update_id)` with a request digest | 2 | Replay protection and outcome recovery share one ledger, distinct from authentication |
| Authentication is stateless and non-consuming; the in-memory replay store is removed from production composition | 2 | Freshness plus receipts cover replay |
| Only mutating commands are receipted; `check`/`assess`/`renal` are not | 2 | Reads are recomputed, never recovered from the ledger |
| Receipt payload limited to `status`, `case_id`, `revision`, `kind` | 2 | No clinical value or credential in the ledger |
| Audit guarantee narrowed to in-transaction decisions | 2 | Pre-database and database-unavailable events excluded |
| Expiry decided with `clock_timestamp()` after the lock and in the predicate | 4 | A transaction cannot authorise a write to a case that expired while it waited |
| Durable per-actor denial counter, 60 s window, threshold 10, 429 | 4 | Missing and foreign cases are indistinguishable and bounded |
| One 9 000 ms handler deadline inside a 10 000 ms response deadline | 4 | The contradictory 30 000 ms race is gone; cancellation is real |
| Object-level sequence matrix; exact purge ACL; internal-schema negatives | 4 | Readiness fails on missing **and** unexpected grants |
| `update_kind` is signed and digest-covered, not part of the key | 4 | A changed kind is `event_conflict`, not a second event |
| `case_store` schema, not `public`; owner-owned, runtime never owns | 5 | Reachable only through the granted roles; since revision 8, proved by grants and RLS rather than by PostgREST configuration |
| Lock case row, then claim receipt; missing/foreign never claims | 5 | Prevents receipt-key poisoning and existence signals |
| One savepoint, only for message-ownership `23505` | 5 | Other constraint failures abort rather than half-apply |
| `READ COMMITTED`, no internal retry, deadlock is a defect | 5 | Bounded latency; no hidden retry loops |
| No reject command; adding one requires a revision increment or staging sequence | 5 | Superseded in revision 8 by DEC-07. The condition is met: `cancel` increments the revision |
| Purge batches with `SKIP LOCKED`, exact counts, cutoff guard | 5 | No half-deleted case, no shortened retention |
| A failed purge is not recorded; detected by absence | 5 | Stated limitation, not an implied failure row |
| OD-3 = A (A-plain; credential withheld; no audit fingerprint) | 7 | Nothing secret in chat or n8n; staging recovery survives; RR-5 closed; schema loses a column |
| Per-actor live-case cap of 20, soft under same-actor concurrency | 6 | Bounds one actor's growth |
| 24-hour maximum enforced by a database check, not only code | 6 | A bind-parameter bug cannot create a longer case |
| DEC-03 (2026-12-29): Stage 2 is built and tested on local PostgreSQL 18 | 8 | Replaces local Supabase on PostgreSQL 17; the harness requires 17 or newer |
| DEC-04 (2026-12-29), clarified the same day: G2 runs on a separate throwaway PostgreSQL 18 server | 8 | Rollback deletes that server with its roles and credentials; the harness refuses any server holding `clinova_dev` |
| DEC-07 (2026-12-29): a user can cancel a staged change | 8 | `cancel <revision>` clears it and increments the revision |
| DEC-08 (2026-12-29): n8n may resend the identical update after a `503` | 8 | At most three attempts in all, only from G5 once receipts exist |
| DEC-09 (2026-12-29): OD-1, OD-2 and OD-4 to OD-13 accepted as written | 8 | No provisional value remains in §16.2 |
| 21st case (2026-12-29): refused without a receipt; the audit row remains | 9 | Found at G3. The alternative, receipts without a case, would weaken the §5.4 foreign key for every receipt |

### 16.5 Open-decision requirement register

| ID | Requirement | Section |
|---|---|---|
| S2-OD-01 | Every open decision is listed with options, a recommendation, the gate it blocks and the consequence of deferral | §16.2 |
| S2-OD-02 | OD-3 is decided as A; the record states the rationale, the blast radius and B1's incompatibility, and no silent default selected it | §16.2, §16.3 |
| S2-OD-03 | Approved decisions are logged with the revision that made them | §16.4 |
| S2-OD-04 | A provisional value is labelled provisional and is never presented as settled | §16.1 |

---

## Document status and review history

**Approval.** The operator approved this design section by section: §§1–3 at revision 2, §§4–6 at revision 4, §§7–11 at revision 5, and §§12–16 at revision 6 on 2026-11-10. Revision 7 applies the separate OD-3 decision. Revision 8 was issued as one delta on 2026-12-29; its approval is recorded in the freeze record. Revision 9 was issued the same day as a correction to §7.3; its approval is recorded there too. Approval is of the design only. It authorizes no code, migration, workflow, dependency, credential, database, deployment or Git change, and it authorizes none of the eight implementation gates in §14.

**Implementation status.** Nothing is implemented. The tree remains dirty with the pre-existing modifications described under Provenance, and no application or database file was touched by this work.

**Decided.** OD-3 is Option A (A-plain), decided by Omar Mohammed on 2026-11-10; the record is `phase-1.5-stage2-od3-decision.md`, and the changes are applied in revision 7 and matrix revision 2. The other twelve decisions were accepted on 2026-12-29 (DEC-09). Revision 9 reopens G1 until the freeze record shows a new closure. It changes no table, grant or policy, so the G2 migration is unaffected.

**Disclosed changes made after drafting, before approval.** Each was stated to the operator before the section containing it was approved:

| Revision | Change |
|---|---|
| 5 | `case_audit.change_kind` gains `event_conflict`; §5.7 states a run row exists only for a run that commits; §7.8 records the `FOR UPDATE` privilege rule; `rate_limited` carries a validated `retry_after` |
| 6 | §5.2 gains the 24-hour `expires_at` checks and the `cases_actor_expiry` index; §7.3 gains the 20-live-case cap; §§9.3/9.5/11.2 gain `case_limit_reached`; §11.8 gains `S2-TX-09`; §10.1 states the database-enforced maximum |
| 8 | §5.4 gains the `change_cancelled` status and §5.5 the `pending_cancelled` kind; §5.2 gains the `pending_created_at` check; §6.2 gains `MAINTAIN`; §6.3 loses `expires_at`; §9.5 gains `no_pending_operation`; tests S2-T-C11, C12, A05, P14 and P15 are added |
| 9 | §7.3 checks the live-case cap before the claim and refuses without a receipt; §§4.3, 4.4, 9.3 and 11.2, `S2-TX-07`, `S2-TX-09` and S2-T-I09 follow |

**Review history.**

| Revision | Sections | Basis |
|---|---|---|
| 1 | — | Initial draft from source reading |
| 2 | §§1–3 approved | Privilege-matrix readiness, replay/idempotency separation, token decision opened, audit guarantee narrowed |
| 3 | — | Receipt wait, `update_id`, purge authority, composite ownership, receipt payload |
| 4 | §§4–6 approved | `clock_timestamp()` expiry, denial rate limit, single deadline, sequence matrix, purge ACL, internal-schema negatives |
| 5 | §§7–11 approved | Transaction shapes, savepoint, confirmation lifecycle, audit taxonomy, retention, failure mapping |
| 6 | §§12–16 approved | Threat model, testing strategy, gates, operations, open decisions |
| 7 | OD-3 applied | Option A (A-plain) decided; schema, staging, predicate, validator, fingerprint rules, RR-5 and §16 updated |
| 8 | One delta | DEC-03, DEC-04, DCR-01 to DCR-09 and RP-14: test environment, grant checks, gate assignments, cancel command |
| 9 | One correction | The refused 21st case could not be receipted; found at G3 on real PostgreSQL |

---

*End of design. The acceptance matrix is `docs/designs/phase-1.5-stage2-acceptance-matrix-rev4.md`.*
