> **Current Phase 1 status:** The inactive workflow now calls the synthetic-only safety API and sends only restricted status text. Clinical recommendations remain disabled. Legacy clinical/review/voice nodes are absent from the current export; their historical snippets and documentation below are not deployment guidance. No actual n8n runtime or live integration has been verified. See `docs/phase1-integration.md`.

# Clinova Workflow — Testing Reference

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
Imported successfully into a scratch SQLite user folder (after installing the `sqlite3` native package n8n 2.45.7 lazy-loads); `workflow_entity` persisted **129 nodes / 129 connection entries** with the exact typeVersion census and the workflow name unchanged. This proves node types, typeVersions, parameter shapes and the connection graph are accepted by a current n8n build — it does **not** prove runtime behavior.

## 2. What is NOT yet verified (requires live environment)

Honest status: **the bot is import-ready, not yet operational.** Nothing below has run against live services.

1. Live Telegram round trip (webhook registration, bot receiving `message`/`callback_query`, HTML replies, inline-keyboard `callback_data` expressions).
2. Live Supabase session: password grant with the real project, `clinova_roles` bootstrap, actual reads/inserts/PATCHes, RPC calls.
3. Live OpenAI calls (router/structuring/decision/curator/transcription) including the OpenAI credential injection.
4. RxNav/OpenFDA/DailyMed live responses at full payload sizes.
5. End-to-end clinical query with a real pharmacist ID and the real decision-agent output path.
6. Webhook security posture of the final deployment (TLS proxy, rate limiting).

## 3. Go-live checklist (in order)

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

## 4. Regression harness commands

All sources live in the repo now: `D:\Clinova\n8n\build\` (42 snippet `.js` files, `harness.mjs`, `generator.mjs`, `wrapcheck.mjs`, `scan-refs.mjs`, `validate-workflow.mjs`).

```powershell
cd D:\Clinova\n8n\build
node wrapcheck.mjs      # all 42 snippets compile
node harness.mjs        # 28 logic tests, must print "0 failing"
node generator.mjs      # rebuilds D:\Clinova\n8n\clinova-workflow.json after snippet edits
node validate-workflow.mjs   # structural + leak audits
```

If any snippet is edited later: edit the `.js` file, re-run `wrapcheck.mjs` + `harness.mjs`, then **re-run `generator.mjs`** because the workflow JSON embeds the snippet code verbatim.
