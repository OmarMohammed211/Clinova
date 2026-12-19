# Goldfish Annotated Review Report

**Status: RESOLVED — 2026-11-08.** Dispositions: accepted 22 · contested 0 · escalated 0 · declined 0 · remaining unaddressed 0 (all 22 items were PROPOSE FIX; none contested or declined). The user supplied the resolved document out-of-band; the primary agent diffed baseline to resolved (`egm_review_sources/resolution-diff-git.txt`: 34 hunks, +41/−64, every hunk mapped to a consolidated finding), ran the disposition marker matrix (`egm_review_sources/verify-resolution.cjs`), and placed the resolved draft as the project target `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, SHA-256 `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2`. The reviewed baseline is preserved byte-exact at `egm_review_sources/target-review-baseline-26e4c735.md` (SHA-256 `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`). Residual wording notes are in `consolidated_review_report.md`, section "Resolution record (2026-11-08)".

**Target:** `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md` (`full file`, resolution range: consolidated — lines 1–822)
**Mode:** Resolution of consolidated findings C-01…C-22 from `consolidated_review_report.md` (28 raw findings, five completed stages).
**Classification totals:** PROPOSE FIX 22 · CONTEST 0 · ESCALATE 0 · DECLINE 0.
**Coordinated edits this report flags:** C-16's replacement already removes the line-549 attribution (C-07 does not touch that line); C-17's replacement already removes the line-534 attribution; C-13's replacement removes the line-575 attribution; C-18's deletion is folded into C-01's replacement text. Applying C-01, C-13, C-16, C-17 before C-07's remaining items avoids double edits.
**Selected options where reviewers offered alternatives (stated so the gate can reject them):** C-01 resolves to Bearer-gated `/ready` with a small in-process admission cap; C-06 resolves to a concrete reserved-name list plus a case-insensitive `pharmacist` name screen; C-20 resolves to the bounded live recycling case (reviewer option b).

## Prioritized Findings & AI Suggestions

### C-01 —/ready can consume the shared database capacity ([`egm-zoom-out` ×2, `egm-design`]) — Severity: Major
*   **Affected Scope:** [Lines 377–395, 439–466, 649, 655, 561](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L377-L466)
*   **Discrepancy Description:** The unauthenticated readiness endpoint runs role/catalog transactions on the pool needed by signed case requests; nothing bounds aggregate unauthenticated probe traffic or the acquisition queue.
*   **Rationale:** Pool size and per-operation deadlines bound individual operations, not incoming work. Three independent reviewers found the same gap; line 561 states the pool is not a rate limiter but supplies no safeguard.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Reuses the existing constant-time Bearer comparison — the smallest mechanism the reviewers themselves suggested — and adds a tiny in-process admission cap so even a valid-credential flood cannot reach the pool. No cached readiness success is introduced. Unauthorized callers cause zero database work; authorized excess is rejected generically before acquisition.
*   ***Proposed Edits:***
    *   Location: line 464–466 ("Service integration and failure behavior", `/ready` bullet)
        *   Old: "`GET /ready` runs the injected readiness check under a bounded race and returns 200 or a generic 503."
        *   New: "`GET /ready` requires the same Bearer token as case routes and verifies it with the existing constant-time comparison before any database work. It additionally allows at most two concurrent readiness checks in-process; excess requests are rejected with the generic unavailable envelope before pool acquisition and never queue. Readiness is never cached as success. The database connection cap alone is not request admission; `/ready` enforces its own."
    *   Location: line 480 (failure behavior table, `/ready` row) — keep existing row; add row after "Missing or invalid Bearer token": "| Unauthenticated `/ready` probe | 401 `service_unavailable`; no database work is attempted. |"
    *   Location: line 649 (task 6, `/ready` bullet)
        *   Old: "Add unauthenticated `GET /ready`, with an 8-second readiness ceiling and a shorter injectable timeout for tests."
        *   New: "Add Bearer-gated `GET /ready`: the existing constant-time Bearer verification runs before any readiness work, an in-process admission cap of two concurrent checks rejects excess requests with the generic envelope before pool acquisition, and an 8-second readiness ceiling with a shorter injectable test timeout still applies."
    *   Location: line 687 (task 15) — extend coverage: "Test `/health` independently from readiness" → "Test `/health` independently from readiness; verify an unauthenticated `/ready` performs no database work and excess authorized probes are rejected before acquisition; use burst and slow-database cases to show bounded work and recovery"
    *   Location: line 561 — delete the final sentence "A connection cap alone is not an HTTP rate limiter." (its content moved into the `/ready` bullet above).

### C-02 — Effective application-object privileges are not enforced ([`egm-design`, `egm-zoom-out`]) — Severity: Major
*   **Affected Scope:** [Lines 350–377, 641, 683, 742](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L350-L377)
*   **Discrepancy Description:** The role checklist omits relation-level DML/TRUNCATE/REFERENCES/TRIGGER/sequence privileges on application objects, including grants via `PUBLIC` or reachable role membership.
*   **Rationale:** An accidental direct or `PUBLIC` grant (e.g., TRUNCATE on `clinical_audit_log`, whose append-only trigger fires for UPDATE/DELETE only) would pass every stated check despite the stated prohibition. Stage 1 authorizes no application access at all, so "zero effective application-object privileges in user-defined schemas" is both the intent and the simplest checkable policy.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Keeps the existing single startup/readiness verification path; no privilege-analysis framework and no automatic grant changes. Function-level EXECUTE is deliberately excluded from the automated check because PostgreSQL grants EXECUTE on functions to `PUBLIC` by default, so a blanket EXECUTE denial would fail supported Supabase environments; the design instead prohibits the runtime from calling platform or security-definer functions.
*   ***Proposed Edits:***
    *   Location: line 366–375 (startup/readiness check list) — add bullet: "* Effective relation-level privileges on application objects are absent: `has_table_privilege` for SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER and sequence USAGE/UPDATE must be false across every user-defined schema, whether granted directly, via `PUBLIC`, or reachable through any role membership; the runtime owns no relation in a user-defined schema. Function `EXECUTE` is not denied by this check — PostgreSQL grants EXECUTE to `PUBLIC` on functions by default — so the rule instead is that the runtime must not call platform or security-definer functions, and future repository code must not invoke them."
    *   Location: line 641 (task 5) — extend the role-inspection sentence: "...absence of a session actor, and absence of effective relation-level application-object privileges (direct, `PUBLIC`, and membership-reachable) across user-defined schemas."
    *   Location: line 683 (task 14) — extend table coverage: "…malformed catalog result" → "…malformed catalog result, application-object grants (direct, `PUBLIC`, or transitive) that must force readiness `false`".
    *   Location: line 742 (verification step 3) — "denied DDL/TEMP access" → "denied DDL/TEMP and relation-DML/TRUNCATE access".

### C-03 — Assertion timestamp origin is unspecified ([`egm-comprehension`]) — Severity: Major
*   **Affected Scope:** [Lines 178–201, 658–660](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L178-L201)
*   **Discrepancy Description:** The timestamp format and acceptance window are precise, but its source (Telegram message time vs. signing clock) and whole-second conversion are not stated.
*   **Rationale:** The two sources produce different acceptance behavior for delayed deliveries and different replay-expiry results; an implementer would otherwise choose.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Selects the signing clock because the design's own model (line 252) treats the assertion as a statement made by the workflow; freshness then bounds the signature's reuse window from the moment of signing, and duplicate/delayed Telegram deliveries remain governed by the existing message-ID rules.
*   ***Proposed Edits:***
    *   Location: line 193 (canonical payload rules) — after the timestamp grammar bullet, add bullet: "* Origin: the timestamp is the decoder's signing clock — Unix seconds, `Math.floor(Date.now()/1000)` — not the Telegram message time. Freshness is measured from the moment of signing; a delayed Telegram delivery must be processed within the skew window to verify. Telegram `update` timestamps are never signed."
    *   Location: line 659 (task 9) — "Emit `assertion_timestamp` and `actor_canonical` only for signable messages." → "Emit `assertion_timestamp` (signing-clock Unix seconds, `Math.floor(Date.now()/1000)`) and `actor_canonical` only for signable messages."
    *   Location: line 675 (task 12 test list) — extend freshness coverage: "Test freshness at both inclusive skew boundaries and one second outside each" → "Test freshness at both inclusive skew boundaries and one second outside each; assert the source is the signing clock, not the Telegram message time, using a fixture whose message date differs from the signing clock"

### C-04 — Privacy promise conflicts with distinct outcomes ([`egm-comprehension`]) — Severity: Major
*   **Affected Scope:** [Lines 32–33, 299–313, 647–648](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L299-L313)
*   **Discrepancy Description:** The goal forbids revealing "which check failed," while the mapping deliberately distinguishes 400/401/503 classes — different acceptance criteria for the same tests.
*   **Rationale:** Reviewers could not derive a consistent public-behavior contract from the two statements.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Restates the promise at the level the mapping actually guarantees: fixed generic envelopes, no reason codes or content, with only the design-declared status classes distinguishable.
*   ***Proposed Edits:***
    *   Location: line 33 (Goals bullet) — old final sentence: "The backend must verify the assertion before any case operation and reject missing, malformed, stale, forged, cross-actor or replayed assertions. The public response must not reveal which check failed or include the signature, secret or authorization header." → "The backend must verify the assertion before any case operation and reject missing, malformed, stale, forged, cross-actor or replayed assertions. Every public response uses a fixed generic envelope only; it never contains the signature, secret, authorization header, reason code, or message text. A caller may infer failure categories from the status classes this design itself declares — 401 for authentication-family failures, 400 for caller-input violations such as a non-private actor, 503 for availability — and learns nothing finer."
    *   Location: line 313 (after the error table) — replace the section's existing paragraph with: "The public response never contains the reason code, signature, secret, authorization header or any part of the message text beyond the normal status envelope. Within one status class, different failure reasons are indistinguishable to the caller; the status classes above are the only publicly observable distinctions."

### C-05 — Text-validation failures have no declared error mapping ([`egm-comprehension`]) — Severity: Major
*   **Affected Scope:** [Lines 199, 284, 294–313, 647–648, 674](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L294-L313)
*   **Discrepancy Description:** Non-string/overlong/unpaired-surrogate body text and invalid body fields can arrive with parseable JSON, but the closed error table covers only header/timestamp/signature failures; implementations could classify identical input differently under the generic-503 fallback.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Adds one explicit row to the existing closed table (401, same authentication family as body mismatch), so both the verifier contract and the HTTP tests are unambiguous. Invalid bodies do not consume replay capacity (already specified).
*   ***Proposed Edits:***
    *   Location: error table (line 310 area) — add row after `assertion_body_mismatch`: "| Body field missing/not a string, `body.message.text` missing, non-string, over 1,000 characters, or containing unpaired surrogates | 401 `service_unavailable` | `assertion_body_invalid` |"
    *   Location: line 294 (verification step 4) — append: "A violation on this step uses the declared `assertion_body_invalid` mapping."
    *   Location: line 691 (task 16) — extend: "tampered text/actor/time" → "tampered text/actor/time; `assertion_body_invalid` mapping for non-string, overlong and unpaired-surrogate bodies"

### C-06 — "Pharmacist account" is not actionable ([`egm-comprehension`]) — Severity: Major
*   **Affected Scope:** [Lines 328–344, 635, 641, 678](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L328-L344)
*   **Discrepancy Description:** Configuration must reject "pharmacist accounts," but no name list, pattern, or criterion defines the category, and Supabase Auth users are emails, not Postgres roles.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Converts the requirement into a checkable name screen plus explicit structural exclusion, without loading any pharmacist credential into the process for comparison.
*   ***Proposed Edits:***
    *   Location: line 328 (CLINOVA_DB_USER table row, Validation cell) — "Must equal `CLINOVA_DB_EXPECTED_ROLE` and must not be `postgres`, `supabase_admin`, `service_role`, `authenticated`, `anon` or a pharmacist account." → "Must equal `CLINOVA_DB_EXPECTED_ROLE` and must not be, case-insensitively, exactly or substring-`pharmacist`: `postgres`, `supabase_admin`, `service_role`, `authenticated`, `anon`, `authenticator`, `supabase_auth_admin`, `supabase_storage_admin`, or any value containing `pharmacist`. Supabase Auth users (the legacy pharmacist logins) are emails in `auth.users`, not PostgreSQL login roles, so they are structurally excluded; this list screens against reuse of reserved or pharmacist identifiers as role names and remains a name screen, not identity proof."
    *   Location: line 371 (membership bullet) — extend deny list: "and not a member of the explicit deny list (`service_role`, `supabase_admin`, `pg_read_all_data`, `pg_write_all_data`" → "and — under the policy stated at line 359 — not a member of any other role, with the name screen (`postgres`, `supabase_admin`, `service_role`, `pg_read_all_data`, `pg_write_all_data`, roles named like pharmacists" (simplify per C-10; the enumeration moves to negative tests in task 5/14).
    *   Location: line 641 (task 5) — replace "pharmacist roles" in the membership sentence with "roles whose names match the pharmacist screen".

### C-07 — Attributions lack linked decision records ([`egm-structural` Major; `egm-design` Nit]) — Severity: Major
*   **Affected Scope:** [Lines 502, 511, 534, 542–543, 548–549, 569, 575, 591, 804–818](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L497-L591)
*   **Discrepancy Description:** "Rejected by author" attributions reference no issue/discussion/PR; the approval record supplies no qualifying links.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Removes personal attributions while keeping every technical rationale, and records honestly that the decisions came from the approval sessions of this repository, which has no external tracker. Fabricating links is worse than stating the provenance. Coordinated: lines 534 (C-17), 548–549 (C-16), 575 (C-13) already lose their attribution in those replacements.
*   ***Proposed Edits:***
    *   Line 502: "Rejected by author: it leaves isolation" → "Rejected: it leaves isolation"
    *   Line 511: "Rejected by author: Variables are readable" → "Rejected: Variables are readable"
    *   Line 542–543: "Rejected by author: Telegram users have no Supabase password" → "Rejected: Telegram users have no Supabase password"
    *   Line 569: "Rejected for Stage 1 by author: it requires a schema object" → "Rejected for Stage 1: it requires a schema object"
    *   Line 591: "Rejected by author: it destroys the audit trail" → "Rejected: it destroys the audit trail"
    *   Location: Approval and Handoff Record — replace row (line 816): "| Independent design review | Not run for this completed draft; recommend `egm-review` after finalization. |" → "| Independent design review | Completed 2026-11-07 as a consolidated five-stage review; findings consolidated in `consolidated_review_report.md` (0 Blockers, 9 Majors, 13 Nits before resolution) and resolutions recorded in `goldfish_review_report.md`. |"
    *   Location: Approval and Handoff Record — add row after it: "| Alternatives rejections | Each `Rejected:` note above records a decision made by the author during the 2026-11-04/05 approval sessions; this repository has no external issue/discussion tracker, so these decisions are attributed to those sessions and to the technical rationale in each entry. |"

### C-08 — Sender-provenance wording overstates the guarantee ([`egm-style`]) — Severity: Major
*   **Affected Scope:** [Lines 28, 523](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L28)
*   **Discrepancy Description:** "Proves who sent the update" contradicts line 252's accurate statement that HMAC authenticates the trusted workflow's assertion, not the Telegram sender independently.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Aligns the two statements without weakening the signature's purpose; the residual-risk section remains untouched.
*   ***Proposed Edits:***
    *   Line 28: "A signature over only `user_id`, `chat_id`, `message_id` and a timestamp proves who sent the update, but not what command was sent." → "A signature over only `user_id`, `chat_id`, `message_id` and a timestamp binds only the workflow-asserted actor and message identity, not which command was sent."
    *   Line 523: "Rejected: those four fields prove who and which message, not what command." → "Rejected: those four fields bind the asserted actor and message identity, not the command."

### C-09 — `clinical_queries` described as actively storing ([`egm-style`]) — Severity: Major
*   **Affected Scope:** [Line 594](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L594)
*   **Discrepancy Description:** "It already stores patient payloads" reads as an observed active write; the current safety service is memory-only and that table serves the disconnected legacy clinical schema.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** States capability/historical role without claiming unexecuted database operations; preserves the no-dual-write decision.
*   ***Proposed Edit:*** Line 594: "Rejected: it already stores patient payloads for the n8n clinical workflow under a different identity." → "Rejected: it is the designated store for the disconnected legacy clinical workflow's patient payloads; the current safety service writes nothing to the database."

### C-10 — Simplify runtime-role membership policy ([`egm-zoom-out` ×2]) — Severity: Nit
*   **Affected Scope:** [Lines 350–377, 641, 683](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L350-L377)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** No legitimate membership exists in the documented model; an empty-membership rule is simpler and stronger, and transitive checking still guards against hidden authority. Exception brokerage stays with the operator, never the service.
*   ***Proposed Edits:***
    *   Line 359: "The runtime role is not a member of `service_role`, `supabase_admin`, `pg_read_all_data`, `pg_write_all_data` or any role with `rolsuper`, `rolbypassrls`, `rolcreaterole` or `rolcreatedb`." → "The runtime role is not a member of any other role. Membership checks are transitive; if provisioning appears to require an exception, the operator stops and records a decision instead of widening this policy, and the service still refuses to start."
    *   Line 371 bullet: → "* Transitive membership is empty: the runtime inherits nothing, including through `NOINHERIT` plus `SET ROLE`, and holds no membership in any platform-privileged, file/program-access, pharmacist-named or migration role."
    *   Line 641 (task 5): "...Include `postgres`, `supabase_admin`, `service_role`, `pg_read_all_data`, `pg_write_all_data`, server-file/program roles, pharmacist roles and the migration role in the membership policy; `NOINHERIT` must not hide `SET ROLE` authority." → "Assert an empty transitive membership set; `NOINHERIT` must not hide `SET ROLE` authority, and the known risk roles (`postgres`, `supabase_admin`, `service_role`, `pg_read_all_data`, `pg_write_all_data`, server-file/program and pharmacist-named roles, the migration role) appear in the negative tests of this task and task 14."

### C-11 — Give transaction mechanics one normative home ([`egm-zoom-out` ×2]) — Severity: Nit
*   **Affected Scope:** [Lines 381–414, 638–644](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L381-L414)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Keeps all guarantees (bounded operation, transaction-local actor, uncertain-commit destroy semantics) in the feature section; relocates the literal option list and the pseudocode block into the plan's task 5, which is their normative implementation home. The timeout-budget paragraph (453) stays: it is a guarantee, not mechanics.
*   ***Proposed Edits:***
    *   Location: lines 381–395 (Bounded pool) — replace the option bullet list with: "The pool is created once with the configured maximum (`CLINOVA_DB_POOL_MAX`, default 5), zero idle minimum, the configured idle/connect/statement timeouts, connection recycling via `maxUses` 7500, an explicit TLS policy object, and `'clinova-safety-api'` as `application_name`. The exact option wiring is normative in implementation task 5. Idle-client errors are recorded as a fixed event without driver text, which could contain host or role details. The pool is closed on `SIGTERM` and `SIGINT`."
    *   Location: line 640 (task 5) — insert the concrete option list: "Construct one pool with: `max` from `CLINOVA_DB_POOL_MAX` (default 5); `min` 0; `idleTimeoutMillis` from `CLINOVA_DB_IDLE_TIMEOUT_MS`; `connectionTimeoutMillis` from `CLINOVA_DB_CONNECT_TIMEOUT_MS`; `maxUses` 7500 so long-lived connections are recycled; `allowExitOnIdle: false`; `application_name: 'clinova-safety-api'`; an explicit `ssl` object with `rejectUnauthorized: true`, optional CA and the configured-host identity check for `verify-full`, or `ssl: false` for explicit loopback `disable`; and `query_timeout` from `CLINOVA_DB_STATEMENT_TIMEOUT_MS`."
    *   Location: lines 401–414 (withActor conceptual sequence code block) — remove the block from the feature section and insert it into task 5 after the lifecycle sentence (line 643 area), leaving in the feature section only: "`withActor(actor, fn)` is the only way future repository code obtains a query client. It validates the actor, acquires one client, opens a bounded transaction, sets the actor transaction-locally, awaits the callback, requires a confirmed commit, and releases or destroys the client exactly as the cleanup table below specifies."

### C-12 — Bind `withActor` validation to canonical grammar ([`egm-comprehension`]) — Severity: Nit
*   **Affected Scope:** [Lines 399–405, 643, 684](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L399-L405)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Reuses the existing ingress grammar instead of implying a second normalization policy.
*   ***Proposed Edits:***
    *   Line 399: "It validates a string actor before acquiring a connection." → "It validates the actor as a canonical decimal Telegram user ID — the same grammar as the verified `X-Clinova-Actor-User` header (1–20 digits, no leading zero) and normally the exact verified value — before acquiring a connection."
    *   Line 643 (task 5): "validate before acquisition" → "validate the actor against the canonical ID grammar before acquisition"

### C-13 — Explain the "third writable copy" ([`egm-comprehension`]) — Severity: Nit
*   **Affected Scope:** [Line 575](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L574-L575)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** A fresh reader could not reconstruct the ordinal; dropping it keeps the actual argument (duplication + fallback).
*   ***Proposed Edit:*** Line 575: "Rejected by author: it creates a third writable copy of case state and silently reintroduces the fallback the requirements forbid." → "Rejected: it duplicates case state into another writable store beside the database repository, silently reintroducing the fallback the requirements forbid and creating consistency obligations between the two."

### C-14 — Wrong-password prerequisites unstated ([`egm-comprehension`]) — Severity: Nit
*   **Affected Scope:** [Lines 383–395, 744](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L563-L591) (verification step 4)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Wrong credentials authenticate new connections; already-authenticated pooled connections legitimately keep serving, so an unstated scope could mislead operators into expecting pool-wide failure.
*   ***Proposed Edit:*** Line 744 — after "Restore the baseline before the next case and rerun the positive check.", insert: "Scope each case: wrong password and a stopped database are startup-refusal cases (post-start `/ready`/signed-request checks are not applicable); revoked schema usage, an over-privileged role and privileged membership are startup-refusal cases and, if the server had started before the change, also post-start 503 checks. Wrong-password behavior affects new connections only until pooled connections recycle."

### C-15 — Startup settings wording ([`egm-style`]) — Severity: Nit
*   **Affected Scope:** [Line 24](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L24)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Matches `src/api/start.js:3–6`, which also reads host/port.
*   ***Proposed Edit:*** "Startup reads only the API token and allowlist; it has no database configuration" → "Startup loads API authentication, the allowlist and listener host/port; it has no database configuration"

### C-16 — Credential claims calibration ([`egm-style`]) — Severity: Nit
*   **Affected Scope:** [Lines 548–549](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L548-L549)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** JWTs do not inherently bypass RLS; the accurate objection is the credential-type mismatch plus the service-role bypass; the unsupported leak-likelihood claim is dropped and the attribution removed (coordination with C-07).
*   ***Proposed Edit:*** Lines 548–549: "Rejected by author: those credentials bypass row-level security or carry broader authority than the service needs. They also tend to be the credentials most likely to leak from a workflow or a local file. The runtime uses a dedicated password-authenticated `LOGIN` role with no bypass attributes." → "Rejected: the service-role key bypasses row-level security and carries platform-wide authority, and none of these is a password credential for a direct PostgreSQL `LOGIN` connection — JWTs and API keys belong to the PostgREST/Auth token path. The runtime uses a dedicated password-authenticated `LOGIN` role with no bypass attributes."

### C-17 — SQL tradeoff wording ([`egm-style`]) — Severity: Nit
*   **Affected Scope:** [Line 534](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L533-L534)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Replaces an unsupported comparative with the concrete consequence; attribution removed in coordination with C-07.
*   ***Proposed Edit:*** Line 533–534: "Rejected by author: it still needs a way to inject the actor, and each HTTP call commits independently, so a transition touching several tables cannot be atomic without collapsing the whole transition into one database function. That moves domain logic into SQL and makes the state machine harder to test. Direct Postgres keeps the transition in one transaction the backend controls." → "Rejected: it still needs a way to inject the actor, and each HTTP call commits independently, so a transition touching several tables cannot be atomic without collapsing the whole transition into one SQL function. That relocates transition logic from the backend into SQL functions, replacing backend tests with database-level checks and coupling the state machine's evolution to SQL deployment. Direct Postgres keeps the transition in one transaction the backend controls."

### C-18 — Detached capacity caveat ([`egm-style`]) — Severity: Nit
*   **Affected Scope:** [Line 561](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L561)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Resolved together with C-01: the caveat's content is relocated into the `/ready` admission bullet, which gives it a concrete reader decision; the redundant sentence is deleted from line 561.
*   ***Proposed Edit:*** Line 561: delete final sentence "A connection cap alone is not an HTTP rate limiter." (handled inside C-01's edit list; do not apply twice).

### C-19 — Name persistence-disable settings and the fallback rule ([Stage 9 Nit 1]) — Severity: Nit
*   **Affected Scope:** [Lines 664, 695, 738](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L664)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Names the candidate keys as candidates-to-verify (consistent with the documented-vs-live distinction rather than asserting live support), and pre-states the fallback so an unsupported key is a blocker, not a silent skip.
*   ***Proposed Edits:***
    *   Line 664: "Keep `active: false`, empty pin data and no saved successful/error executions; also disable manual-execution/progress persistence for signed runs using the settings supported by the verified runtime." → "Keep `active: false`, empty pin data and no saved successful/error executions. Candidate workflow settings for manual-run and progress persistence are `saveManualExecutions: false` and `saveExecutionProgress: false`: the preflight records which the verified runtime honors, the generator writes exactly the supported subset, and an unsupported needed key is a recorded blocker, not a silent skip."
    *   Location: preflight checklist (line 738 area) — extend the version/capability item to include: "record which manual-execution/progress persistence disable settings (`saveManualExecutions`, `saveExecutionProgress`) the workflow-level settings support".
    *   Line 698 (task 17): "…inactive state and retention/retry settings." → "…inactive state and retention/retry settings, plus the Persistence block for the manual/progress settings recorded by the preflight."

### C-20 — Add a real-driver `maxUses` verification path ([Stage 9 Nit 2]) — Severity: Nit
*   **Affected Scope:** [Lines 389, 640, 683, 701–702](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L701-L702)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Selects reviewer option (b): a cheap live case using a disposable test pool and `connect`-event counting proves behavior on the installed driver; the plan's version recording (line 709) pairs with it. The existing one-connection role/actor pool is left untouched.
*   ***Proposed Edit:*** Line 702 — append: "A separate disposable pool configured with `maxUses: 3`, `max: 1` performs five sequential read-only exchanges while the test counts pool `connect` events; exactly two distinct connections must be created (recycling after three uses). If the installed driver does not honor `maxUses`, record a blocker rather than weakening the assertion."

### C-21 — Pin placeholder constants and the unconfigured label ([Stage 9 Nit 3]) — Severity: Nit
*   **Affected Scope:** [Lines 663, 668, 695](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L663-L668)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Fixes the last inventable contract details: shared constants and one explicit labeling mechanism.
*   ***Proposed Edits:***
    *   Line 663 (task 10): "Use only a placeholder `crypto` credential reference." → "Use only a placeholder `crypto` credential reference with exact shared constants declared once in `generator.mjs` and imported by `cloud-export.mjs`: `{ id: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL_ID', name: 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL' }`."
    *   Line 668 (task 11): "Allow a placeholder when the credential has not yet been selected, but label the artifact unconfigured." → "Allow a placeholder when the credential has not yet been selected; label the artifact unconfigured by emitting a fixed `actor-assertion-credential-unconfigured` summary line and setting `wf.meta.unconfiguredActorCredential: true`, toggling exit behavior with whether unconfigured export was expected."
    *   Line 695 (task 17): extend the signer-credential test item: "ambiguous or placeholder signer credentials" → "ambiguous or placeholder signer credentials against the exact shared placeholder constants and the `unconfiguredActorCredential` meta flag"

### C-22 — State the required shared-static-data driver change ([Stage 9 Nit 4]) — Severity: Nit
*   **Affected Scope:** [Line 695](docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md#L695)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** The current runner constructs fresh static data per update, so dedupe tests could pass structurally without sequential state.
*   ***Proposed Edit:*** Line 695 — after "Test repeated updates with shared static data." insert: "The repeated-update cases share one static-data object across sequential invocations instead of the current fresh-per-call construction, so the decoder's static-data dedupe runs against genuine sequential state."

## Applying this report

- The consolidating parent applies approved edits to the target, then re-reads the target, updates `consolidated_review_report.md` dispositions, and reports accepted/declined counts. Target line numbers will shift after insertion-type edits; post-application ranges are recalculated from the edited file.
- C-01 embeds a policy choice (Bearer gating + a two-concurrent-check admission cap). If you prefer a different boundary, contest C-01 and state the preferred boundary; the other edits are independent of it except C-18.
