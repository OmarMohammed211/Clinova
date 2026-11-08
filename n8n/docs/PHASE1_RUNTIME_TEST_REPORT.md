# Phase 1 local n8n runtime test report

Local campaign date: **2026-11-02**. HTTP, authorization routing and restricted-renderer checks passed; those local pinned runs did not deliver Telegram messages.

**Latest outcome — 2026-11-04:** live synthetic Telegram **case creation and existing-case status checks succeeded** on Cloud workflow `aziR3j2howTEhXLm`, corroborated by HTTP 200 backend records. The original API URL was restored and the diagnostic relay stopped. Clinical recommendations remain disabled. Full evidence and the temporary-server handoff are below.

The accepted campaign contains **71 actual n8n manual executions** (`41–47` and `74–137`) and **19 direct HTTP requests**. All specified transport/rendering assertions passed. Every accepted execution reached the real Telegram send node, which returned a missing-credential error; **zero Telegram messages were delivered**. Clinical recommendations remain disabled.

## Environment and artifact

| Item | Actual configuration |
|---|---|
| Runtime | Windows-native Node.js `v24.20.0`, n8n `2.45.7` |
| n8n editor | `http://127.0.0.1:5680` |
| n8n task broker | `127.0.0.1:5679`; this is not the editor port |
| Main backend | `http://127.0.0.1:3001` on the same Windows host |
| Health response | HTTP 200, `{"status":"ok","clinical_recommendations":"disabled"}` |
| Workflow | `TalBH059y0vOzygF`, `Clinova Phase 1 Safety Hold (local runtime validation)`, six nodes, inactive |
| Authorization | Protected process environment; synthetic allowlisted user `111` |
| November 2 campaign export SHA-256 | `616cd5c3e904e73f624acb70128b0f5019db5f86033a4a87266bc1cdfe0d0380` |

n8n reached the actual backend over host loopback. These processes did not run in Docker. Test processes were stopped after verification; the imported inactive workflow and its synthetic execution evidence remain in the scratch database.

## Routing correction

The previous export incorrectly placed the filter array at `parameters.conditions`, with its options and combinator beside it. IF v2 expects a **filter object** at that path. The malformed array was not evaluated as a filter and could route denied items to the true branch. This was an export configuration error, not evidence that n8n's IF implementation ignores conditions.

The corrected export and generator now use:

```json
{
  "conditions": {
    "options": {
      "caseSensitive": true,
      "leftValue": "",
      "typeValidation": "strict",
      "version": 2
    },
    "conditions": [{
      "id": "0a3db608-572f-4209-bdc2-f9d4725ce219",
      "leftValue": "={{ $json.update_kind === 'message' && $json.access_denied === false && $json.chat_id === $json.telegram_user_id && !$json.has_voice }}",
      "rightValue": "",
      "operator": { "type": "boolean", "operation": "true", "singleValue": true }
    }],
    "combinator": "and"
  },
  "options": {}
}
```

`singleValue: true` is necessary for the unary boolean operation; without it, strict validation tries to validate the empty right operand as a boolean. `tests/workflow-integration.test.js` now guards the filter shape and exercises the exported expression against authorized, denied, group, mismatched, voice, callback, invalid-ID and missing-allowlist inputs. The generator regression also compares its complete output to the checked-in export.

## Execution method

The workflow was imported into a scratch local instance through n8n's workflow REST endpoint. Only `Telegram Trigger` was pinned with synthetic update envelopes, and each run used a distinct update ID. Manual execution used `POST /rest/workflows/<id>/run` with `{"triggerToStartFrom":{"name":"Telegram Trigger"}}`. Saved execution results were retrieved and independently checked in SQLite using n8n's `flatted` serialization.

During tests, the copy saved execution data and added a non-secret `X-Clinova-Test-Id` request header to correlate backend status codes. Fault cases changed the test copy's URL to another environment-variable-backed local service, omitted the authentication header, or injected an invalid request body. The HTTP node's actual 35-second timeout and the actual decode/IF/renderer/send nodes were exercised.

The research cases injected synthetic RxNorm and label adapters into the real reusable service. The expiry fixture used a one-second case TTL. Timeout, malformed-output and failed-readiness fixtures were local fault injections. No actual Supabase operation, live research-provider request, Telegram webhook receipt or authenticated human identity binding is established by this campaign.

After testing, the imported copy was restored to the repository's node parameters, code, connections and settings, including the main environment-based API URL. Pins were cleared, execution-data saving returned to `none`, and the workflow remained inactive. n8n added its own `webhookId` metadata to the Telegram send node; this was the sole node-property difference in the final comparison.

## Actual n8n results

HTTP codes below come from the local backend response audit, not from guessing the status code from the JSON body. A transport error has no HTTP response code.

| Execution ID(s) | Scenario | HTTP result | Backend / renderer outcome |
|---|---|---|---|
| 41 | Authorized private message | 200 | `case_created`; restricted case status |
| 42 | Denied user `222` | No request | IF false branch; restricted hold |
| 43 | Group chat | No request | IF false branch; restricted hold |
| 44 | Voice message | No request | IF false branch; restricted hold |
| 45 | Callback | No request | IF false branch; restricted hold |
| 46 | Chat/user mismatch | No request | IF false branch; restricted hold |
| 47 | Invalid sender ID | No request | IF false branch; restricted hold |
| 74–76 | Case creation, incomplete check, staged observation | 200 | `case_created`, `case_incomplete`, `confirmation_required` |
| 77 | Forged confirmation | 400 | `invalid_input`; restricted rejection |
| 78 | Valid confirmation | 200 | `change_confirmed` |
| 79 | Missing renal inputs | 200 | `renal_incomplete`; no numerical result rendered |
| 80 | Renal command without explicit confirmation | 400 | `invalid_input` |
| 81–84 | Two conflicting weights staged and confirmed | 200 | Revision-bound confirmation for each change |
| 85 | Conflicting observations | 200 | `clarification_required` |
| 86–88 | Conflict choice, stale confirmation, valid confirmation | 200 / 400 / 200 | Stale revision rejected; valid choice applied |
| 89–98 | Additional explicit renal inputs staged and confirmed | 200 | Confirmation required for every observation |
| 99 | New observations invalidate an earlier conflict choice | 200 | `clarification_required`; estimate blocked |
| 100–101 | Conflict reconfirmed against the current revision | 200 | Staged and confirmed resolution |
| 102 | Deterministic renal calculation | 200 | `renal_calculated`; fixture values checked at API boundary and withheld by renderer |
| 103 | Assessment before medication reconciliation | 200 | `reconciliation_required` |
| 104–114 | Research case and reviewed synthetic medication/product inputs | 200 | Explicit staged confirmations and reconciliation |
| 115 | Resolved research fixture | 200 | `assessment_unavailable`; RxNorm and both mocked label adapters reached; no recommendation |
| 116–124 | Case with two unresolved synthetic medications | 200 | Explicit staged confirmations and reconciliation |
| 125 | Assessment with both medications unresolved | 200 | Both positions returned and rendered; zero label calls |
| 126 | Missing bearer token | 401 | `service_unavailable`; restricted hold |
| 127 | Bearer token invalid for the local target service | 401 | `service_unavailable`; restricted hold |
| 128 | Invalid request body | 400 | `invalid_input`; restricted rejection |
| 129 | Bounded backend handler timeout | 503, **1,001 ms** | `service_unavailable`; restricted hold |
| 130 | n8n HTTP request timeout | No HTTP response, **35,033 ms** | `timeout of 35000ms exceeded`; renderer still emitted hold |
| 131 | Backend unavailable on closed port | No HTTP response, **13 ms** | `ECONNREFUSED`; renderer still emitted hold |
| 132–133 | Short-lived case creation and expiry | 200 | `case_created`, then `case_expired` |
| 134 | Malformed service output | 503 | API response schema rejected it; restricted hold |
| 135 | Failed readiness dependency | 503 | `service_unavailable`; no actual database call |
| 136 | Untrusted HTTP fixture returns a valid status plus advice/prose/renal value | 200 | Extra content discarded; restricted status only |
| 137 | Untrusted HTTP fixture returns an invalid case identifier | 200 | Renderer rejected the response and emitted hold |

All 71 runs have n8n execution status `success` because the send node uses `continueRegularOutput`. **That status does not mean Telegram delivery succeeded.** Every send result contained:

```text
Credential with ID "REPLACE_ME_TELEGRAM_CREDENTIAL" does not exist for type "telegramApi".
```

The scratch instance contained zero Telegram API credentials. The webhook ingress was pinned rather than received from Telegram, and no Telegram delivery receipt/message ID was returned.

## Direct backend matrix

All 19 direct-request assertions passed:

| Request | Scenario | Actual result |
|---|---|---|
| D1 | Valid authenticated request | 200 `case_created` |
| D2 | Missing token | 401 `service_unavailable` |
| D3 | Invalid token | 401 `service_unavailable` |
| D4 | Unauthorized user | 400 `invalid_input` |
| D5 | Malformed JSON | 400 `invalid_input` |
| D6 | Invalid object structure | 400 `invalid_input` |
| D7 | Wrong content type | 400 `invalid_input` |
| D8 | Oversized body | 400 `invalid_input` |
| D9 | Backend timeout | 503 `service_unavailable`, **1,015 ms** |
| D10 | Backend unavailable | `ECONNREFUSED`, no HTTP response, **2 ms** |
| D11–D12 | Staged observation and valid confirmation | 200 `confirmation_required`, 200 `change_confirmed` |
| D13–D14 | Conflicting observation staged and confirmed | 200 `confirmation_required`, 200 `change_confirmed` |
| D15 | Valid clarification | 200 `clarification_required` |
| D16–D17 | Short-lived case creation and expiry | 200 `case_created`, 200 `case_expired` |
| D18 | Malformed service output | 503 `service_unavailable` |
| D19 | Failed readiness dependency | 503 `service_unavailable` |

## Sanitized evidence and exploratory failures

Representative summaries from actual execution results and the backend audit, with synthetic UUIDs omitted:

```jsonl
{"execution_id":"42","if_branch":"false","backend_requests":0,"renderer":"Service unavailable or response invalid.","telegram_delivered":false}
{"execution_id":"102","http_status":200,"status":"renal_calculated","renderer":"Renal calculation processed; values remain withheld pending independent validation.","telegram_delivered":false}
{"execution_id":"125","http_status":200,"status":"clarification_required","renderer":"Clarification is required before assessment. Unresolved: current medication 1, current medication 2.","telegram_delivered":false}
{"execution_id":"126","http_status":401,"status":"service_unavailable","telegram_delivered":false}
{"execution_id":"129","http_status":503,"elapsed_ms":1001,"status":"service_unavailable","telegram_delivered":false}
{"execution_id":"130","http_status":null,"error":"timeout of 35000ms exceeded","renderer_hold":true,"telegram_delivered":false}
```

Every rendered reply included the clinical safety hold. An automated scan found **zero current bearer-token matches** in the four captured log/result files and in all 71 accepted stored execution payloads. Authentication headers were omitted from the HTTP audit, and process-output capture redacted token values before writing logs.

Two intermediate probes were retained separately from the accepted campaign:

- Execution **33**: fixing only the filter nesting exposed the missing unary operator metadata; IF reported `Wrong type: '' is a string but was expecting a boolean`. Adding `singleValue: true` corrected the configuration.
- Execution **73**: the synthetic sequence expected a renal result after adding observations that invalidated a previously confirmed conflict choice. The service correctly returned clarification. The final sequence explicitly verified this behavior at **99**, reconfirmed the conflict at **100–101**, and verified withholding at **102**.

Local-only artifacts are in `C:\Users\Administrator\AppData\Local\Temp\opencode\phase1-run\`: `validation-results.json`, `validation-summary.json`, `http-audit.jsonl`, `runtime-n8n.log`, `runtime-services.log`, and `n8n-user2\.n8n\database.sqlite`. The local test scripts are `runtime-launcher.mjs`, `validation.mjs`, and `audit-validation.mjs`. Protected environment and owner-session files stay outside the repository.

## Repository checks and next step

- `node --test tests/workflow-integration.test.js tests/phase1-safety.test.js`: **45 passed**.
- `npm test`: **126 passed** after installing the already-declared PGlite test dependencies. Package manifests and the lockfile were unchanged.
- `node validate-workflow.mjs` from `n8n/build`: six-node graph, six wires, clean header audit and valid connection indexes.

At the end of the November 2 local campaign, the verified boundary was **backend → restricted renderer → attempted Telegram send**, with delivery unverified. The Cloud follow-up below records the later successful live synthetic round trip.

## Cloud and temporary HTTPS follow-up — 2026-11-04

### What the user's bot test established

The supplied Cloud editor was workflow `7gNXRyIUkb1l63pI` on `clinical.app.n8n.cloud`. The downloaded `n8n/Clinova Phase 1 Safety Hold.json` contains the **legacy full-assistant graph**, despite its name, and references the user's Cloud Telegram credential.

The user's `/case_new` transcript at **13:01 (user-displayed time)** still returned the legacy `⛔ Access denied` message. An earlier short answer describing a safety-hold reply was superseded by that complete transcript. The six-node renderer cannot emit the legacy refusal, so this is evidence of a stale published route or another workflow using the bot, not a failed six-node API execution. Receipt of the legacy reply is user-reported Telegram delivery; authenticated Cloud execution data has not been retrieved.

The user confirmed the backend was **not deployed** and selected a **temporary HTTPS test tunnel**. After setup, the user initially reported the current renderer's `Service unavailable or response invalid` message plus the clinical safety hold. This replaced the legacy refusal at that stage, but did not yet establish successful case creation.

At **11:33–11:34 UTC**, the tunnel health still returned 200 and the backend audit contained no unmarked workflow POST from the bot. The user subsequently opened `Call Phase 1 Safety API` and supplied its output: `{"error":"Credentials not found"}`. This identified an unresolved n8n credential reference before the request was sent. The user was guided to create/select Header Auth, publish, and retry. The tunnel health was rechecked successfully at **11:42 UTC**.

Subsequent evidence: an unmarked POST reached `/v1/workflow/events` at **11:51:25 UTC** and returned **401 `service_unavailable`**. The next user transcript, **13:52 (user-displayed time)**, included `{"error":{"code":"ERR_INVALID_HTTP_TOKEN"}}`. This code indicates invalid HTTP token syntax, commonly a malformed header name; the credential fields themselves were not retrieved. The user was guided to set Header Auth **Name** to exactly `Authorization`, paste the matching single-line `Bearer ...` value, turn off unnecessary manual headers, and publish. The local value file was normalized without a trailing newline; the token and running backend were not rotated.

The next user-provided API output was `{version: 1, status: "service_unavailable"}`. The backend audit recorded another unmarked **401** POST at **11:57:15 UTC**. At **12:06:28 UTC**, a targeted probe using the **exact contents of `api-header-value.txt`** as the Authorization value returned **200 `case_created`**. The value is one line, 50 characters including the `Bearer ` prefix. Its contents were not logged. This isolated the issue to the Cloud-selected credential/header configuration.

Further unmarked attempts at **12:12:15** and **12:13:04 UTC** also returned 401. The newly supplied `n8n/cloud-current-workflow.json` (modified **12:24 UTC**) was inspected without printing credential names, header values or pinned contents. It contains **147 nodes, four Telegram triggers and three safety API calls**. Two API copies retain environment-token expressions. The newest copy has the correct tunnel URL and a real Header Auth reference, but its JSON body mode/envelope is missing and it contains an empty body-parameter row. The export does not include published-version IDs, so it cannot establish which graph version handles production messages.

This confirms repeated imports appended nodes to an occupied canvas. A clean replacement was generated as **`n8n/cloud-clean-workflow.json`**, using the unique configured Telegram and Header Auth references from the supplied export. The builder now recovers configured credentials from suffixed node copies and rejects multiple distinct selections. Its **five focused Cloud tests passed** after this change.

The clean artifact was independently inspected: **six nodes, one Telegram trigger, one API call**, the correct fixed HTTPS URL, Header Auth reference matching the supplied export, no manual headers, the canonical JSON actor/message body, the configured user allowlist, and no current API token in the file. SHA-256: `3cd70b62f35fd6ad458adeea491ba00c54ef898320696da8e09bf05f7ed7c11e`. The user imported this into a **new, empty workflow**. Credential references did not reveal their stored values; token matching needed the live test. The missing body configuration was separate from the 401, which occurs before backend body validation.

The user then supplied a new Cloud workflow, **`aziR3j2howTEhXLm`**, and another unavailable reply. The corresponding unmarked POST at **12:42:54 UTC** returned **401**. A temporary diagnostic relay (`auth-relay.mjs`) was started on `127.0.0.1:3002`, forwarding to the same backend on port 3001. It preserves the incoming Authorization value and body and logs only presence/length/format/match flags. It does not insert a credential on behalf of the client.

At **12:52:57 UTC**, three public relay checks passed: missing Authorization → 401; the correct value under a wrong header name → 401 with the expected safe diagnostic flag; correct Authorization → 200 `case_created`. A scan found no API token in the relay audit. The user temporarily switched to the diagnostic URL and sent `/case_new`.

**Exact authentication cause identified at 12:56:09 UTC:** the unmarked Cloud POST had one Authorization header, length **43**, and diagnostic state **`bearer_prefix_missing`**. This classification is emitted only when the received value equals the current backend token exactly, without the required `Bearer ` prefix. The user corrected Header Auth to store the full 50-character value (prefix plus token), saved and published. No current Cloud API token value was printed or logged.

### Successful live Telegram outcome

| Backend timestamp (UTC) | API result | User-confirmed Telegram result |
|---|---|---|
| **12:59:27.451** | 200 `case_created`; relay reports one matching Authorization header, length 50 | At user-displayed **14:59**, the bot returned `Synthetic case created` with a case UUID and the clinical safety-hold footer. |
| **13:03:24.204** | 200 `case_incomplete` through the restored original URL | At user-displayed **15:03**, checking that same case returned the expected incomplete-case status and the safety-hold footer. |

The backend also received an additional unmarked 200 `case_created` at **13:02:51.816 UTC**. No relay request followed the 12:59 creation, corroborating that the user restored the original URL before the existing-case check. The same in-memory case remained accessible across that URL change.

**Evidence scope:** user-provided Telegram replies are corroborated by timestamped backend and sanitized relay audits. No authenticated n8n Cloud execution ID or raw Telegram API delivery receipt was retrieved. These observations establish the basic live synthetic case/status round trip, not complete clinical functionality or a persistent deployment.

The diagnostic relay stopped at **13:05:20 UTC**; both relay processes exited. The original backend and primary tunnel remained running, and their public `/health` returned 200 after cleanup. `finalize-telegram.mjs` checked the paired results, route restoration, process cleanup and **13 evidence/import files with zero current-token matches**, then saved `telegram-verification.json`.

### Cloud artifact and configuration correction

- `n8n/build/cloud-export.mjs` now builds a six-node **Clinova Phase 1 Cloud** import from the canonical graph and copies only credential references from the downloaded file.
- The local artifact, `n8n/cloud-ready-workflow.json`, contains the supplied numeric Telegram ID in its administrator-configured allowlist. It is ignored by Git and requires no Cloud Variables subscription.
- API authentication uses **Generic Credential Type → Header Auth**. Earlier instructions to store the API token in `$vars` are superseded; the token belongs in the credential form and must match the protected backend value.
- The fixed private-user IF filter, restricted renderer, disabled recommendation behavior and `none` execution-data defaults are retained. Publishing the imported version is required; autosaving a draft does not replace the production route.
- `node --test tests/n8n-cloud.test.js tests/workflow-integration.test.js tests/phase1-safety.test.js`: **48 passed**. These include denied/group/voice/callback/mismatched senders, blocked environment access, empty allowlists, credential-reference-only output, and preservation of the restricted graph. The November 2 full-suite result remains the separate historical **126-test** result.

### Actual public API checks

At **2026-11-04T11:25:08Z**, the audited wrapper around the actual `createSafetyServer` / `createWorkflowService` modules was running on `127.0.0.1:3001`. Portable **cloudflared 2026.10.7**, verified against its release SHA-256, provided a `trycloudflare.com` HTTPS URL. This was the user-requested local test tunnel, not a persistent hosted deployment.

| Public HTTPS request | Observed result |
|---|---|
| `GET /health` | 200, `status: ok`, `clinical_recommendations: disabled`; also checked through the web-fetch tool |
| `POST /v1/workflow/events`, no token | 401, `service_unavailable` |
| Same endpoint, wrong token | 401, `service_unavailable` |
| Matching token, unlisted actor | 400, `invalid_input` |
| Matching token, configured private actor, `/case_new` | 200, `case_created` with a case UUID |

The actual returned case response was passed through the exported renderer as JavaScript and produced the expected case-created text plus the safety hold. This checked the public API and renderer, **not n8n Cloud execution or Telegram delivery**. All POST entries at the initial **11:25 UTC** checkpoint were agent-marked probes. Later unmarked requests reached the API but failed authentication, as recorded above.

The Cloud import was rebuilt with the working tunnel URL. Its SHA-256 was `561ec7d66e7b51087d3873b4a87ea8fcbbf02cb390f58604400bbd324abd0c0e`; a direct check found no current API token in the artifact. The earlier scratch copy of `cloud-ready-workflow.json` was also refreshed.

### Handoff and lifecycle

Runtime files are in `C:\Users\Administrator\AppData\Local\Temp\opencode\phase1-cloud\`:

- `runtime-state.json`: current tunnel URL, stage and process IDs, without the token.
- `public-verification.json`: the public HTTP result summary and artifact hash.
- `telegram-verification.json`: the final live case/status result, evidence method, restored URL and diagnostic cleanup checks.
- `http-audit.jsonl`: response status/timing and agent-probe classification; no request bodies or authentication headers.
- `api-header-value.txt`: local-only Header Auth value for the user to copy into n8n. Do not paste it into chat or commit it.

The original backend and tunnel are **left running for further synthetic testing**. The active Cloud workflow is `aziR3j2howTEhXLm`; the API endpoint is `https://half-automatically-leading-dealing.trycloudflare.com/v1/workflow/events`. At handoff the supervisor/backend/tunnel PIDs were `1224` / `2396` / `15248`. Use the state file for current values. Stop the owned session with:

```powershell
node "C:\Users\Administrator\AppData\Local\Temp\opencode\phase1-cloud\cloud-test.mjs" stop
```

The same script accepts `status`, `start`, and `verify`. A new session rotates the token and changes the tunnel hostname, requiring an updated import and credential. The export helpers now prefer the cleaned workflow as their source, preserving its selected credential references rather than returning to the legacy placeholder. Both `cloud-clean-workflow.json` and `cloud-ready-workflow.json` are local-only import artifacts. Detailed setup steps are in [CLOUD_SETUP.md](CLOUD_SETUP.md).

The diagnostic relay (former PIDs **9108 / 11108**) is **stopped**. Its final state is in `relay-state.json`, sanitized requests in `relay-audit.jsonl`, and probe evidence in `relay-verification.json`. Its shutdown command, already executed, is:

```powershell
node "C:\Users\Administrator\AppData\Local\Temp\opencode\phase1-cloud\auth-relay.mjs" stop
```
