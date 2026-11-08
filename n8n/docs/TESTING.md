# Clinova Workflow — Testing Reference

## Current Stage 1 verification and stop gates

The canonical artifact has **seven nodes**, including credential-backed `Sign Actor Assertion`; it is inactive/unpinned with successful/error/manual/progress persistence disabled. Clinical recommendations remain disabled. Cases and replay are in memory. Stage 1 was accepted by the operator on 2026-11-08; delivery remains operator-reported. Use the [Stage 1 verification record](../../docs/phase1.5-stage1-verification.md) for current outcomes and [runbook](../../docs/phase1.5-stage1-runbook.md) for configuration, local SQL, live Crypto preflight and separate publication approval.

- `npm test` is offline: independent assertion bytes/HMAC, strict IDs/UTF-8, duplicate/timestamp/body tampering, atomic replay/capacity and consumed service failures; protected DB configuration; fake-pool role/cleanup/timeouts; composed runtime and signed HTTP/renderer regressions; Cloud export immutability/credentials/headers/graph checks.
- Real-driver TLS fixtures negotiate PostgreSQL SSL with a loopback endpoint. They **do not authenticate or run SQL**. PGlite and fake role rows do not prove live Supabase authority/pool behavior.
- `npm run test:postgres` is separate, requires protected runtime credentials and an approved disposable loopback database, and fails rather than skips missing configuration. It passed 1/1 on 2026-11-08 against local PostgreSQL 17.11, including role policy, actor clearing, denial and recycling. Operator-controlled grant/membership/password/outage negatives are separately gated.
- The snippet harness and signed HTTP tests simulate n8n values/HMAC. They do **not** execute the live Crypto node. A Code crypto probe is not credential access; verify the actual v2 Crypto credential mechanism, export neutrality and retention restrictions in the installed Cloud runtime.
- Signed Cloud acceptance requires measured backend HTTP/structured status **and** the restricted Telegram reply for private synthetic create/status commands. Workflow `success` alone is insufficient. Denied/group/mismatch/voice/callback paths must make zero HTTP calls; signer failure must stop before HTTP; duplicate signed POSTs must reject and backend 401/503 must never become case success. Do not retain signed payloads/headers, pin items or enable execution saving to debug.

## Historical unsigned Phase 1 evidence

The notices and archive below retain earlier scope. They are not Stage 1 Crypto/Postgres passes, current deployment status or permission to execute full-assistant go-live steps.

> **Historical Phase 1 status:** The inactive workflow called the synthetic-only safety API and prepared restricted statuses. Local n8n 2.45.7 authorization/HTTP/renderer checks passed; local Telegram delivery failed because the credential was unset. See the unchanged [runtime report](PHASE1_RUNTIME_TEST_REPORT.md). Legacy clinical/review/voice nodes are absent from the current export.

> **Cloud follow-up (2026-11-04):** The live bot successfully created a synthetic case and checked the same case, corroborated by 200 backend records. A sanitized diagnostic identified the missing `Bearer ` prefix in Header Auth; correcting it resolved the 401. The normal test URL is restored and diagnostic relay stopped. A 48-test focused run and the later five Cloud-builder tests passed. See [runtime evidence](PHASE1_RUNTIME_TEST_REPORT.md) and [Cloud setup](CLOUD_SETUP.md).

> **Historical import repair:** The supplied export contained 147 nodes, four Telegram triggers and three API calls. The then-generated `cloud-clean-workflow.json` had six nodes and restored the JSON body. That unsigned file is not a Stage 1 import; preserve it as history. Current imports must also start on an empty canvas, using a fresh seven-node artifact.

## Full-assistant archive — inapplicable deployment steps

**Do not execute the archived credential/bootstrap/activation/clinical-query instructions below for this release.** Counts such as 42 snippets and 129 nodes describe the historical graph. Current regression commands follow the archive; all clinical paths remain disconnected.

## 1. What has already been verified (automated, offline)

### Snippet logic harness — 28/28 passing

Location: `D:\Clinova\n8n\build\harness.mjs` (run with `node harness.mjs` from that folder). It executes all 42 Code-node snippets exactly the way the n8n Code node does: body wrapped as an async function with `$input`, `$env` (with `process.env` fallback), `$getWorkflowStaticData`, `$('Node Name')` reference resolution (unexecuted refs throw), and `this.helpers.httpRequest` mocked.

Coverage highlights:

| Test block | Key guarantees |
|---|---|
| s01 decode/dedupe/access | update dedupe, never-fail access lists, voice/callback surfacing, unset env denies everyone |
| s03 callbacks | `qa:…:ok|fix`, `kfa/kfr` parsing; non-pharmacist review callbacks blocked |
| s08 session | password grant → cached reuse (zero extra HTTP) → refresh-token grant → fail-closed on missing env / bad credentials |
| s06 renal | CG/CKD-EPI fixtures (male 87.5/91.7, female 74.4/68.6), 88.4 µmol/L ≡ 1 mg/dL unit-aware conversion, no-unit ⇒ `incomplete_missing_parameters`, paediatric/pregnant/dialysis/unknown-stability gates suppress estimates |
| s11 validation | µmol accepted then converted; router self-conversions nulled with an issue recorded |
| s07 rxnorm | exact/approx candidates, pair filter ordering, API key in OpenFDA URL |
| s12/s13 label | OpenFDA vs DailyMed provenance/excerpts; SPL XML sections + `[TABLE]` handling |
| s15 structuring validation | identity fields pinned to RxNorm, `verification_status` forced `draft`, AI call failure refused |
| s16 | both instances behave correctly (cache vs post-insert re-read) |
| s17 | dose gate reason **verbatim**, badges (⚠️ draft / ✅ verified), context via `$('…')` refs |
| s18–s20 interaction + decision chain | stored claims demoted to `unverified`, self-check enforcement, deterministic fallback starts with badge and carries the gate reason |
| s21–s24 logging + votes | full audit payload, button gating (pharmacist+drug only), ack votes stored |
| s25–s29 review chain | pending/already-reviewed/error states, patch whitelist (identity/verification never patched), provenance stamp, round-trip `updated_at` requirement, RPC-failure → "Review blocked", approve/reject answers |
| s30–s36 curator chain | exact-only identity, non-draft refusal, curation whitelist (forbidden `rxcui`/`verification_status` rejected), pending feedback only |
| s02/s04/s05/s37–s42 reply builders | refusal/help/clarification/identity-notice/label-gap/block/system-error texts |

Side effect found & fixed during testing: an s08 bug (`params.st.clinovaSessions = params.sessionPool` — undefined key) wiped the session cache after every successful auth, forcing a re-login every run; it was removed and the cache test now verifies reuse.

### Structural audits — all clean

- `generator.mjs` audits: no wire to a missing node, no dangling `$('ref')`, no missing-inbound nodes (except the trigger), 146 inbound wires, output indexes sane.
- Header-leak check: no `Authorization`/`apikey`/JWT material in the 8 OpenFDA/DailyMed HTTP nodes.
- `wrapcheck.mjs`: all 42 snippets compile.

### n8n compatibility — verified on n8n 2.45.7

```
n8n import:workflow --input=D:\Clinova\n8n\clinova-workflow.json
```
The historical export imported into a scratch SQLite user folder (after installing the `sqlite3` native package n8n 2.45.7 lazy-loads); `workflow_entity` persisted **129 nodes / 129 connection entries** with the exact typeVersion census and workflow name. Import demonstrates storage of the export; it does not validate every parameter shape, IF condition or runtime behavior. The later historical six-node results are in [PHASE1_RUNTIME_TEST_REPORT.md](PHASE1_RUNTIME_TEST_REPORT.md), not evidence for the current signer.

## 2. What is NOT yet verified (requires live environment)

Honest status: **the bot is import-ready, not yet operational.** Nothing below has run against live services.

1. Live Telegram round trip (webhook registration, bot receiving `message`/`callback_query`, HTML replies, inline-keyboard `callback_data` expressions).
2. Live Supabase session: password grant with the real project, `clinova_roles` bootstrap, actual reads/inserts/PATCHes, RPC calls.
3. Live OpenAI calls (router/structuring/decision/curator/transcription) including the OpenAI credential injection.
4. RxNav/OpenFDA/DailyMed live responses at full payload sizes.
5. End-to-end clinical query with a real pharmacist ID and the real decision-agent output path.
6. Webhook security posture of the final deployment (TLS proxy, rate limiting).

## 3. Archived full-assistant go-live checklist — DO NOT EXECUTE

1. **Rotate the bot token** in @BotFather (the current one was ever pasted into chat).
2. Create the two n8n credentials (Telegram API, OpenAI) and reselect them on the 24 + 5 flagged nodes.
3. Set the environment variables on the n8n server (see ENVIRONMENT_VARIABLES.md): access lists, Supabase session, model overrides if desired.
4. Run the `clinova_roles` bootstrap SQL from DATABASE_CONNECTION.md (bot user must exist first, `Auto Confirm` enabled).
5. Import the workflow: `n8n import:workflow --input=clinova-workflow.json` then `n8n update:workflow --id=<id> --active=true` (activate only after webhook URL/TLS is in place; n8n registers the webhook on activation of a `telegramTrigger`).
6. Smoke tests, in this exact order (all safety-critical, cheap to observe in the n8n execution list):
   - `/start` from an allow-listed pharmacist → help card; from an unknown chat → access refusal; callback on an unknown query → refused.
   - Clinical query with a complete patient sketch → expect Ceftriaxone-style structured reply with the ⚠️ badge + verbatim dose gate line; check `clinical_queries` row inserted and buttons appear.
   - Voice message → transcript merged reply.
   - `qa:{query_id}:{drug_id}:ok` button → "Thank you" ack; `kfr` on the same feedback from the same pharmacist → "Rejected… nothing published".
   - Deliberately incomplete patient ("age only") → clarification listing missing items, **no** API draft stored.
   - Knowledge update with an already-verified rxcui → curator block (immutable), nothing stored.
   - Kill the DB (`SUPABASE_URL` typo) → system-error messages, no partial reply.
7. Periodic review targets: `clinical_audit_log` grows on writes; `pharmacist_feedback` rows stay `pending` until review; verified rows never change (spot-check `updated_at` invariance).

## Current regression commands (after the historical archive)

Run `npm ci` and `npm test` from the repository root. Check changed runtime/build modules with `node --check`. Current `n8n/build` contains 43 snippet `.js` files; the harness covers 28 cases, mostly disconnected historical logic plus updated decoder admission/parity/dedupe. It is not live Cloud execution.

```powershell
cd D:\Clinova\n8n\build
node wrapcheck.mjs      # all 43 snippets compile
node harness.mjs        # 28 logic tests, must print "0 failing"
node generator.mjs      # rebuilds D:\Clinova\n8n\clinova-workflow.json after snippet edits
node validate-workflow.mjs   # fixed-name structural/security checks; nonzero on failure
```

If any snippet is edited later: edit the `.js` file, re-run `wrapcheck.mjs` + `harness.mjs`, then **re-run `generator.mjs`** because the workflow JSON embeds the snippet code verbatim.

Require exact fresh-generator/export parity and unchanged renderer parity via `tests/phase1-safety.test.js`. Tests generate into unique temporary directories, not over the canonical artifact. Do not regenerate downloaded/instance-specific exports as a test side effect. There is no lint/build/CI job to claim as passed. Record commands, versions, counts and blockers without keys, signatures, message text or raw execution exports.
