# CLINOVA — Master Rebuild & Engineering Plan
**Version:** 1.0  
**Prepared:** 2026-12-27  
**Primary engineering partner:** Claude Opus  
**Planning / independent review partner:** ChatGPT  
**Project workspace previously reported:** `D:\Clinova`  
**Previously reported branch:** `arena/c724e3ea-clinova`  
**Previously reported Stage 1 commit:** `e9bc684`  
**Status:** Re-baselining plan — do not assume the current checkout still matches historical evidence.

---

## 1. Mission

Re-establish CLINOVA from a clean, auditable project baseline and develop it in small, reviewable stages.

CLINOVA is a safety-first clinical workflow assistant. Its initial purpose is to support controlled clinical-information workflows, not to independently diagnose, prescribe, recommend treatment, or make clinical decisions.

The project must remain safe even when:
- Telegram sends malformed, duplicated, delayed, or adversarial updates.
- n8n retries, exports, imports, or changes node defaults.
- The backend is unavailable or returns unexpected data.
- The database is unavailable, misconfigured, or over-privileged.
- A user attempts to access another user's case.
- Claude or another model proposes an unsafe shortcut.

**Non-negotiable boundary:** clinical recommendations remain disabled. Use synthetic data only. Never use real patient data in development, tests, prompts, screenshots, logs, fixtures, demos, or debugging.

## 2. How to use this plan with Claude Opus

Claude is the primary implementation partner, but it must not be treated as an unquestioned authority.

### Working protocol

1. Start with repository discovery and evidence collection. Do not edit files in the first audit.
2. Read this plan and the existing project documents before proposing changes.
3. Separate observed facts, historical evidence, assumptions, and recommendations.
4. Inspect the actual checkout before relying on historical commit IDs, test counts, branch names, or file paths.
5. Work in one bounded task at a time.
6. Before implementation, write a short task plan listing files to inspect/change, risks, tests, and rollback.
7. Do not silently make architectural or security-policy decisions. Present choices and wait for explicit approval where the plan says approval is required.
8. After implementation, report exact changed files, commands run, exit codes, test counts, skipped tests, limitations, and commit hash.
9. Never claim a test passed unless it was actually run in the current environment and its output was inspected.
10. Keep documentation synchronized with code and evidence.

### Claude's first instruction

> Read this entire master plan. Do not implement anything yet. Perform Phase 0 only: inspect the current repository, identify the actual branch and commit, inventory the architecture and project documents, inspect Git status, identify secrets/configuration risks without printing secret values, and run only safe read-only checks. Compare the current state with the historical evidence in this plan. Return a discrepancy report and a proposed execution sequence. Do not modify files, create migrations, alter credentials, publish workflows, connect production services, or use real patient data. Clinical recommendations must remain disabled.

## 3. Product scope and explicit non-goals

### Initial supported workflow

The previously established Phase 1 architecture was:

`Telegram → n8n transport/workflow → signed actor assertion → CLINOVA safety API/backend → restricted response renderer → Telegram`

The workflow is a transport and orchestration layer. The backend owns validation and safety decisions. n8n must not become an alternate clinical decision engine.

### Out of scope until separately approved

- Clinical recommendations, diagnosis, prescribing, dose selection, or treatment decisions.
- Real patient data or production patient workflows.
- Production-readiness or clinical-validation claims.
- Persistent patient/case storage until its own design, privacy, authorization, retention, and verification gates pass.
- Horizontal scaling until replay protection and shared-state behavior are designed and tested.
- Unreviewed model-generated clinical output sent directly to Telegram.
- Any path that bypasses the safety API or restricted renderer.

## 4. Historical baseline — what previous work reported

The following is historical evidence from prior project work. It is a starting reference, **not proof that the current checkout or cloud services still have this state**.

### 4.1 Repository and environment

- Workspace previously reported as `D:\Clinova`.
- Branch previously reported as `arena/c724e3ea-clinova`.
- Stage 1 commit previously reported as `e9bc684`, pushed and in sync with its origin at the time.
- Local n8n previously reported as version `2.45.7`, Node.js `v24.20.0`, on `localhost:5680`.
- Backend previously listened on `127.0.0.1:3001`.
- Cloudflare Tunnel was used to expose the local backend to n8n Cloud during a reported test.
- The user previously closed the Cloudflare/backend setup after that work; current service state must be checked, not presumed.

### 4.2 Phase 1.5 / Stage 1 — reported accepted on 2026-11-08

Historical report recorded:

| Check | Historical result |
|---|---:|
| Offline test suite | 185/185, 0 failures, 0 skips |
| Explicit live SQL suite | 1/1 |
| PostgreSQL version | 17.11 |
| Operator negative database cases | 15/15 |
| Cloud export hygiene | Passed on clean re-import |
| Stage 1 operator acceptance | Accepted 2026-11-08 |

The historical report described:
- HMAC-SHA256 signed Telegram actor assertions.
- Strict ID and UTF-8 validation, including fatal decoding.
- Timestamp based on the decoder signing clock, with a default 60-second skew bound.
- Constant-time signature comparison.
- A process-local replay guard capped at 10,000 entries, no live eviction, and fail-closed behavior at capacity.
- Mandatory assertion verification before command handling.
- `/health` as DB-free liveness.
- `/ready` as Bearer-authenticated, bounded to two concurrent checks, non-queuing.
- Direct PostgreSQL via `pg`, not the legacy PostgREST adapter.
- A dedicated least-privilege `clinova_runtime` role.
- TLS `verify-full` with CA path validation; disabled TLS only for explicit loopback configuration.
- A bounded private pool, historically default max 5.
- Transaction-local `clinova.actor` context and cleanup.
- Startup refusal unless readiness is exactly true.
- Shutdown draining and signal handling.
- An inactive, unpinned seven-node n8n workflow.

### 4.3 Historical n8n workflow

Reported canonical node sequence:

1. Telegram Trigger
2. Decode Incoming Update
3. Private Authorized Message?
4. Sign Actor Assertion
5. Call Phase 1 Safety API
6. Render Restricted Status
7. Send Phase 1 Safety Hold

Reported safeguards:
- Crypto v2 signer using a crypto credential reference.
- Five `X-Clinova-Actor-*` assertion headers.
- Bearer authentication supplied by a Header Auth credential.
- Automatic retry disabled (`retryOnFail: false`).
- 35-second HTTP timeout.
- Signer failure stops the workflow.
- Success/error/manual/progress persistence disabled.
- Empty pinned data.
- Export placeholders contain references only (`{ id, name }`), never credential values.
- Cloud builder/exporter does not write secrets or overwrite outputs.

The accepted clean-import export was historically named `cloud-normal-export-v2.json`. Historical artifact hashes are recorded in the old verification report; verify them against the actual files before relying on them.

### 4.4 What Stage 1 explicitly did NOT deliver

- Case schema, case repository, or persistence cutover.
- Case-table RLS.
- Durable audit store.
- Retention/deletion workflow.
- Durable replay protection across process restarts or multiple instances.
- Clinical validation.
- Production readiness.
- Verified linked-cloud Supabase configuration.
- Real patient data handling.

The replay guard was process-local. A restart could reset replay state. Do not describe Stage 1 as persistent case storage or production-ready.

### 4.5 Historical test evidence limitations

The historical report said:
- Offline tests covered assertion bytes/HMAC, tampering, replay capacity/atomicity, protected DB config, fake-pool behavior, composed runtime, HTTP/renderer regressions, Cloud export structure, and TLS negotiation fixtures.
- TLS fixtures did not authenticate to PostgreSQL or execute SQL.
- The explicit live SQL suite did exercise a disposable local PostgreSQL 17.11 instance.
- Cloud publication and Telegram delivery were operator-reported; the assistant had limited local corroboration but did not independently observe end-to-end Telegram delivery.

Re-run current tests before treating any historical count as current.

## 5. Architecture principles

### 5.1 Trust boundaries

- Telegram is untrusted input.
- n8n is an orchestrator, not a source of authorization truth.
- The signed actor assertion binds the workflow-asserted actor/message identity; it does not prove the real-world identity of the sender beyond the trusted workflow and credential boundary.
- The backend validates the assertion before command handling.
- The renderer emits only an explicitly allowed response schema.
- Database permissions and RLS enforce isolation independently of application checks.
- Secrets must never appear in source control, exports, prompts, logs, test output, or generated reports.

### 5.2 Fail-closed behavior

When required validation, signing, authorization, readiness, database access, or response rendering fails:
- Do not proceed with a clinical workflow.
- Do not silently fall back to unsigned requests.
- Do not treat `false`, missing, malformed, or unknown readiness values as success.
- Do not retry signed mutations automatically unless a future idempotency design explicitly authorizes it.
- Return only the approved restricted status/error shape.
- Avoid exposing secrets, signatures, raw payloads, detailed internal reasons, or patient-like content.

### 5.3 Data minimization

- Synthetic fixtures only.
- No patient names, identifiers, notes, records, screenshots, or real clinical content.
- Logs should contain bounded technical event codes and correlation identifiers only where approved.
- Never log authorization headers, HMAC values, secret material, raw request bodies, or confirmation tokens.

## 6. Rebuild roadmap and gates

The roadmap is intentionally gated. Do not skip ahead because a later phase looks easy.

### Phase 0 — Re-discovery and clean baseline

**Goal:** determine what exists now.

Tasks:
- Confirm repository root, branch, HEAD, remotes, and working-tree state.
- Inventory source, tests, scripts, migrations, n8n workflow builders, generated exports, documentation, and review artifacts.
- Identify runtime versions and package-manager/lockfile state.
- Inspect `.gitignore` and scan tracked files for accidental secrets without printing values.
- Map entry points and the Telegram → n8n → backend → renderer → Telegram path.
- Identify active local processes and exposed tunnels without starting or publishing anything.
- Run safe read-only checks first; then propose the smallest relevant test set.
- Compare actual state with §4 and list every discrepancy.
- Preserve current work; do not reset, clean, rebase, or overwrite files.

**Exit criteria:**
- Repository map and architecture diagram.
- Current-state inventory with verified commit and branch.
- Historical-versus-current discrepancy report.
- Risk register and proposed next sequence.
- No source changes.

**Gate:** user reviews and approves the baseline.

### Phase 1 — Requirements and safety contract

**Goal:** write down what CLINOVA is allowed to do before building.

Tasks:
- Define the exact initial commands and response types.
- Define allowed Telegram users/actors and authorization boundaries.
- Define the safety API contract and restricted renderer schema.
- Define closed error/status vocabulary and privacy rules.
- Define prohibited clinical behavior and forbidden data.
- Define timeout, retry, replay, and failure semantics.
- Define what is explicitly not implemented.

**Exit criteria:**
- Approved product scope.
- Threat model and trust-boundary diagram.
- API/request/response contract.
- Safety acceptance checklist.
- Synthetic test-data policy.

**Gate:** explicit user approval. Clinical recommendations remain disabled.

### Phase 2 — Review the existing Phase 1.5 / Stage 1 foundation

**Goal:** establish whether the historical foundation is intact and whether its design is still internally consistent.

Tasks:
- Inspect the actor assertion implementation and tests.
- Inspect the replay guard and document its process-local limitation.
- Inspect `/health` and `/ready`, Bearer authentication, admission limits, and failure behavior.
- Inspect PostgreSQL configuration, role checks, TLS, pool limits, actor context cleanup, startup, and shutdown.
- Inspect the n8n workflow builder, canonical workflow artifact, credential references, export normalization, and cloud-import checklist.
- Verify current docs against code; identify stale README statements.
- Review the design resolution log and all remaining review findings.

**Required historical design review: C-01 and C-02**
- **C-01:** `/ready` must be protected before DB work. The resolution log records Bearer-gated readiness plus a non-queuing per-process cap of two concurrent checks; excess requests fail generically before pool acquisition. `/health` remains DB-free.
- **C-02:** effective application-object privileges must be checked, including direct grants, `PUBLIC`, and membership-reachable authority. The resolution log records a narrow effective-privilege policy and negative-test requirements. No automatic grant/revoke; provisioning changes remain operator decisions.

The resolution log states 22/22 consolidated design findings were addressed in the design draft. This is a document-resolution result, not proof that the current implementation matches it.

**Exit criteria:**
- Code/design traceability matrix.
- Current test results.
- C-01/C-02 consistency review against actual code and docs.
- Any divergence is recorded and resolved before implementation work.
- No unsupported production-readiness claim.

**Gate:** approve the Stage 1 baseline or define corrective work.

### Phase 3 — n8n Cloud preflight (mandatory before implementation that depends on Cloud signing)

**Goal:** verify required capabilities in the actual n8n Cloud instance before changing or deploying the workflow.

Required checks:
- Confirm the actual Crypto node version is v2.
- Confirm a supported crypto credential can be created/selected and securely holds `hmacSecret`.
- Confirm the signer can use that credential reference without embedding the secret in workflow JSON.
- Confirm the expected HMAC-SHA256/hex/non-binary behavior and effective defaults.
- Confirm signer failure stops execution.
- Confirm no automatic retry for signed HTTP mutations.
- Confirm the required Header Auth credential can be referenced without exposing its value.
- Confirm export/import behavior and that the workflow can be imported into a clean canvas without suffixed duplicate node names.
- Confirm execution/progress/pin-data retention settings required by the design.
- Record screenshots or sanitized evidence where useful; never capture credential values.

**Hard stop:** if Crypto v2 or the credential-backed `hmacSecret` mechanism cannot be verified in the real instance, stop. Do not implement an unsigned fallback, paste secrets into code, or pretend the preflight passed.

**Exit criteria:** dated checklist with pass/fail evidence for every item.

**Gate:** explicit preflight pass before Cloud-dependent implementation.

### Phase 4 — Local Supabase/PostgreSQL foundation verification

**Goal:** prove the database target and runtime role are correctly provisioned before database integration tests.

Tasks:
- Use a disposable/local environment first.
- Confirm PostgreSQL version and connection path.
- Provision `clinova_runtime` out-of-band with a dedicated least-privilege login.
- Verify role attributes, empty membership, ownership restrictions, schema privileges, relation/column/sequence privileges, and `PUBLIC` grants.
- Keep protected configuration discrete; do not accept a Supabase URL, JWT, API key, management key, or pharmacist credential as the direct PostgreSQL runtime password.
- Verify TLS `verify-full` and CA validation; allow disabled TLS only for explicit loopback development.
- Verify bounded pool and timeout behavior.
- Verify transaction-local actor context is cleared after commit, rollback, and SQL error.
- Verify readiness fails on unexpected privileges and on missing required privileges.
- Do not apply production migrations or alter a linked cloud database during this phase.

**Important historical note:** Stage 1's readiness checks excluded several Supabase-internal schemas from relation/sequence/CREATE checks, while schema ownership was checked broadly. The old report records this as a limitation/follow-up. Any later grants or persistence work must explicitly revisit that boundary; do not silently widen exclusions.

**Exit criteria:**
- Disposable database verification report.
- Role/privilege matrix.
- Positive and negative test evidence.
- No secrets in logs or repository.

**Gate:** approve database foundation before persistence design/implementation.

### Phase 5 — Case persistence design (separate approval stage)

**Goal:** design durable case state without weakening the existing safety boundary.

Historical Stage 2 drafts identified gaps to solve:
- Case state spread across multiple in-memory structures.
- No durable ordered message log or message-ownership record.
- Plaintext in-memory confirmation tokens.
- Process-local replay receipts.
- Concurrency control based on object identity/single-process assumptions.
- No case ownership/RLS policy.
- Expiry dependent on application clock and access behavior.
- Coarse failure taxonomy.
- No durable audit or retention mechanism.

A later design draft proposed:
- `case_store` schema.
- `cases`, `case_messages`, `case_events`, `case_audit`, and `retention_runs`.
- Dedicated `clinova_case_owner`, `clinova_runtime`, and `clinova_purge` roles.
- Forced RLS and actor-scoped policies.
- Exact expected-privilege matrix checked by readiness.
- Transaction-local actor context.
- Parameterized repository operations.
- Durable event receipts and optimistic revision checks.
- Hashed confirmation-token storage.
- Append-only audit and explicit retention.

These are design proposals, not approved implementation facts. Claude must locate and review the latest authoritative Stage 2 design and its review status. Do not copy a draft directly into migrations.

**Mandatory design rules:**
- Define the exact expected privilege matrix. No permissive “any privilege is okay” readiness check.
- Readiness fails for missing expected grants and unexpected grants.
- RLS must be enabled and forced on every case table.
- Runtime cannot become a member of owner/purge/platform roles.
- Runtime must not receive broad DELETE/TRUNCATE or audit-read privileges.
- Case ownership, event idempotency, transaction atomicity, optimistic concurrency, expiry, and retention must be specified.
- The clinical PostgREST path remains separate; do not reuse it for direct-Postgres case persistence.
- Every new stored field must have a purpose, access rule, and retention rule.
- No clinical recommendations are enabled by persistence work.

**Exit criteria:**
- Complete reviewed design.
- Threat model and data-flow.
- Schema and privilege matrix.
- Transaction and replay lifecycle.
- Audit/retention/deletion specification.
- Migration and rollback strategy.
- Test matrix and operational runbook.

**Gate:** explicit design approval before any migration or repository implementation.

### Phase 6 — Incremental implementation

Implement only the approved design, in small slices:
1. Schema and role/migration scaffolding in a disposable database.
2. RLS and exact grants.
3. Repository operations and transaction boundaries.
4. Durable idempotency/replay receipts.
5. Confirmation-token lifecycle.
6. Audit and retention.
7. Service integration.
8. n8n integration only after the Cloud preflight and backend contracts pass.

For every slice:
- Add tests first or alongside implementation.
- Include negative/abuse cases.
- Run focused tests, then the full suite.
- Inspect generated SQL and actual catalog state.
- Update docs and evidence.
- Stop on any unexplained failure.

### Phase 7 — Integration and end-to-end verification

Test using synthetic data only:
- Telegram update decoding and authorization.
- Actor assertion creation and backend verification.
- Tampered signature, wrong actor, duplicate headers, malformed UTF-8, stale timestamp, replay, and capacity exhaustion.
- Backend unavailable, DB unavailable, timeout, and readiness failure.
- Renderer allowlist and forbidden-field rejection.
- Duplicate Telegram delivery and retry behavior.
- Cross-actor case isolation.
- Concurrent updates and stale revisions.
- Confirmation token replay/expiry.
- Retention and audit behavior.
- Clean n8n export/import and credential-reference hygiene.
- Telegram delivery observed end-to-end, if the operator explicitly runs the live test.

No live clinical workflow. No real patient data.

### Phase 8 — Operational readiness review (not a production approval)

Before any broader use:
- Review secrets, access controls, backups, retention, deletion, monitoring, incident response, and restore procedures.
- Confirm no public tunnel or backend is left running unnecessarily.
- Confirm no secrets in Git history, exports, logs, or artifacts.
- Confirm database privilege checks and RLS.
- Confirm known limitations and failure modes are documented.
- Conduct independent security review.
- Keep clinical functionality disabled until a separate clinical governance, validation, and authorization process exists.

Passing engineering tests does not establish clinical validity or production readiness.

## 7. Test and evidence standards

Every test report must include:
- Exact commit hash and branch.
- Runtime and database versions.
- Exact command.
- Exit code.
- Passed / failed / skipped counts.
- Whether tests were mocked, in-memory, containerized, or live.
- Any environment prerequisites.
- Sanitized relevant output.
- What the test does not prove.

Evidence hierarchy:
1. Current reproducible test run with captured output.
2. Current observed behavior in the target environment.
3. Source-code inspection.
4. Historical verification report.
5. Assumption or operator recollection.

Never convert a historical report into a claim about the current environment without re-verification.

## 8. Security and privacy rules

Absolute prohibitions:
- No real patient data.
- No clinical recommendations or treatment decisions.
- No raw model output sent directly to Telegram.
- No unsigned fallback.
- No secret values in code, Git, workflow exports, logs, prompts, or screenshots.
- No broad database privileges to “make tests pass.”
- No automatic migration, grant, revoke, reset, or production operation without explicit approval.
- No public tunnel left active when not required.
- No claiming production readiness or clinical validation from software tests alone.

Secrets must be supplied through the relevant secret/credential manager. If a secret was exposed, treat it as compromised and rotate it; do not copy it into reports.

## 9. Decision and change control

Claude must ask before:
- Changing the product scope or safety boundary.
- Enabling any clinical recommendation capability.
- Introducing or using real patient data.
- Choosing a policy where multiple security designs are possible.
- Applying migrations or changing database grants/roles.
- Publishing or activating an n8n workflow.
- Creating or exposing a public tunnel.
- Changing authentication, replay, retention, or audit guarantees.
- Deleting, resetting, rebasing, or overwriting existing work.

Every approved decision should be recorded in `docs/decisions/` with:
- Context.
- Options considered.
- Chosen option and rationale.
- Security/privacy impact.
- Rejected alternatives.
- Approval date.
- Tests/evidence affected.

## 10. Suggested repository documentation layout

Adapt to the actual repository; do not reorganize it blindly.

```text
docs/
  project/
    MASTER_REBUILD_PLAN.md
    CURRENT_STATE.md
    ARCHITECTURE.md
    THREAT_MODEL.md
    SAFETY_BOUNDARY.md
    DATA_HANDLING.md
    TEST_STRATEGY.md
    OPERATIONS_RUNBOOK.md
    EVIDENCE_INDEX.md
  decisions/
  designs/
  verification/
  runbooks/
```

Keep the master plan stable. Put evolving findings in `CURRENT_STATE.md`, decisions in `decisions/`, designs in `designs/`, and observed test results in `verification/`.

## 11. Immediate next actions

The next work session must do only the following:

1. Open the actual `D:\Clinova` repository.
2. Run `git status --short --branch`, `git rev-parse HEAD`, and inspect remotes without changing anything.
3. Inventory the repository and identify the current authoritative Stage 1 and Stage 2 documents.
4. Inspect the latest Stage 1 verification record, C-01/C-02 resolution log, consolidated review report, and Stage 2 design/review artifacts.
5. Map the current code to the architecture in this plan.
6. Run no destructive commands and make no edits.
7. Produce `CURRENT_STATE.md` and a discrepancy report only after user approval of the Phase 0 findings.

**Do not start implementation during this first session.** The n8n Cloud preflight is a mandatory gate before Cloud-dependent implementation. The database provisioning/verification gate must pass before database integration work.

## 12. Current known status and uncertainty

| Item | Last historically reported state | Current status |
|---|---|---|
| Stage 1 foundation | Operator accepted 2026-11-08 | Must re-audit |
| Offline tests | 185/185 | Must rerun |
| Live PostgreSQL tests | 1/1 on PostgreSQL 17.11 | Must rerun |
| Operator DB negatives | 15/15 | Must rerun if relevant |
| C-01/C-02 | Design resolutions recorded | Recheck against current code/docs |
| n8n Cloud Crypto v2 + `hmacSecret` | Mandatory preflight requirement | Must verify in actual Cloud instance |
| Local Supabase/PostgreSQL | Local Stage 1 verification reported | Must verify current environment |
| Stage 2 persistence | Design drafts exist; implementation not established | Design review/approval required |
| Cloud publication / Telegram delivery | Operator-reported with limited corroboration | Do not assume current |
| Clinical recommendations | Disabled | MUST REMAIN DISABLED |
| Patient data | Synthetic only | MUST REMAIN SYNTHETIC ONLY |

---

## Appendix A — Historical documents to locate and reconcile

The previous project history referenced these files or artifacts. Their current presence and authority must be verified:

- `docs/phase1.5-stage1-verification.md`
- `docs/phase1.5-stage1-runbook.md`
- `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`
- `stage1-review-resolution-log.md`
- `consolidated_review_report.md`
- `implementation_readiness_report.md`
- Latest Stage 2 design draft and its review reports
- Canonical n8n workflow builder/exporter and clean-import artifact
- Existing `README.md` (historically reported to contain stale unverified wording)

Do not treat similarly named drafts as authoritative until their hashes, dates, approval status, and relationship to the current branch are established.

## Appendix B — First-session response format for Claude

Claude's Phase 0 report should use this structure:

1. **Repository identity:** path, branch, HEAD, remotes, working-tree status.
2. **Runtime inventory:** Node, package manager, n8n, PostgreSQL/Supabase versions where observable.
3. **Architecture map:** actual files and request flow.
4. **Document inventory:** authoritative, historical, draft, missing, stale.
5. **Security review:** secret exposure risks (names/locations only; never values), auth boundaries, logging, data handling.
6. **Test inventory:** available commands and what each test class proves.
7. **Historical discrepancy table:** expected versus observed, with evidence.
8. **Blockers and decisions:** only concrete items; do not invent issues.
9. **Recommended sequence:** bounded tasks with gates.
10. **Explicit statement:** no files changed and no implementation started.
