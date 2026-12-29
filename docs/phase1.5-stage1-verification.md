# Phase 1.5 / Stage 1 verification record

**As of 2026-11-08: Stage 1 accepted by the operator.** Local gates were assistant-verified; Cloud hygiene was assistant-inspected on a clean re-import; live publication and Telegram delivery are operator-reported with limited local corroboration. Synthetic data only; clinical recommendations disabled. Work was uncommitted when this record was written and was later committed as `e9bc684`. This is a connection/signing foundation, not persistent case storage or a production release.

References: [design](designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md), [runbook](phase1.5-stage1-runbook.md), [historical Phase 1 runtime evidence](../n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md). Prior unsigned tests are not Stage 1 signing/Postgres evidence.

## Acceptance gates

| Gate | Current evidence / blocker |
|---|---|
| Offline test/build verification | Clean install succeeded; final post-shutdown-fix suite passed **185/185**, with no failures/skips. Syntax, snippet/harness, generator/validator and exact artifact parity checks passed; scoped inspection/preservation evidence and limitations are below. |
| Actual local runtime-role SQL | Executed by the operator; the third run passed **1/1, exit 0** on local PostgreSQL `17.11` (`server_version_num=170011`), covering role policy, transaction-local actor clearing, timeouts, saturation, DDL/TEMP/relation denial, recycling and a composed signed exchange. Two earlier runs failed on setup, not privileges; all attempts and qualifications are recorded below. |
| Operator-controlled DB negatives | Wrong password, revoked effective USAGE, over-privileged role, privileged membership and stopped database: **Pass — 15/15, exit 0** on the disposable local stack. Startup refusal and post-start authenticated `/ready` plus signed-request 503s observed; baseline restored after every case. |
| Live Cloud deployment hygiene | **Pass on the clean re-import** (`cloud-normal-export-v2.json`, SHA-256 `a67d47d2…`). Seven unsuffixed nodes, reference-only credentials, the five assertion headers, empty pins, success/error/manual persistence disabled, and effective HMAC-SHA256/hex, stop-on-error and progress-off defaults. The earlier suffixed export was rejected and is retained only as a superseded artifact. |
| Signed Cloud → backend → Telegram | **Operator-confirmed.** The operator published this version and reports the expected synthetic round trip. Assistant independently observed at 21:48 a local listener on `127.0.0.1:3001` (`/health` 200, `/ready` 401 without Bearer) and a running `cloudflared` process. Cloud publication, tunnel telemetry, signature verification and Telegram delivery were not observable here. |
| Linked-cloud Supabase | Blocked by missing protected management access; outside this local foundation verification. |
| Persistence / durable replay / clinical readiness | Not implemented and not implied by any foundation pass. |

## Environment and provenance

- Workspace: `D:/Clinova`, Windows, Node `v24.20.0`, npm `11.19.0`; supported project minimum remains Node 20. Node 20 execution has not been separately observed.
- Installed runtime dependency: exact `pg@8.23.1`; lockfile updated through npm. No ORM, dotenv, Redis, n8n runtime package or new test framework added.
- `opencode --version` returned `opencode v2.2.5`; no tooling upgrade or configuration edit was performed during implementation/verification.
- Supabase CLI `3.0.0`: operator-reported. Checked-in local configuration: PostgreSQL major 17, direct port 54322, pooler disabled. **Observed during live verification:** container client `psql (17.11)` and `postgres_server_version_num=170011`. This measures the local disposable stack only.
- n8n Cloud `2.45.7`: operator-reported, not assistant-observed authenticated deployment verification.
- Design implementation was authorized after the review-resolution and pre-implementation gates. The authoritative design remains unchanged; resolution checks are not a new independent code review. Existing EGM reports remain historical, including the previously recorded Stage 9 read-provenance anomaly.

## Observed offline checks

| Command / identifiers | Expected → observed | Scope |
|---|---|---|
| Pre-change `npm ci`; `npm test` | Install succeeds; 131/131 baseline tests pass | Starting state, **before** Stage 1 runtime changes |
| Post-change `npm ci` | Exit 0; 16 packages added, 17 audited, zero vulnerabilities reported by npm | Clean lockfile installation, before the final code-only shutdown repair |
| `npm ls --omit=dev` | Exit 0; only direct runtime dependency is `pg@8.23.1` | Development dependencies remain separate |
| Final `npm test` **after** the shutdown repair | **185/185 pass**, 0 failures, 0 skipped, 0 cancelled | All offline suites; the explicit `postgres-live.mjs` suite is not discovered/run |
| Earlier focused assertion/configuration/pool run | 25/25 pass | `ASSERT-01..08`, `DB-CONFIG-01..05`, `PG-01..12`; independent synthetic signing and fake-pool/role failure injection, also included in the final full pass |
| Earlier focused runtime/Cloud/Phase 1/HTTP run | 71/71 pass | Signed local HTTP/domain regressions and generated Cloud/graph/CLI tests; subsequent strengthened runtime regression is covered below |
| `node --test tests/database/postgres-tls.test.js` | 8/8 pass, also included in the final full pass | Actual `pg` SSL negotiation/TLS path against a synthetic loopback endpoint |
| `node --test tests/api-runtime.test.js` after the repair | 8/8 pass | Includes retained signal listeners during draining; also included in the final full pass |
| `node --check` on 18 implementation/test/fixture modules and all six `n8n/build/*.mjs` scripts | **24/24 compile** | Includes explicit live-suite syntax, not its execution; Code-node bodies are checked separately by wrapping |
| From `n8n/build`: `node wrapcheck.mjs`; `node harness.mjs` | **43** snippets compile; **28/28** harness cases pass | JavaScript/snippet checks, not live n8n Crypto execution |
| From `n8n/build`: `node generator.mjs`; `node validate-workflow.mjs` | Seven-node inactive artifact generated; `workflow-security-validation PASS` | Only canonical artifact regenerated; no downloaded/instance-specific export rewritten |
| Exact comparison with `JSON.stringify(createWorkflow(), null, 2)` plus terminal LF; pre/post regeneration SHA-256 comparison | Both **true**; canonical bytes unchanged by the final regeneration | In addition to fresh-temporary-build parity in `P1-25` |
| Ordinary `git diff --check` | Exit 0; no whitespace diagnostics | Uses the repository's normal Windows line-ending handling |

An initial duplicate-header test returned HTTP 400 because its raw test request omitted required Host/body framing; the fixture was corrected and the signed HTTP suite subsequently passed. This is a recorded test-fixture repair, not a passed initial attempt.

The strengthened `RUNTIME-07` initially failed: one-shot signal handlers were removed during draining. `src/api/start.js` now retains both `.on` handlers and the single `stopping`-guarded cleanup path. The focused 8/8 and final 185/185 passes occurred **after** that repair. This is an injected `EventEmitter`/listener-count regression, not an actual OS signal-delivery campaign.

An exploratory `git -c core.autocrlf=false diff --check` exited 2; its diagnostics were verified to be trailing CR characters only. The ordinary required `git diff --check` passed. No unrelated files or line endings were rewritten to suppress that exploratory result.

TLS positives reached PostgreSQL startup bytes only after trusted matching DNS/IP verification; the fixture then deliberately refused authentication. Unknown CA, expired certificate, DNS/IP mismatch and server TLS refusal failed without plaintext/unverified retry. **No successful DB login, SQL, role enforcement or readiness is established by these TLS tests.** Test certificates/keys are deliberately public and must never be deployment material.

Fake catalog rows test the runtime's decision on authority results, not PostgreSQL ACL enforcement. Cloud tests simulate HMAC and execute snippets as JavaScript; they do not run n8n Crypto. CLI tests use synthetic exports and preserve their inputs. These distinctions also apply after a full offline pass.

### Scoped secret-handling and change inspection

- Explicit implementation-file inspection and existing assertion/HTTP/runtime/Cloud tests found no deployment credential values or signed execution payloads in the implemented source/artifact. Required secrets in `.env.example` remain blank. Signing/TLS fixtures are explicitly public, synthetic and unsuitable for deployment.
- The canonical graph's credentials are references/placeholders only; exact generator parity, empty pins, inactive state, disabled persistence, signer stop behavior and no automatic signed HTTP retry passed. Negative response/log-marker checks passed. This does not inspect live n8n retention or upstream proxy/process logs.
- Database source inspection confirms verified remote TLS, bound transaction-local actor setup, a private pool and fixed diagnostic codes; the actual TLS tests supplement, but do not replace, live SQL checks.
- A path-only inventory check found all **42** planned implementation files: 25 tracked differences and 17 untracked files. No source/test/build/Supabase path outside that inventory was changed or added. The only tracked difference outside it is the **pre-existing `.gitignore` edit**. Existing planning/review/graph artifacts are not new Stage 1 implementation files.
- No unrestricted repository-wide secret scan or new independent code review is claimed. The reviewer-only code-search tool returned `reviewer_required` in the parent session and was **not** counted as a completed content scan. Inspection used known file reads and existing boundary/graph tests; protected environment files and downloaded workflow contents were not opened for this verification.

## Operator reports and earlier local probe

The operator reported Cloud Crypto v2 and `crypto.hmacSecret` availability, Code-node crypto/HMAC capability, credential-backed HMAC success, and support for disabling both manual-execution and progress persistence. Both settings were therefore written into the generator. This is reported capability, not an observed seven-node deployment run. No authenticated Cloud execution identifier or independently observed export/teardown result has been supplied for this implementation.

The operator reported provisioning `clinova_runtime` on the local Supabase stack, revoking `PUBLIC TEMPORARY` there and setting its password interactively. An earlier read-only probe ([SQL source](../egm_review_sources/gate-local-db-verification.sql)) observed:

- `LOGIN=true`; inheritance, superuser, createdb, createrole, replication and bypass-RLS flags false.
- Direct membership count zero; effective database CONNECT and public-schema USAGE true; TEMPORARY and public-schema CREATE false.
- A password hash was present; neither the password nor hash was returned.

**Qualification of earlier gate wording:** the probe label `schema_owner` actually tests whether a schema is **named** `clinova_runtime`; it does not test schema ownership. Do not count it as ownership evidence. That probe also does not establish successful runtime-password login, all-schema relation/sequence grants, real transaction cleanup, recycling or composed-runtime SQL behavior. Normal Cloud export neutrality and probe teardown were likewise not individually reported. The explicit suite and operator checks must close these gaps; this record does not silently promote them to passes.

## Explicit local and Cloud acceptance results

| Check | Expected | Observed |
|---|---|---|
| `npm run test:postgres` with protected local config | Runtime-role policy true; actual server version; actor cleared on same connection after commit/rollback/SQL error; bounded timeouts/saturation recover; DDL/TEMP/DML/TRUNCATE denied | **Pass after fixture setup — 1/1, exit 0.** `runtime_role_policy_verified`; `postgres_server_version_num=170011`; all actor, timeout, saturation and denial checks passed, including relation DML/`TRUNCATE`. |
| Five read-only exchanges, `maxUses: 3`, `max: 1` | Exactly two `connect` events and distinct connections; failure is a blocker | **Pass.** The recycling assertion succeeded inside the passing run. |
| Local composed safety runtime | Synthetic signed create/status pass against real foundation; no external provider request | **Pass.** `local_sql_cleanup_recycling_and_signed_runtime_verified`; cases and replay remained process-local. |
| Operator DB negatives | Startup refusal; applicable post-start authenticated readiness/signed request 503; baseline restored between cases | **Pass — 15/15, exit 0.** See the negative-case section below. |
| Cloud normal export, credential selection, retention and teardown | Reference-only credentials; no saved/pinned signed payloads; required settings honored | **Pass for the clean export** (see Cloud export inspection below). Preflight teardown was not individually reported. |
| Signed Cloud private-message success and failures | Structured backend status **and** restricted Telegram reply; invalid paths never produce case success | **Success path operator-reported** (see Reported live delivery below). No evidence is recorded for the Cloud failure paths. |

Invoking `test:postgres` without configuration is specified to fail, not skip; that failure would not be a database verification pass. Do not supply passwords, tokens, signatures, full headers, message text or raw execution exports in evidence. Use fixed check names, boolean outcomes, counts, status classes, safe versions and sanitized execution identifiers only.

### Live local SQL attempt (2026-11-08)

Three operator runs were needed. Only the third is a passing result; the first two are recorded so they are not mistaken for evidence.

**Attempt 1 — fixture missing.** The operator ran `npm run test:postgres` in a protected terminal against the approved local stack, supplying the runtime-role password at a hidden prompt. Observed: exit code `1`, `tests 1`, `pass 0`, `fail 1`, diagnostic `postgres_server_version_num=170011`, fixed code `postgres_live_existing_application_relation_required`.

| Check reached | Observed |
|---|---|
| Protected local configuration and loopback restriction | Accepted |
| Runtime-role authority policy (`LOGIN`, no inheritance/superuser/BYPASSRLS/DDL/TEMP/ownership/relation or sequence privileges, empty membership) | `runtime_role_policy_verified` |
| Server version diagnostic | `170011` |
| Same-connection actor `111`, cleared after confirmed commit | Passed before the failure |
| Actor `222`, cleared after rollback | Passed before the failure |
| Real SQL error (`22012`) cleanup and subsequent use | Passed before the failure |
| Server statement timeout (`57014`), bounded local timeout and recovery | Passed before the failure |
| Saturation failure and recovery with the only connection held | Passed before the failure |
| Denied `CREATE TABLE` and `CREATE TEMP TABLE` | Passed before the failure |
| Relation DML/`TRUNCATE` denial | **Not executed** — the fixture found no `public` table relation to target |

**Attempt 2 — configuration missing.** After the operator created `public.clinova_stage1_denial_probe` with owner access and confirmed `has_table_privilege('clinova_runtime', ..., 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')` returned `false`, the probe was dropped before rerunning. The rerun failed in **1.46 ms** with `postgres_live_protected_local_configuration_required` and made no database connection; `tests 1`, `pass 0`, `fail 1`, exit code 1. That code is emitted when configuration parsing or the loopback restriction fails, so no privilege or protocol conclusion follows.

**Attempt 3 — pass.** With the non-secret settings reconfirmed, the probe recreated and verified unprivileged, and a rotated runtime password entered at the hidden prompt, the suite completed: `tests 1`, `pass 1`, `fail 0`, `skipped 0`, **exit code 0**, diagnostics `runtime_role_policy_verified`, `postgres_server_version_num=170011` and `local_sql_cleanup_recycling_and_signed_runtime_verified; cases and replay remain process-local`.

This establishes actual local enforcement for the runtime foundation: role attributes and empty membership, same-connection transaction-local actor set/clear after commit, rollback and a real SQL error, server and local timeout recovery, saturation recovery, denied DDL/`TEMP`/relation DML/`TRUNCATE`, recycling at exactly two connections under `maxUses: 3` and `max: 1`, and a composed signed runtime create/status exchange. It does **not** establish case persistence, case-table RLS, audit behavior, restart recovery or any Cloud behavior.

**Fixture handling:** the probe table was synthetic, created by owner access outside the runtime role's configuration, granted to no runtime role, and dropped after the passing run. It is not the case schema and authorizes no clinical migration.

**Credential incident:** during these attempts the operator pasted a runtime password into the chat. It was not used by the assistant and was not recorded here; the operator rotated it before the passing run. The passing run used the rotated value. Any deployment reuse of the disclosed value is prohibited.

Operator-observed database version: `psql (17.11)` from the local container, consistent with `postgres_server_version_num=170011`. This is the local stack only; it is not a remote or linked-cloud measurement.

### Operator negative database cases (2026-11-08)

The operator ran a dedicated negative-case script on the same disposable local stack with the rotated runtime password entered at a hidden prompt. Observed: **15/15 checks passed, exit code 0**, `failed=0`.

| Case | Checks | Observed |
|---|---|---|
| Baseline | Readiness; authenticated `/ready`; signed command | PASS ×2 |
| Revoked schema `USAGE` | `/ready` 503; signed request 503; restoration | PASS ×3 |
| Over-privileged role (`CREATEDB`) | `/ready` 503; signed request 503; restoration | PASS ×3 |
| Privileged role membership (`pg_monitor`) | `/ready` 503; signed request 503; restoration | PASS ×3 |
| Wrong password | Startup refused; no listener created | PASS |
| Stopped database | Readiness false; startup refused; container restarted | PASS ×3 |

Privileged setup used the container's `postgres` superuser; the runtime under test received only `clinova_runtime` configuration. The script restored `USAGE`, `NOCREATEDB`, removed membership and restarted the container in a `finally` block. The final `DROP TABLE` on the earlier denial probe reported only that it was already absent. Baseline readiness and signed access were rechecked after each restoration.

This closes the operator-negative gate for the local disposable stack. It does not authorize privilege changes elsewhere and does not verify Cloud behavior.

### Runtime probe refinement

After the first live runs, the catalog probe in `src/db/postgres.js` was refined to use `CASE WHEN c.relkind = 'S'` for sequence privileges and to exclude Supabase-internal schemas (`auth`, `storage`, `vault`, `extensions`, `graphql`, `graphql_public`, `realtime`, `_realtime`, `supabase_functions`, `pgbouncer`) from `app_schemas`. The 15/15 negative run above used this current probe: baseline readiness returned true and revoked `USAGE`, `CREATEDB` and `pg_monitor` each turned it false while the server stayed up. No live SQL run after this refinement is recorded here; the changed surface is the readiness query, which the negative run exercised live. Offline tests pass on the current source.

**Residual scope:** relations, sequences, functions and `CREATE` authority in the excluded Supabase-internal schemas are no longer inspected; schema **ownership** is still inspected in all schemas. Stage 1 grants no authority there, but a later stage that permits any such grant must either extend the probe or document the exception explicitly.

## Cloud export inspection (2026-11-08)

Two normal exports were inspected locally; no credential value was opened or printed. The first was rejected; the second is the accepted evidence.

### Superseded export

`n8n/cloud-normal-export.json` and `n8n/cloud-stage-import.json` are byte-identical: SHA-256 `cee5863a9f9ec7ca9ec079fcddc4a3eb83d22ae39a7b5179aa5621ec8b034622`, 18,561 bytes, workflow `cloud-stage1-import`. Seven nodes, reference-only credentials, the five headers, empty pins and success/error/manual persistence were correct, but six node names carried a `1` suffix — the signature of importing into an occupied canvas. Rejected and superseded; retained only as provenance.

### Accepted export

The operator imported a generated clean artifact into an empty canvas, published it as `Clinova Phase 1 Cloud test`, and saved `n8n/cloud-normal-export-v2.json` — SHA-256 `a67d47d2907586164b2c28c2b351ab1c3a25bada1a48943eb31f55055ca66830`, 18,475 bytes.

| Check | Observed |
|---|---|
| Seven nodes, unique IDs, none disabled or `executeOnce` | Pass |
| Node names unsuffixed and exactly the canonical set | Pass |
| Credential references contain only `{ id, name }` (`crypto`, `httpHeaderAuth`, `telegramApi` ×2) | Pass |
| Exactly five `X-Clinova-Actor-*` headers; Bearer supplied by Header Auth | Pass |
| `POST`, canonical JSON body, `specifyBody: json`, `retryOnFail: false`, 35 s timeout, `neverError` | Pass |
| Empty `pinData`, no `staticData`, no literal key/token/hex material | Pass |
| `saveDataSuccessExecution: none`, `saveDataErrorExecution: none`, `saveManualExecutions: false` | Pass |
| Signer HMAC SHA256, hex, non-binary input, property `actor_signature` | Effective pass |
| Signer error handling stop-workflow; HTTP no retry | Effective pass |
| Execution progress saving disabled | Effective pass |

**Defaults and normalization.** n8n omits parameters equal to defaults from an export. The generated artifact explicitly set `type: SHA256`, `encoding: hex`, `binaryData: false`, `onError: stopWorkflow` and `saveExecutionProgress: false`; the export omits exactly those and retains every non-default value (`retryOnFail: false`, `saveDataSuccessExecution: none`, the five headers). The Crypto v2 source confirms the SHA256, hex and non-binary defaults, so the effective configuration is the required one. This also limits the claim: the export cannot prove a UI toggle beyond default normalization.

**Provenance.** The decoder code is byte-identical to the generated artifact and the crypto credential reference is unchanged. Node IDs were regenerated by the import and the backend URL was updated for the current tunnel; both are expected operational changes and neither alters the signed contract.

`active: false` is consistent with unpublishing after the test. Publication of this version is operator-reported and not export-verifiable.

## Reported live delivery (2026-11-08)

The operator reports a Cloudflare Tunnel to `127.0.0.1:3001`, a composed backend with authenticated readiness, and a successful synthetic Telegram round trip: `/case_new` → HTTP 200 `case_created` → UUID with restricted hold, then same-case `check` → HTTP 200 `case_incomplete` → restricted status. After the clean re-import, the operator published that version and reports it works as expected; the detailed sequence was reported for the earlier import and was not re-transcribed for v2.

Independently observed at 21:48 on 2026-11-08, without sending a request: a Node process listening on `127.0.0.1:3001`, `GET /health` → 200 with no database dependency, `GET /ready` → 401 without a Bearer token, and a running `cloudflared` process. This corroborates a live composed backend and tunnel client. It does **not** establish Cloud publication, tunnel telemetry, signature verification, Telegram delivery or the absence of retained execution data; those remain operator-reported until observed.

## Artifact and preservation record

**Update, 2026-12-29:** on the operator's instruction, six local n8n files were permanently deleted: `Clinova Phase 1 Safety Hold.json`, `cloud-current-workflow.json`, `cloud-ready-workflow.json`, `cloud-clean-workflow.json`, `cloud-normal-export.json` and `cloud-stage-import.json`. Each matched its hash recorded in this document just before deletion. They were never in Git and can no longer be checked. The accepted export, `cloud-normal-export-v2.json`, is kept.

The following immutable baselines were re-hashed and **all matched**. These are SHA-256 **file hashes, not HMAC results**:

| File | SHA-256 |
|---|---|
| Authoritative Stage 1 design | `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2` |
| Reviewed design baseline | `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8` |
| `concepts_brief.md` | `d9771c599dada072b62240d68c5040118d27fdf62fd3cfc05b6b27738febe80f` |
| Broader Phase 1.5 RFC | `c17a8766cdd91f4ab4fe40d8923a5d77a215f10419f52f1913d9a5f847b8abc6` |
| `.opencode/opencode.jsonc` | `a4e895e4a410eaea8f2c0d5b1569b2ab16af3182f2599c93f2da2c13a684c401` |

Final implementation artifacts:

| File | SHA-256 |
|---|---|
| `n8n/clinova-workflow.json` | `1b4bb10439851825db2c07a30963b94e24a17a87d65af1ea48f25ac8140dc917` |
| `package.json` | `f94c4b9feb96528a79d646fe97b8ebb2dedbb5431f0d1ec32d4fe14ff4627756` |
| `package-lock.json` | `f5632fab471481539e7b58e67cfd1f8b817c216bb7b1f10aa1599c0fc2ccc03f` |

Preservation checks observed:

- Health-only entry point, clinical/research/calculation modules, case store, structured intake, legacy Supabase adapter, all Supabase migrations/seed/config and existing migration/adapter tests match Git HEAD. All **42** non-decoder snippets, including the restricted renderer, also match HEAD.
- Original EGM installation manifest: **88/88** file hashes matched. V2 bundle manifest: **88/88** matched; the copied original-manifest hash also matched. No persona, skill or tooling configuration was changed.
- At the time of this record there were no staged changes; nothing was staged, committed, reset or discarded. Existing ignored `cloud-current-workflow.json` and `cloud-ready-workflow.json` remain ignored.

Read-only snapshots below were recorded without opening downloaded exports or configuration values. No individual pre-implementation hash was available here for these files, so these are **current snapshots, not retroactive baseline proof**. Existing Cloud-ready/clean files remain historical inputs, not regenerated Stage 1 deployments.

| Preserved file | Current SHA-256 |
|---|---|
| `.gitignore` | `53fdfe50dde8584be8473411e332566ab4b369ff2049dbd4832d5dc4ad2ea178` |
| `n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md` | `1c3b9eaa9f5fb9ca4c1c071826639d74971301cfaae2b7cfedd99ebc235bb628` |
| `n8n/Clinova Phase 1 Safety Hold.json` | `09c629039fec7de8a790a137cfba3fd77e3ae8ddbedae18239d8cca999d4c629` |
| `n8n/cloud-current-workflow.json` | `5f59d070679b906f7b699ba569224ec88592988d96449991b0dad422e26722b8` |
| `n8n/cloud-ready-workflow.json` | `3cd70b62f35fd6ad458adeea491ba00c54ef898320696da8e09bf05f7ed7c11e` |
| `n8n/cloud-clean-workflow.json` | `3cd70b62f35fd6ad458adeea491ba00c54ef898320696da8e09bf05f7ed7c11e` |
| Global `opencode.json` | `dfa537f8c1381cb7b6cb1797f1fe832d4d33a6e155291f9508321ba3e69733cb` |
| Global `opencode.jsonc` | `4e901f9e457c8d52ab31f9fb4ea637a8c9104ebdbf23fe8b3600f35ad46d4a61` |

`.gitignore` was deliberately extended on 2026-11-08 with the two export patterns; its hash above is the post-change snapshot, not a preserved baseline. The other entries were not modified.

The starting tree was already dirty; the entire Git diff must not be attributed to Stage 1. The earlier tracked-diff Git object `596b2e573656a984df98e9b58c8de05503701e8a` is provenance, not an expected hash of the now-modified tree. No schema cutover, grant change, reset, linked-cloud operation or workflow publication was performed during offline verification.

## Stage 1 status

**Accepted by the operator on 2026-11-08.** Assistant-verified: the offline suite, the explicit local SQL run, the operator negatives, and the clean Cloud export's graph, credential references, headers, pins and effective retention/signing defaults. Operator-reported: publication of that version and Telegram delivery; local corroboration is limited to a listener on `127.0.0.1:3001`, `/health` 200, authenticated `/ready` and a running tunnel client.

Out of scope and not implied: case persistence, case-table RLS, durable replay, audit behaviour, restart recovery, clinical validation and production readiness.

Residual follow-ups, not Stage 1 blockers:

- Downloaded Cloud exports are now ignored via `n8n/cloud-normal-export*.json` and `n8n/cloud-stage-import.json`; keep them untracked so credential reference IDs cannot be committed.
- The readiness probe excludes Supabase-internal schemas from its relation/sequence and `CREATE` checks; extend that scope before any later grant there. **Update 2026-12-29:** `auth` is now included and `MAINTAIN` is checked, so the probe needs PostgreSQL 17 or newer. The explicit live SQL suite passed 1/1 afterwards on a disposable PostgreSQL 18.6. See the [Phase 2 review](project/PHASE2_STAGE1_REVIEW.md).
- Re-run the explicit live SQL suite on the next change to the readiness query, and repeat the negative cases if role or grant policy changes.
