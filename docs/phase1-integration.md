# Phase 1 safety integration — synthetic data only

**Clinical recommendations remain disabled.** The checked-in export is now an inactive **seven-node signed Stage 1 foundation**. The backend requires direct-Postgres readiness, but cases and replay state remain in memory. The explicit local SQL suite passed 1/1 on PostgreSQL 17.11 and operator negatives passed 15/15; the operator accepted Stage 1 on 2026-11-08, with signed Cloud delivery operator-reported. See the [runbook](phase1.5-stage1-runbook.md) and [verification record](phase1.5-stage1-verification.md). The November 4 local/Cloud results below are historical **unsigned Phase 1** evidence, not signing/Postgres verification. Do not send real patient information. Existing imported workflow copies do not change when this repository changes.

## Architecture

```text
Telegram private message (allowlisted user)
   → n8n: decode, deduplicate and check private sender
   → n8n: Crypto v2 signs exact actor/message/time/text using a Crypto credential
   → n8n: HTTP Bearer + five assertion headers, no automatic retry
   → safety API (assertion/replay verification + allowlist + exact-true DB readiness)
        ├→ private direct-Postgres catalog/privilege foundation; no case writes
        ├→ case-session + deterministic structured observations
        ├→ RxNorm normalization → medication research
        │     ├→ OpenFDA / DailyMed product matching (candidate only)
        │     └→ interaction engine (no interaction source configured)
        ├→ deterministic patient-renal calculator
        └→ research-only assessment + restricted safety status
   → n8n: allowlisted status renderer (discards service prose and values)
   → Telegram: unavailable / clarification / confirmation status only

Invalid sender / API error / malformed service response
   → same restricted renderer → safety-hold notice
```

All checked-in paths to the sole Telegram send pass through `Render Restricted Status`; every admitted HTTP path first passes the signer. Signer failure stops before HTTP. Graph/snippet tests do not execute live n8n Crypto. Historical runtime delivery results are retained below. The API still returns deterministic renal estimates to an authenticated service caller for synthetic integration testing; the unchanged renderer withholds the numbers. It never returns a dose or preparation recommendation.

## Node-to-service mapping and removed paths

| Current / legacy workflow responsibility | Current implementation |
|---|---|
| Decode Incoming Update | n8n transport-only `s01_route_incoming.js`, plus private-user condition and backend allowlist. |
| Sign Actor Assertion (new Stage 1 node) | Crypto v2 HMAC-SHA256 with a `crypto.hmacSecret` credential; the decoder constructs canonical input but never reads the key or signs. |
| AI Router & Extractor / Validate Patient Information | `src/api/structured-intake.js` and existing patient observation/session validation. No AI extraction is enabled. |
| RxNorm Normalizer / identity gate | `src/integrations/rxnorm-service.js` and `src/research/medication-research.js`. |
| Renal Function Assessment | `src/calculations/patient-renal.js`; method/sex/confirmation are explicit. |
| FDA / DailyMed / label context | `src/integrations/labels/` candidate-only search and product matching. |
| Interaction lookup | `src/interactions/engine.js`; no source is configured, and missing records are never evidence of safety. |
| Clinical Decision Agent / Assemble Final Response | `src/safety/assessment.js`, `src/safety/response.js`, and transport-only `s43_restricted_status.js`. No model output is rendered. |
| Feedback, approval, curator, logging, voice | Not connected in this Phase 1 export; preserved legacy snippets are not embedded. No governance changes or publication calls were made. |

`n8n/build/generator.mjs` rebuilds the current seven-node workflow, not the old full-assistant export. The `s06`, `s07`, `s12`, `s19`, `s20`, etc. legacy snippets are still stored for historical reference and offline tests but have **no nodes in the generated workflow**. They are not safe alternatives.

The IF v2 gate requires its filter object at `parameters.conditions`, containing `options`, `conditions` and `combinator`, with `singleValue: true`. Stage 1 additionally requires `actor_assertion_ready === true`: only original explicit private text, safe canonical IDs, an allowed sender and well-formed Unicode within 1,000 JavaScript code units may reach signing. Denied/group/mismatched/voice/callback/edited/channel/caption-only inputs cannot reach HTTP. Decoder static-data dedupe remains a first filter, not durable replay protection.

## Backend API contract

Implementation: `src/api/runtime.js` composes the server/service, assertion verifier/replay guard and private `pg` foundation. Node 20+; `pg` is the only new runtime dependency. `npm start` remains health-only; deploy the synthetic prototype only through `npm run start:safety` with protected configuration and verified runtime-role readiness. The historical tunnel/wrapper is not a Stage 1 deployment or unsigned compatibility path. The default research adapters can make external RxNorm/OpenFDA/DailyMed requests for medication names; tests inject mocks. Do not submit real patient or medication data.

Configuration:

- `CLINOVA_SAFETY_API_TOKEN`: shared secret of at least 32 bytes; supply via protected secret storage, never the repository or chat.
- `CLINOVA_SAFETY_ALLOWED_USER_IDS`: comma-separated Telegram user IDs, required by the backend.
- `CLINOVA_SAFETY_API_HOST`, `CLINOVA_SAFETY_API_PORT`: default `127.0.0.1:3001`. Network exposure, TLS, secret lifecycle, retention and authentication need independent review before any real use.
- `CLINOVA_ACTOR_ASSERTION_SECRET`: separately generated 32–512-byte HMAC key in protected backend configuration and an n8n Crypto credential, never a Variable or Code-node key. `CLINOVA_ACTOR_ASSERTION_MAX_SKEW_SECONDS` defaults to 60 (5–300).
- All `CLINOVA_DB_*` settings from the [exact configuration table](phase1.5-stage1-runbook.md#2-protected-backend-configuration), including explicit host/database/dedicated role/password, verified remote TLS and bounded timeouts. No connection URL, migration/password grant, service-role key or pharmacist credential is accepted. `.env.example` is not auto-loaded.
- The self-hosted canonical export additionally needs `CLINOVA_SAFETY_API_URL`, the matching protected API token and non-secret `PHARMACIST_TELEGRAM_IDS` / `CLINOVA_QUERY_TELEGRAM_IDS`; required environment access must be permitted. Its signer still uses a Crypto credential. The [Cloud export](../n8n/docs/CLOUD_SETUP.md) instead uses explicit non-secret lists, an HTTPS endpoint, Header Auth for Bearer and Crypto for HMAC. Header Auth requires the literal `Bearer ` prefix. Keep all five assertion headers; remove only the manual Authorization expression. n8n never receives the direct database password.

`GET /health` returns `{ "status": "ok", "clinical_recommendations": "disabled" }` without a credential.

`GET /ready` requires that Bearer token and an exact-true database probe: HTTP 200 with the same clinical-disabled fields, otherwise 503 (401 for bad/missing token). It permits at most two concurrent checks, never queues excess requests, and retains timed-out slots until the underlying check settles. It does not prove persistent case storage.

`POST /v1/workflow/events` requires Bearer **and all five assertion headers**, plus the unchanged JSON body:

```json
{
  "actor": { "chat_id": "111", "user_id": "111" },
  "message": { "id": "1", "text": "/case_new" }
}
```

| Assertion header | Bound field |
|---|---|
| `X-Clinova-Actor-User` | `actor.user_id` |
| `X-Clinova-Actor-Chat` | `actor.chat_id`, equal to user ID |
| `X-Clinova-Actor-Message` | `message.id` |
| `X-Clinova-Actor-Timestamp` | Decoder signing-clock Unix seconds, not Telegram message time |
| `X-Clinova-Actor-Signature` | Lowercase HMAC-SHA256 hex of the canonical six-field payload |

Canonical bytes are UTF-8 of `['clinova-actor-v1', userId, chatId, messageId, timestamp, text].join('\n')`, with exact text and no added trailing delimiter. IDs/time remain canonical strings, without trimming/coercion. Invalid UTF-8/surrogates and duplicate/noncanonical headers fail. See the [full rules and failure table](phase1.5-stage1-runbook.md#3-assertion-and-http-contract).

The Bearer token alone no longer permits naming an actor: the backend verifies the workflow's signed statement before service access. This is **not a native Telegram signature**; a compromised workflow/editor able to use the signing credential or a leaked HMAC key can forge it. Webhook/credential access still needs deployment review. One process retains up to 10,000 live actor/message keys; live duplicates fail 401, new keys at capacity fail 503 without eviction. Consumption survives service failure or a lost response, so automatic HTTP retries are disabled. Restart or multiple processes defeat this temporary guard. Cases remain in memory behind readiness; durable replay/idempotence and persistence are later work.

The API returns `{version: 1, status: ...}` and only known structured fields. Authentication-family assertion failures return 401; malformed JSON/private-actor/service-input violations return 400; capacity/dependency/timeouts return 503. Well-typed header/body mismatch and malformed assertion body fields follow the distinct internal error-table codes but both return generic 401. Responses contain no detailed reason, stack, secret, signature, authorization value or message text. Invalid service responses are rejected. Telegram uses the unchanged fixed status allowlist and validated UUIDs/revision/indexes, never arbitrary service or AI prose.

### Synthetic case commands

Commands are explicit, not natural-language clinical interpretation. Each case must be referenced by its returned UUID. Every new observation, medication-list reset, reconciliation and conflict choice is staged; the user must send the returned confirmation token and exact case revision before it is applied. Any subsequent confirmed change invalidates medication reconciliation. Confirming a target change also clears previous product attributes and route context.

| Command | Behavior |
|---|---|
| `/case_new` | Create a new isolated, expiring case. |
| `/case <case-id> set <field>=<value>` | Stage an explicit observation or product field. |
| `/case <case-id> confirm <token> <revision>` | Apply the staged change if token and revision still match. |
| `/case <case-id> check` | Return incomplete/clarification status and medication count. |
| `/case <case-id> medications_reset` | Stage a reset of the accumulated medication list. Re-enter the current list, then reconcile. |
| `/case <case-id> reconcile reviewed` | Stage confirmation of a nonempty medication list. |
| `/case <case-id> reconcile none` | Stage an explicit attestation that the current list is empty. |
| `/case <case-id> resolve <field> <zero-based-index>` | Stage a choice among conflicting observations; it still requires confirmation. |
| `/case <case-id> assess` | Resolve all medication identities, call the candidate-only research services and return clarification/unavailable status. |
| `/case <case-id> renal <male\|female> <actual\|ideal\|adjusted> confirmed` | Use confirmed inputs and the explicit equation sex and weight method. No patient-specific dose is generated. Telegram withholds numerical results. |

Examples of explicit fields: `age_years=50 years`, `weight_kg=70 kg`, `height_cm=170 cm`, `scr=1 mg/dL`, `sex=male`, `pregnancy_status=not pregnant`, `renal_function_stability=stable`, `dialysis_status=no dialysis`, `target_drug=Synthetic target`, `current_medications=Synthetic current`, `requested_route=IV`. Product fields are `product_strength`, `product_formulation`, `product_manufacturer`, `product_ndc`, `product_set_id`, `product_rxcui` and `product_brand`. Product details must also be individually confirmed. No field is inferred or silently converted.

The prototype reports unresolved medication positions but does not present interactive RxNorm candidates or a polished review screen. Target corrections require staging a new target and resolving the resulting conflict; medication changes require a staged reset and re-entry. Conflict indexes refer to the order of observed distinct values. These limitations must be addressed before use.

## Current tests and historical Phase 1 results

Run `node --test tests/workflow-integration.test.js`. Current tests sign requests through real verification, open a **real loopback HTTP server**, exercise reusable services, and run actual decode/status snippets as JavaScript. Provider responses and database-readiness hooks are mocked; simulated HMAC does **not** execute n8n Crypto. New `API-S1-*` checks cover ordering, malformed/duplicate headers/UTF-8, concurrent replay/capacity, consumed failures, readiness admission, secret-safe responses and distinct confirmation replay. Full current counts/outcomes are in the [Stage 1 evidence record](phase1.5-stage1-verification.md).

### Historical unsigned Phase 1 regression outcomes

The table and campaigns below preserve the original scope/results. They are not relabeled as signed/Postgres passes merely because the tests have since been updated.

| Test | Expected → actual | Result |
|---|---|---|
| API-01 | Confirmed synthetic case reaches normalization and both label adapters; no assessment is delivered → unavailable status and hold. | Pass |
| API-02 | Two unresolved medications block label lookup → both indexes returned, zero label calls. | Pass |
| API-03 | Invalid values rejected; missing weight/creatinine block renal estimates → invalid or incomplete. | Pass |
| API-04 | Explicit confirmed renal method uses deterministic calculator → expected synthetic CrCl/eGFR; Telegram withholds values. | Pass |
| API-05 | Follow-ups and corrections require confirmation; medication reset clears reconciliation → observed. | Pass |
| API-06 | Different user, cross-case message reuse and expired case cannot access data → rejected. | Pass |
| API-07 | Hung upstream and simulated failed database-readiness dependency → bounded unavailable response. | Pass |
| API-08 | Missing auth, malformed service output and injected unsupported advice → unauthorized/unavailable or ignored by status renderer. | Pass |
| API-09 | Every reachable Telegram-send path passes the restricted renderer and no legacy clinical node exists → confirmed by graph test. | Pass |
| API-10 | Synthetic Telegram envelope passes actual decode and status snippets across local HTTP → case-created status plus safety hold. | Pass |
| API-11 | Two cases owned by one user retain separate confirmed renal values → distinct expected synthetic estimates. | Pass |
| API-12 | Forged confirmation, group context and extra bypass fields → rejected. | Pass |
| API-13 | Stalled backend handler → bounded 503 unavailable. | Pass |
| API-14 | Malformed JSON and oversized bodies → structured invalid-input response. | Pass |
| API-15 | A malformed source-adapter response → service unavailable, not a clinical finding. | Pass |
| API-16 | A case changed during lookup → stale assessment blocked before label calls. | Pass |
| API-17 | An injected nested dosing recommendation → rejected by response schema. | Pass |
| API-18 | A target correction → previous route and product metadata are not reused. | Pass |
| API-19 | The exported IF v2 filter admits authorized private text and blocks denied, group, mismatched, voice, callback, invalid-ID and missing-allowlist inputs → schema and exported expression checked. | Pass |

The historical database-failure test injected a readiness failure; it performed **no actual Supabase operation**. Current offline HTTP tests still mock that dependency; use the separate explicit local SQL suite for foundation evidence. The 28-case snippet harness primarily covers disconnected legacy logic, with current decoder checks; it does not run Cloud Crypto.

The separate [n8n runtime campaign](../n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md) recorded 71 accepted manual executions and 19 direct HTTP requests, including authentication failures, real HTTP timeouts, unavailable backend, confirmation, clarification, expiry and restricted rendering. All transport/rendering assertions passed. Every send attempt failed on the missing local Telegram credential, so n8n execution status `success` is not evidence of message delivery. Repository verification finished with 126 passing tests.

The November 4 Cloud follow-up added successful Telegram `/case_new` and existing-case `check` replies, paired with 200 `case_created` / `case_incomplete` backend records. The normal test URL was restored and the diagnostic relay stopped. Evidence is the user's Telegram transcript plus backend audits; authenticated Cloud execution IDs were not retrieved. See the runtime report for the separate 48-test focused run and the later five passing Cloud-builder tests.

## Remaining before lifting the hold

1. The operator accepted the Stage 1 local SQL, database failure and signed Cloud checks on 2026-11-08; Cloud delivery is operator-reported. Still to do: signed Cloud failure cases (bad signature, outage, duplicate) and the setup and live test on the operator's own PostgreSQL server. Historical pinned/unsigned runs do not pass those gates; never retain signed payloads for debugging. Expand deployed confirmation/clarification/expiry coverage separately.
2. Replace the process-local case prototype in a later reviewed repository stage, adding durable actor-scoped idempotence, persistence, case RLS and audit. HMAC authenticates the workflow, not an uncompromisable human identity; validate webhook/editor/credential controls and safe concurrency, restart and expiry.
3. Complete medication candidate selection, list review/corrections and a user-facing case review interface. Incomplete or changed lists must continue blocking assessment.
4. Validate product-level strength, form, route, manufacturer and source passages with real approved sources; source adapters often cannot establish these fields. No automatic label selection is allowed.
5. Connect and validate an appropriately licensed interaction source and prove complete pair/ingredient coverage. An empty record remains unknown.
6. Design and independently validate a structured evidence-backed response and deterministic output policy. Arbitrary AI prose, definitive dosing, preparation and automatic verification remain disabled.
7. Complete privacy, security and clinical validation. No Phase 2 or real-patient use until Phase 1 acceptance is met.
