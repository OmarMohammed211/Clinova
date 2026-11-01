# Phase 1 safety integration — synthetic data only

**Clinical recommendations remain disabled.** The workflow export is inactive. This prototype has not been run inside n8n, tested with Telegram, integrated with the actual Supabase project, or clinically/security validated. Do not send real patient information. Existing imported workflow copies do not change when this repository changes.

## Architecture

```text
Telegram private message (allowlisted user)
   → n8n: decode, deduplicate and check private sender
   → n8n: authenticated HTTP request, no clinical computation
   → Phase 1 safety API (validation + case ownership + revision checks)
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

All checked-in workflow paths to the sole Telegram send node pass through `Render Restricted Status`. A graph test verifies this for the generated JSON, and snippet tests demonstrate that raw/AI prose is not rendered. This is a **static and simulated check**, not proof of n8n runtime or of any previously imported workflow. The API itself returns deterministic renal estimate data to an authenticated service caller for synthetic integration testing; the current n8n renderer intentionally withholds the numbers. It never returns a dose or preparation recommendation.

## Node-to-service mapping and removed paths

| Legacy workflow nodes | Current implementation |
|---|---|
| Decode Incoming Update | n8n transport-only `s01_route_incoming.js`, plus private-user condition and backend allowlist. |
| AI Router & Extractor / Validate Patient Information | `src/api/structured-intake.js` and existing patient observation/session validation. No AI extraction is enabled. |
| RxNorm Normalizer / identity gate | `src/integrations/rxnorm-service.js` and `src/research/medication-research.js`. |
| Renal Function Assessment | `src/calculations/patient-renal.js`; method/sex/confirmation are explicit. |
| FDA / DailyMed / label context | `src/integrations/labels/` candidate-only search and product matching. |
| Interaction lookup | `src/interactions/engine.js`; no source is configured, and missing records are never evidence of safety. |
| Clinical Decision Agent / Assemble Final Response | `src/safety/assessment.js`, `src/safety/response.js`, and transport-only `s43_restricted_status.js`. No model output is rendered. |
| Feedback, approval, curator, logging, voice | Not connected in this Phase 1 export; preserved legacy snippets are not embedded. No governance changes or publication calls were made. |

`n8n/build/generator.mjs` rebuilds the current six-node workflow, not the old 130-node export. The `s06`, `s07`, `s12`, `s19`, `s20`, etc. legacy snippets are still stored for historical reference and offline tests but have **no nodes in the generated workflow**. They are not safe alternatives.

## Backend API contract

Implementation: `src/api/server.js` and `src/api/workflow-service.js`. Node 20+; no new dependency. Run the existing health-only service with `npm start`, or the separate synthetic-only prototype with `npm run start:safety` after setting protected configuration. Nothing in this change deploys or activates it. The default backend adapters make external RxNorm/OpenFDA/DailyMed requests for submitted medication names; the test suite injects mocks. Do not submit real patient or medication data.

Configuration:

- `CLINOVA_SAFETY_API_TOKEN`: shared secret of at least 32 bytes; supply via protected secret storage, never the repository or chat.
- `CLINOVA_SAFETY_ALLOWED_USER_IDS`: comma-separated Telegram user IDs, required by the backend.
- `CLINOVA_SAFETY_API_HOST`, `CLINOVA_SAFETY_API_PORT`: default `127.0.0.1:3001`. Network exposure, TLS, secret lifecycle, retention and authentication need independent review before any real use.
- n8n additionally needs `CLINOVA_SAFETY_API_URL` (base URL), the same protected `CLINOVA_SAFETY_API_TOKEN`, and its existing `PHARMACIST_TELEGRAM_IDS` / `CLINOVA_QUERY_TELEGRAM_IDS` allowlists. n8n must permit access to these environment variables. Network and credential configuration is not tested here.

`GET /health` returns `{ "status": "ok", "clinical_recommendations": "disabled" }` without a credential.

`POST /v1/workflow/events` requires `Authorization: Bearer <protected token>` and JSON body:

```json
{
  "actor": { "chat_id": "111", "user_id": "111" },
  "message": { "id": "1", "text": "/case_new" }
}
```

The actor is trusted **only because** an authenticated n8n ingress is expected to derive it from Telegram. The API key does not independently authenticate a human: any party with the shared token can impersonate an allowlisted user. Only positive decimal IDs where `chat_id === user_id` are accepted. This is an internal test boundary, not a production authorization solution.

The API returns `{version: 1, status: ...}` and only known structured fields. Bad authentication returns HTTP 401; malformed or unauthorized input returns 400; dependency failures and bounded timeouts return 503. Messages contain no error stack or patient text. Invalid service responses are rejected. Telegram output uses a fixed status allowlist and validated UUIDs/revision/indexes; it never forwards arbitrary service or AI prose.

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

## Integration test results

Run `node --test tests/workflow-integration.test.js`. These tests open a **real local HTTP server**, exercise the actual reusable service boundary, and execute the actual n8n decode/status snippets as JavaScript. RxNorm and labels use synthetic mocked responses. They do **not** execute n8n itself.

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

The database-failure test injects a failed readiness dependency; **there is no database adapter or actual Supabase operation on this path**. A passing test is not evidence of live database failure handling. The older 28-test workflow harness covers legacy disconnected snippets only.

## Remaining before lifting the hold

1. Run actual n8n import/runtime tests, Telegram round trips, and the n8n→backend failure paths in a safe test environment. Confirm node expression compatibility and execution-data handling.
2. Replace the process-local, lazily expired case prototype with a reviewed case lifecycle and independently authenticated identity binding. The shared service token and caller-supplied actor are not sufficient production authorization. Confirm safe handling of concurrent changes, restart and expiry.
3. Complete medication candidate selection, list review/corrections and a user-facing case review interface. Incomplete or changed lists must continue blocking assessment.
4. Validate product-level strength, form, route, manufacturer and source passages with real approved sources; source adapters often cannot establish these fields. No automatic label selection is allowed.
5. Connect and validate an appropriately licensed interaction source and prove complete pair/ingredient coverage. An empty record remains unknown.
6. Design and independently validate a structured evidence-backed response and deterministic output policy. Arbitrary AI prose, definitive dosing, preparation and automatic verification remain disabled.
7. Complete privacy, security and clinical validation. No Phase 2 or real-patient use until Phase 1 acceptance is met.
