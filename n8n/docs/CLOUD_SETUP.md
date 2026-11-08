# Signed Stage 1 on n8n Cloud — synthetic data only

## Mandatory live capability stop gate

Before implementation/deployment, confirm the actual Cloud version, Crypto **v2**, credential type `crypto` with `hmacSecret`, independently checked credential-backed HMAC, normal-export reference-only credentials and disabled execution persistence. Follow the [live preflight procedure](../../docs/phase1.5-stage1-runbook.md#5-live-cloud-capability-and-credential-preflight), including the non-secret Code crypto probe. If the selected credential mechanism or required retention controls cannot be verified, **stop**. Never sign in Code using a key from `$env`, `$vars`, Variables or node parameters; there is no unsigned fallback.

The seven-node artifact uses non-secret allowlists, an HTTPS backend, Header Auth for Bearer and a separate Crypto credential for HMAC. No Variables subscription is required. Both manual/progress persistence restrictions are generated based on operator-reported Cloud 2.45.7 support; actual deployment enforcement still needs verification. See [Stage 1 evidence and blockers](../../docs/phase1.5-stage1-verification.md). Clinical recommendations remain disabled; cases are not persisted.

The [November 4 runtime report](PHASE1_RUNTIME_TEST_REPORT.md) preserves a successful **unsigned six-node** Telegram smoke test, including the missing `Bearer ` prefix repair. It does not establish signed Stage 1 delivery or current temporary-server availability.

## Build an instance-specific import

Keep the operator-provided **normal** current workflow export as a read-only input. If `n8n/cloud-current-workflow.json` already exists, preserve it and use a separately named protected input. Never export decrypted credentials or retain signed execution data. From the repository root, with a **new** output path:

```powershell
node n8n/build/cloud-export.mjs --source "n8n/cloud-current-workflow.json" --pharmacist-ids "<numeric Telegram user ID>" --backend-url "https://<safety-api-host>" --output "<new protected output path.json>" --expect-unconfigured-actor
```

`--pharmacist-ids` and optional `--query-ids` accept comma-separated canonical positive user IDs, up to 20 digits. The default output is `n8n/cloud-ready-workflow.json` (Git-ignored). Existing outputs are never overwritten; choose a new protected location outside Git rather than changing ignore rules or deleting earlier exports. The builder starts from the canonical seven-node graph and copies only unambiguous `{ id, name }` references, including Header Auth and Crypto v2 HMAC references from suffixed imports. It never copies the downloaded graph, credentials' data or pins. Conflicting selections fail rather than being guessed.

Use `--expect-unconfigured-actor` **only** when the source has no selected actor credential. The artifact then has `meta.unconfiguredActorCredential: true`, and the CLI prints `actor-assertion-credential-unconfigured`. Exact shared placeholders are `REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL_ID` / `REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL`. Select the real Crypto credential in the unpublished workflow later; this flag is not a deployment bypass.

| CLI exit | Meaning |
|---|---|
| 0 | Export written and actual actor-credential state matches the expectation. Not proof of working credentials or permission to publish. |
| 2 | Export written, but configured/unconfigured actor state differs from the expectation. Resolve before proceeding. |
| 1 | Export error, including invalid input or any existing output. Only the fixed error label is printed. |

Without `--backend-url`, HTTP uses `https://clinova-backend.invalid/v1/workflow/events`; configure the approved reachable endpoint before testing. The CLI never takes a Bearer token, HMAC key or DB password argument. Lists are configured in the decoder's `getenv()` function; empty lists admit nobody.

## Import first; publication is a separate approval

1. Preserve the old workflow/export. Do not change its publication or webhook until the operator approves the cutover. A historical `cloud-clean-workflow.json` is not the current signed artifact.
2. Create a **new workflow with an empty canvas**, import the newly generated JSON and leave it **unpublished/inactive**. Occupied-canvas imports can append renamed copies; the earlier 147-node/four-trigger/three-API incident made node selection ambiguous.
3. Confirm exactly these seven nodes:
   - `Telegram Trigger`
   - `Decode Incoming Update`
   - `Private Authorized Message?`
   - `Sign Actor Assertion`
   - `Call Phase 1 Safety API`
   - `Render Restricted Status`
   - `Send Phase 1 Safety Hold`
4. Select Telegram on both Telegram nodes; select **Crypto** on the signer only and **Header Auth** on HTTP. The backend HMAC key must match the credential's exact UTF-8 characters and differ from the Bearer token. Use the [credential procedure](CREDENTIALS_SETUP.md), never exported key values.
5. Verify IF true → signer → HTTP; signer is HMAC/SHA256, nonbinary, hex, value `={{ $json.actor_canonical }}`, property `actor_signature`, stop-on-error and no retries. Keep **all five assertion headers**, original **Send Body → JSON → Using JSON** envelope, HTTP timeout 35 seconds, `neverError` and no automatic HTTP retry. False IF still goes directly to the restricted renderer.
6. Confirm no pins/static signed payloads and `saveDataSuccessExecution: none`, `saveDataErrorExecution: none`, `saveManualExecutions: false`, `saveExecutionProgress: false`. Inspect the normal export for references only. Verify webhook authentication, restricted editor/credential access and backend readiness; do not enable saved execution payloads for debugging.
7. Complete required local SQL and failure checks, then **ask for operator publication approval and wait**. Only under that approval retire the old webhook owner and publish/activate the intended signed version. Saving edits changes a draft, not the production Telegram route.
8. Keep only one approved published workflow per bot. Another workflow or manual “Listen for test event” can replace Telegram's single webhook. Do not start a competing listener to troubleshoot production.

The generated name is **Clinova Phase 1 Cloud**. The original workflow name alone does not identify its contents: the downloaded file named “Clinova Phase 1 Safety Hold” contained the legacy full-assistant graph.

## Connect the safety API

`Call Phase 1 Safety API` uses:

- Method: `POST`
- URL: `https://<safety-api-host>/v1/workflow/events`
- Authentication: **Generic Credential Type → Header Auth**
- Credential header Name: `Authorization`
- Credential header Value: `Bearer <matching backend token>`
- Explicit Send Headers: the five `X-Clinova-Actor-*` expressions from [node configuration](NODE_CONFIGURATION.md#current-seven-node-stage-1-configuration). **Remove only the manual Authorization expression**, not these assertion headers; Header Auth is the Cloud Bearer source.

The backend must run the composed `npm run start:safety` with protected API/HMAC settings and dedicated direct-Postgres configuration from the [runbook](../../docs/phase1.5-stage1-runbook.md#2-protected-backend-configuration). Startup refuses to listen unless role/TLS/readiness checks succeed. The allowlist must include the Cloud users. n8n must never receive the database password. Health-only `npm start` does not implement this endpoint.

From Cloud, `127.0.0.1` refers to the Cloud host, not the developer's PC. Use a reachable HTTPS backend URL; the n8n editor URL and Supabase URL are not this API. Its unauthenticated `GET /health` should return:

```json
{"status":"ok","clinical_recommendations":"disabled"}
```

A healthy endpoint establishes neither authentication nor database readiness. Check Bearer-authenticated `GET /ready` with a protected in-process client before publication, without logging headers. It must return HTTP 200 and the same fixed fields; 401/503 is not readiness. It checks the database foundation, not case persistence. Store both authentication secrets in their separate n8n credentials/protected backend configuration, never Variables or exported parameters.

## Verify a synthetic round trip

Only after publication approval, send `/case_new` in the allowlisted private chat, then `/case <returned-id> check`. Plain `test` is not a case command. Require a matching **backend HTTP/structured status** and a separate **restricted Telegram reply**; do not infer either from workflow `success`.

| Bot response | Meaning / next check |
|---|---|
| `Synthetic case created: <UUID>` followed by the hold | Expected case-creation response. Verify the matching execution reached the API and Telegram send node. |
| `Service unavailable or response invalid` followed by the hold | Could be the gate's false branch, a request/credential failure, or an invalid backend response. Check the IF branch and HTTP node result. The hold alone does not establish backend success. |
| `Input not accepted` followed by the hold | The backend rejected the actor or command. Confirm the backend allowlist and exact command. |
| `⛔ Access denied` with the clinical pharmacy team wording | Historical legacy text, not the current seven-node renderer. Check the published version and webhook owner. |
| No reply | Check publication/trigger status, the webhook owner, and the Telegram send result. |

**Do not save/pin signed execution data, even for debugging.** Use sanitized in-memory observations: check name, branch/call counts, HTTP/status class, reply-pass boolean and an execution identifier if available. Never share a key, signature, full headers, message text, raw node error or execution export. Verify denied/private-mismatch/voice/callback paths cause no HTTP call, signer failure stops before HTTP, duplicate signed POSTs are rejected without freeing their keys and backend 401/503 cannot produce case success. The send node's `continueRegularOutput` means workflow `success` is not delivery evidence. If observability cannot establish the required facts without retaining payloads, record a blocker.

For outages, coordinated key rotation, loss of temporary cases/replay on restart and the wait of strictly more than twice the configured skew before reopening, follow the [runbook](../../docs/phase1.5-stage1-runbook.md#7-outage-recovery-and-coordinated-rotation). Never restore an unsigned backend or disable database readiness.

References: [n8n import/export](https://docs.n8n.io/workflows/export-import/), [saving and publishing](https://docs.n8n.io/workflows/publish/), [HTTP credentials](https://docs.n8n.io/integrations/builtin/credentials/httprequest/).
