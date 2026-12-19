# Consolidated Design Review — Phase 1.5 / Stage 1: Signed Telegram Actor Assertion and Direct Postgres Foundation

- Date: 2026-11-07. Stages 5–8 completed 2026-11-05; Stage 9 completed 2026-11-07 after one interrupted, uncounted attempt.
- Mode: consolidated full review — all five stages executed without intermediate pauses, then synthesized here.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, 822 lines.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`, re-verified unchanged before each dispatch and at consolidation. The target has **not** been modified by this review.
- Semantic split: FeatureRange 1–597; DetailedRange 598–822.
- Reading list: `D:/Clinova/egm_review_sources/reading-list.txt` (47 files), including four approved external-source snapshots and three lossless long-line companions for workflow exports.

## Stage completion audit

| Stage | Fresh reviewer session(s) | Saved report | Outcome |
|---|---|---|---|
| 5 — Initial Zoom Out | `ses_e538f4eefffeQcrCVyXYVKTro7` | `zoom_out_report.md` | Complete; 1 Major, 2 Nits. |
| 6 — Comprehension (document-only) | `ses_e537a97d7ffe48UQQHA2obDAYG` | `comprehension_report.md` | Complete; full paraphrases retained; 4 Majors, 3 Nits. |
| 7 — Critic Review | Design `ses_e5368b6d0ffe5gdAFWUAM9SdGI`; structural `ses_e5352f3c2ffeE6gdCQ5uKmXPHM`; style `ses_e5332c7eeffeTu6yCUcsrqbwaZ` | `critic_report.md` (+ full results in `egm_review_sources/critic-*.md`) | All three complete; 10 raw findings → 5 Majors, 4 Nits. |
| 8 — Intermediate Zoom Out | `ses_e5328222affef8rc7SldLqeu5J` | `intermediate_zoom_out_report.md` | Complete; all three prior reports read; 2 Majors, 2 Nits. |
| 9 — Implementation Readiness | `ses_e48ceedcbffeyNxDt2qtSY7wrH` | `implementation_readiness_report.md` (+ full result in `egm_review_sources/readiness-result.md`) | Complete; 0 Blockers, 0 Majors, 4 Nits. |

Uncounted interrupted attempts (all recorded, retried in new sessions, never counted as reviews): Initial Stage 5 `ses_e53e0cd25ffeSr1J94Tc95vWPb` and `ses_e53cf4183ffeNph8JItUJbWAE0`, Stage 5 without search `ses_e53c05eb0ffeJn5X7mdyK8WZMo`, Stage 7 style `ses_e53497b6effea76MC3J28o13XW`, Stage 9 readiness `ses_e53109e75ffe8FexI3WTsd3Y2a`. The guarded-search smoke test (`ses_e53956c6bffe7ovgWmaay2BQRP`) was an installation check, not a stage.

## Consolidated result

**28 raw findings → 22 consolidated items: 0 Blockers, 9 Majors, 13 Nits.**

Every reviewer read its persona, applicable standard(s), the full target, and all 47 reading-list files. Every reviewer was a fresh foreground Goldfish session; none edited files, executed code, or accessed another reviewer's report. No finding has been applied to the target.

## Findings — Major (resolve before approving the design for implementation)

### C-01 — Unauthenticated `/ready` can consume the shared database capacity
**Sources:** ZO-01, CR-02, IZO-01 (three independent corroboration; highest-confidence finding).
**Scope:** 377–395, 439–466, 649, 655. Each readiness probe runs a role/catalog transaction on the same pool needed by signed case requests; pool size and per-operation deadlines bound individual operations, not aggregate unauthenticated traffic. The plan gives `/ready` no admission or authorization boundary.
**Action:** choose an enforceable boundary — internal-only exposure, reuse of the existing Bearer check, or a small admission limit (bounded, no unlimited waiter accumulation) — and specify generic rejection before pool acquisition. Keep `/health` database-free. Rejecting the detached rate-limiter caveat (C-18) only removes a sentence; this policy decision is the substantive fix.

### C-02 — Effective application-object privileges are not enforced by the role check
**Sources:** CR-01, IZO-02.
**Scope:** 350–377, 641, 683. The checklist covers attributes, memberships, ownership and CREATE/TEMP authority, but not unexpected grants on application objects — e.g., a direct or `PUBLIC` TRUNCATE grant could pass although TRUNCATE is prohibited (the clinical append-only trigger covers UPDATE/DELETE only).
**Action:** define one narrow Stage 1 effective-privilege policy (forbidden DML/TRUNCATE and privileged function execution), check direct grants, `PUBLIC`, and reachable role authority, and add negative startup/readiness tests. No automatic grant or revoke; provisioning changes remain operator decisions.

### C-03 — Assertion timestamp origin is unspecified
**Source:** CO-01. **Scope:** 178–201, 658–660. Format and window are precise, but the source (Telegram message time vs. decoder clock) and the whole-second conversion are not. The choice changes acceptance of delayed/queued updates and replay-expiry results.
**Action:** state the source and conversion in the canonical-payload contract; a contract clarification plus a fixture suffices — no second clock mechanism.

### C-04 — The public-error privacy promise conflicts with distinct 400/401/503 outcomes
**Source:** CO-02. **Scope:** 32–33, 299–313, 647–648. The goal says the public response must not reveal which assertion check failed, yet the mapping returns different statuses/classes for different failures.
**Action:** restate the promise precisely (e.g., "no detailed reason field and no distinguishing content beyond the permitted status classes") or reconcile the mapping with it, so acceptance criteria for the HTTP tests are unambiguous.

### C-05 — Body text-validation failures have no declared error mapping
**Source:** CO-03. **Scope:** 199, 284, 294–313, 647–648, 674. Non-string/overlong text and unpaired surrogates can arrive with parseable JSON, but the closed error table covers only headers/timestamp/signature, so implementations could classify the same invalid input differently under the "unknown errors → generic 503" rule.
**Action:** add explicit public response + internal codes for these body-validation failures to the existing table and its tests.

### C-06 — "Pharmacist account" is not an actionable rejection category
**Source:** CO-04. **Scope:** 328–344, 635, 641, 678. Configuration must reject "pharmacist accounts"/"pharmacist-named accounts" and membership checks must reject "pharmacist roles," but no role-name list, pattern, or criterion is defined.
**Action:** define the concrete reserved-name list or criterion; do not load pharmacist credentials only to classify them.

### C-07 — "Rejected by author" attributions lack linked decision records
**Sources:** CR-03 (design: Nit; structural: Major — higher severity retained), carried by Stage 8.
**Scope:** 502, 511, 534, 543, 549, 569, 575, 591. The feature-spec standard requires linked issue/discussion/PR evidence for attributed rejections; the narrative approval record (804–818) supplies none.
**Action:** add the existing decision links or remove personal attributions while keeping the technical rationales intact. Do not fabricate evidence and do not erase the separate approval record.

### C-08 — Sender-provenance wording overstates the HMAC guarantee
**Source:** CR-04 (CALIBRATE). **Scope:** 28, 523; align with the already-correct limit at 252. "Proves who sent the update" contradicts the design's own accurate statement that HMAC authenticates the trusted workflow's assertion, not the Telegram sender independently.
**Action:** use wording such as "binds the workflow-asserted actor and message identity, not the command text" — retain exact-text signing and the residual risk statement.

### C-09 — `clinical_queries` is described as actively storing patient payloads
**Source:** CR-05 (CALIBRATE). **Scope:** 594. The current safety service is memory-only and writes nothing to Supabase; that table supports the disconnected legacy clinical schema. The supplied runtime report establishes no Supabase operations.
**Action:** state the capability ("supports the legacy clinical schema") rather than an observed active write; preserve the no-dual-write decision.

## Findings — Nit

| ID | Finding | Source(s) | Scope / action |
|---|---|---|---|
| C-10 | Reject every runtime-role membership unless one is required | ZO-02, IZO-03 | 350–377, 641, 683. Keep attribute/ownership/PUBLIC checks; removes exception branches. |
| C-11 | Give transaction mechanics one normative home | ZO-03, IZO-04 | Keep guarantees above the split; consolidate mechanics below 598 (383–437, 453, 638–644, 682–684). |
| C-12 | Bind `withActor` validation to canonical grammar | CO-05 | 399–405, 643, 684. Reference verified `user_id` grammar explicitly. |
| C-13 | Explain the "third writable copy" | CO-06 | 574–575. Name the intended counterparts or drop the ordinal. |
| C-14 | Wrong-password case needs connection prerequisites | CO-07 | 383–395, 744. State startup-only scope or fresh-authentication requirement. |
| C-15 | Startup also reads host/port | CR-06 | 24 (`src/api/start.js:3–6`). Reword to "authentication and listener settings." |
| C-16 | Calibrate credential claims | CR-07 | 549. JWTs don't inherently bypass RLS; explain the direct-Postgres credential mismatch; drop "most likely to leak." |
| C-17 | State the SQL tradeoff concretely | CR-08 | 534. Transition logic would live in SQL functions instead of backend-controlled transactions. |
| C-18 | Resolve the detached capacity caveat with C-01 | CR-09 | 561. Relocate next to the chosen admission policy or drop the sentence after C-01 is decided. |
| C-19 | Name candidate manual-execution/progress persistence settings and a fallback blocker rule | Stage 9 Nit 1 (IR-1) | 664, 698, 738. Preflight checklist + generator/validator assertion list. |
| C-20 | Add a real-driver `maxUses` verification path | Stage 9 Nit 2 (IR-2) | 389, 640, 683, 701–702, 742. Exact-option assertion vs. pinned version, or one bounded live recycling case; else record as configuration-level evidence in the verification doc. |
| C-21 | Pin placeholder credential constants and the "unconfigured" label channel | Stage 9 Nit 3 (IR-3) | 663, 668, 695. Shared constants for generator/cloud-export; specify summary/meta label and exit behavior. |
| C-22 | State the required shared-static-data driver change for repeated-update tests | Stage 9 Nit 4 (IR-4) | 695, 660. One sentence in task 17 so dedupe tests run against sequential state. |

## Traceability matrix

| Raw finding | Severity | Consolidated |
|---|---|---|
| ZO-01 | Major | C-01 |
| ZO-02 | Nit | C-10 |
| ZO-03 | Nit | C-11 |
| CO-01 | Major | C-03 |
| CO-02 | Major | C-04 |
| CO-03 | Major | C-05 |
| CO-04 | Major | C-06 |
| CO-05 | Nit | C-12 |
| CO-06 | Nit | C-13 |
| CO-07 | Nit | C-14 |
| egm-design-1-1 | Major | C-02 |
| egm-design-1-2 | Major | C-01 |
| egm-design-1-3 | Nit | C-07 |
| egm-structural-1-1 | Major | C-07 |
| egm-style-1-1 | Major | C-08 |
| egm-style-1-2 | Major | C-09 |
| egm-style-1-3 | Nit | C-15 |
| egm-style-1-4 | Nit | C-16 |
| egm-style-1-5 | Nit | C-17 |
| egm-style-1-6 | Nit | C-18 |
| IZO-01 | Major | C-01 |
| IZO-02 | Major | C-02 |
| IZO-03 | Nit | C-10 |
| IZO-04 | Nit | C-11 |
| Stage 9 Nit 1 (IR-1) | Nit | C-19 |
| Stage 9 Nit 2 (IR-2) | Nit | C-20 |
| Stage 9 Nit 3 (IR-3) | Nit | C-21 |
| Stage 9 Nit 4 (IR-4) | Nit | C-22 |

Severity disagreements were resolved toward the higher reported severity: C-07 (design Nit vs. structural Major). The critic stage's raw lists are preserved in `egm_review_sources/critic-*.md`.

## What the review verified as sound

- Zero Blockers across all five stages. The implementation plan was judged executable without independent implementer decisions — the plan's zero-decision burden failed only on four named, bounded items (C-19–C-22).
- Every doc-versus-code claim in the plan's observed-behavior list (lines 606–617) verified against source, including the six-node graph, blanket Cloud header deletion, lossy UTF-8 body decoding, false-as-success readiness, and unsigned/reused-ID tests.
- The credential-backed Crypto v2 signing mechanism matches the approved upstream snapshots and the node's actual field semantics.
- Reuse searches found no existing equivalent for the assertion verifier, replay store, bounded pool, role assertion, or runtime composition — the new modules are not reinventions; existing Bearer comparison, renderer, builders, and readiness hook are correctly reused.

## Standing gates unchanged by this review

1. **Live Cloud signing preflight** — mandatory before implementation; stops the work if credential-backed Crypto v2 + `hmacSecret` credential cannot be verified in the actual instance.
2. **Local Supabase provisioning and verification** — authoritative database target; requires protected configuration and out-of-band role creation by the operator.
3. **Publication approval** — separate human gate after import; no unsigned fallback at any point.
4. Synthetic data only; clinical recommendations remain disabled.

## Integrity notes

- Two reviewer attempts were interrupted mid-run and retried; neither interruption nor its absence of results is hidden. All attempt records are in `review_intake.md`.
- The Stage 9 reviewer narrated read coverage "in prior sessions," inconsistent with a fresh child session. Every substantive claim was cross-checked against named sources and matched independently established facts, so the result was retained with the anomaly recorded in `implementation_readiness_report.md`. A re-run remains available at your request before acceptance.
- This review is independent of the author's section approvals recorded in the target (lines 804–818); those approvals and these findings coexist.

## Next step

Per the Stage 9 terminal gate: conclude the review, resolve findings with the agent, update the document manually, or pause. Resolution applies edits to the target with your approval of each decision; finding C-01 requires a policy choice (internal-only vs. Bearer-gated vs. bounded admission) that cannot be auto-resolved.

## Resolution record (2026-11-08)

At the Stage 9 terminal gate the user selected "Resolve findings with agent". On 2026-11-07 the user supplied an out-of-band resolved document and resolution log (preserved at `egm_review_sources/stage1-review-resolution-log.md`; log records author authorization from the gate replay of Option 1). On 2026-11-08 the primary agent verified the resolved draft and placed it as the project target. The review content above is the immutable **review baseline** (SHA-256 `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`, snapshot preserved byte-exact at `egm_review_sources/target-review-baseline-26e4c735.md`); the resolved draft supersedes the "no finding applied" statement above, which remains true of the reviewed snapshot. The finding IDs below refer to that baseline. The resolved draft is SHA-256 `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2` (822 → 799 content lines, net −22).

**Result:** accepted 22 · contested 0 · escalated 0 · declined 0 · remaining 0. Dispositions per finding are in the resolution log.

### Verification performed by the primary agent

- **Diff:** `egm_review_sources/resolution-diff-git.txt` (git engine): 34 hunks, +41/−64 lines. Every hunk maps to a consolidated disposition; no other edits in the body or the approval record.
- **Marker matrix:** `egm_review_sources/verify-resolution.cjs` — literal string checks per disposition, all present. Verified anchors (resolved-draft line numbers): C-01 → 441, 450, 625; C-02 → 376, 617, 659, 718; C-03 → 193, 651; C-04 → 33, 314; C-05 → 294, 311 (error table), 650; C-06 → 329, 372, 617; C-07 → 478, 487, 519, 545, 551, 567, 792–793 (with C-16 → 525 and C-17 → 510 in shared lines); C-08 → 28, 499; C-09 → 570; C-10 → 360, 372, 617; C-11 → 385, 389, 616, 619; C-12 → 389; C-13 → 551; C-14 → 720; C-15 → 24; C-18 → removed at old line 561 (now 537), folded into 441; C-19 → 245, 640, 674; C-20 → 718; C-21 → 639, 644, 671; C-22 → 671.
- **Removals proven:** baseline held `Rejected by author` ×7 and `Rejected for Stage 1 by author` ×1 (8 attributions); resolved file holds none. `proves who sent the update`, `third writable copy`, `not an HTTP rate limiter`, `already stores patient payloads`, `most likely to leak`, `Add unauthenticated GET /ready` — all absent in the resolved draft.
- **Boundaries verified intact:** in-memory case store with exact-`true` readiness; bounded 10,000-entry non-evicting replay guard; no unsigned fallback; no automatic retries; `verify-full` TLS policy; `pg` as the only new runtime dependency; separate migration/runtime roles; transaction-local actor; fail-closed startup; the preflight still admitted as not yet executed ("has not executed that preflight", line 580); publication as a later separate human gate (646, 701); clinical hold and synthetic-only data preserved.

### Verification notes — residual wording gaps (recorded, not new findings)

1. The log's C-01 row says "Added failure and burst/slow-DB test requirements"; the applied text specifies readiness degradation, stop-state and bearer-order tests (tasks 15–16, failure table) and the full admission policy (441/450/625), but the literal words "burst"/"slow-database" appear nowhere in the test tasks. Whether to add one sentence of probe-burst coverage to task 15 is the user's call.
2. Task 16 does not repeat the `assertion_body_invalid` label; the mapping is normative at 294/311 and covered by task-12 body-invalid tests (650).
3. Task 5 says "validate before acquisition" without restating the actor grammar; the normative grammar statement lives at 389.

### State after resolution

The resolved design carries the review's decisions and remains a design draft: approval of a section is not implementation evidence. Standing gates are unchanged — the live n8n Cloud Crypto v2/credential preflight is mandatory before Stage 1 implementation; local Supabase provisioning (`clinova_runtime`, out-of-band role creation) remains the database gate; publication remains a separate later human approval. No application code, tests, migrations or live-verification results exist yet.

*(2026-11-08 update: both Stage 1 standing gates passed — the live Cloud signing preflight and local Supabase/`clinova_runtime` provisioning are verified; records in `review_intake.md`, section "Stage 1 standing-gate records". Stage 1 implementation is unblocked.)*
