# Clinova Workflow — Node Configuration Reference

File: `D:\Clinova\n8n\clinova-workflow.json`
Workflow name: **Clinova Clinical Pharmacy Assistant** · 129 nodes · executionOrder `v1` · webhookId `clinova-telegram-main` · tag `clinova`
Verified import: n8n **2.45.7** (`n8n import:workflow` + SQLite persistence; all 129 nodes and 129 connection entries survived, exact typeVersion census preserved).

Type census:

| Type | Count |
|---|---|
| `n8n-nodes-base.telegramTrigger@1.1` | 1 |
| `n8n-nodes-base.code@2` | 48 |
| `n8n-nodes-base.if@2.2` | 30 |
| `n8n-nodes-base.switch@3` | 2 |
| `n8n-nodes-base.telegram@1.2` | 23 |
| `n8n-nodes-base.httpRequest@4.2` | 25 |

Credential placeholders (assign your real credentials, names appear on all of these):

- `REPLACE_ME_TELEGRAM_CREDENTIAL` — `telegramApi`, on the trigger + all 23 Telegram nodes.
- `REPLACE_ME_OPENAI_CREDENTIAL` — `openAiApi`, on the 5 OpenAI HTTP nodes:
  `AI Router & Extractor`, `AI Structuring Agent`, `Clinical Decision Agent`, `AI Knowledge Curator`, `Transcribe Voice Audio`.

All Supabase nodes use **no credentials**; auth headers are built by expressions from the `Auth Session (X)` code nodes (`Authorization: Bearer <pharmacist_jwt>` + `apikey: <supabase_anon_key>`). All OpenFDA/DailyMed HTTP nodes are configured with `auth: none` — no Supabase JWT headers leak to third-party APIs.

---

## 1. Entry, access control, commands, voice

| Node (in wire order) | Type | Notes |
|---|---|---|
| Telegram Trigger | telegramTrigger | `message` + `callback_query` updates — only entrypoint. Needs Telegram credential + public HTTPS webhook URL. |
| Decode Incoming Update | code (s01) | Update dedupe (static data), allow-list via `PHARMACIST_TELEGRAM_IDS` / `CLINOVA_QUERY_TELEGRAM_IDS`, command detection, voice detection. Unknown users → `access_denied: true`. |
| Is Callback Query? | if | Routes callback payloads to the callback branch. |
| Access Denied? | if | True → Build Access Refusal Reply → Send Access Refusal (reply stops). |
| Command Detected? | if | True → Build Command Reply (s04) → Send Command Reply; `/start`, `/help`, unknown-command handling. |
| Voice Message? | if | True → Download Voice File → Transcribe Voice Audio (OpenAI `audio/transcriptions`, 90 s timeout, multipart `file` binary from the Telegram download) → Voice Transcript Ready? → Include Voice Transcript (s05) or Send Voice Failure. |

## 2. Router / clarification branch

| Node | Type | Notes |
|---|---|---|
| Build Router AI Request | code (s09) | Strict JSON-schema prompt; model `CLINOVA_ROUTER_MODEL` (default `gpt-4.1-mini`). |
| AI Router & Extractor | httpRequest | OpenAI chat completions; predefined OpenAI credential. |
| Parse Router Output | code (s10) | Reads `choices[0].message.content`; fails closed on `error`, sets `router_raw_error`. |
| Validate Patient Information | code (s11) | Unit-aware creatinine domain (`mg/dL` < 80; `umol/L` converted ÷ 88.4 to mg/dL < 80), nulls router self-conversions, `needs_more_info` vs `parsed`. |
| Route By Intent | switch | On `intent`: `clinical_query` → clinical branch; `knowledge_update` → curator branch; anything else → clarification. |
| Build Clarification Reply | code (s37) → Send Clarification | Covers unsupported intent, router parse failure, missing critical info; non-pharmacist `knowledge_update` attempts refused. |

## 3. Clinical query branch (pharmacist pipeline)

| Node | Type | Notes |
|---|---|---|
| Renal Function Assessment | code (s06) | CG + CKD-EPI 2021 ports; fail-closed gates (paediatric, pregnancy, dialysis, unknown stability, missing age/creatinine → no estimates). |
| RxNorm Normalizer | code (s07) | Exact → related → approximate RxNav lookups (all in one node via `helpers.httpRequest`); interaction pair filter string; OpenFDA URLs (+ `OPENFDA_API_KEY`) and DailyMed URL produced on the item. |
| Target Identity Exact? | if | False → Identity Notice Builder → Send Identity Notice (RxNorm candidates listed; no DB write). |
| Auth Session (Clinical) → Supabase Session OK? (Clinical) | code (s08) + if | Password-grant session with static-data cache; fail-closed on missing env/auth error. |
| Get Stored Drug Record | httpRequest | PostgREST `clinical_drugs?rxcui=eq.<target>&order=version.desc&limit=1`. |
| Extract Stored Drug Draft | code (s16 — **instance 1 "cache"**) | One s16 snippet serves two nodes; this instance is the pre-insert cache read. |
| Database Read Failed? → System Error Builder (Flow) → Send System Error | code (s41) | DB failure surfaces a system error, never a partial answer. |
| Stored Draft Available? | if | True → Prepare Label Context; false → external label fetch. |
| OpenFDA Label Search / OpenFDA Generic-Name Fallback / DailyMed SPL Search / Retrieve DailyMed SPL Document | httpRequest | Interaction-heavy external fetches, ordered fallback chain, no auth headers on any of them. |
| FDA Label Found? / FDA Generic Fallback Found? / DailyMed SPL Found? | if | Guard each fallback step. |
| DailyMed SPL Text | code (s13) | SPL XML → excerpt extraction incl. `[TABLE]` flattening. |
| Label Gap Builder → Send Label Gap | code (s39) | No labeled source anywhere → professional "no labeled source" reply, no AI structuring. |
| Prepare Label Context | code (s12) | Winner source detection (OpenFDA/DailyMed), bounded excerpts, provenance (set id/version/URL). |
| Build Structuring AI Request | code (s14) | ZERO-HALLUCINATION prompt; missing fields become the explicit placeholder `Not specified in this <source> - verify via Lexicomp/Trissel's`. |
| AI Structuring Agent | httpRequest | OpenAI structured output. |
| Validate Structured Record | code (s15) | Schema + identity enforcement (rxcui/generic_name pinned to RxNorm, verification_status forced to `draft`). |
| Structured Record Valid? | if | False → Label-style refusal path (no store). |
| Store AI Generated Draft | httpRequest | PostgREST insert of the draft row (`Prefer: return=representation`, `resolution=ignore-duplicates`). |
| Retrieve Fresh Record → Extract Fresh Stored Draft | httpRequest + code (s16 — **instance 2 "fresh"**) | Re-reads the row post-insert; the fresh-read instance discriminates via `$('Store AI Generated Draft')`. |
| Fresh Draft Stored? → Snapshot Needed? | if | Insert path triggers the AI source snapshot. |
| Log AI Source Snapshot | httpRequest | PostgREST insert into `drug_source_records` (excerpts + provenance audit copy). |
| Prepare Clinical Context | code (s17) | Assembles patient/renal/identity/drug_record plus the **verbatim dose gate**: "Patient-specific dosing is not available: clinical requirements, applicable source evidence and safety review have not been validated." |
| Query Stored Interactions | httpRequest | PostgREST `drug_interactions` with the s07 `or=` pair filter; single-drug queries query a id/limit=1 stub URL. |
| Map Interaction Results | code (s18) | Engine-out records demoted to `unverified` with claim preservation; absences → "no stored interaction record". |
| Build Decision AI Request | code (s19) | Hard rules: never recalc renal, never patient-specific dose, interactions only from engine, badge first line, self-check booleans in schema. |
| Clinical Decision Agent | httpRequest | OpenAI structured output. |
| Assemble Final Response | code (s20) | Enforces self-check; any failure → deterministic raw-source fallback reply (starts with the verification badge, reuses s17/s18 refs). |
| Send Clinical Response | telegram | HTML parse mode reply to the user chat. |
| Build Clinical Query Log → Auth Session (Logging) → Store Clinical Query Log → Extract Logged Query Id | code (s21, s08, httpRequest, code (s22)) | Append-only audit log of the whole case (`clinical_queries`). |
| Feedback Buttons Allowed? → Send Feedback Buttons | if + telegram | Buttons only for pharmacists with an insertable query and a stored drug id (`qa:{query_id}:{drug_id}:ok|fix`). |

## 4. Knowledge update (curator) branch

| Node | Type | Notes |
|---|---|---|
| Curator Authorized? | if | False → Build Curator Refusal (s42) (Send Clarification-style answer; no API cost). |
| Auth Session (Curator) → Supabase Session OK? (Curator) | code (s08) + if | Same session machinery. |
| Identify Correction Drug | code (s31) | Exact-only RxNorm identity for the corrected drug; ambiguous → candidates surfaced. |
| Correction Identity Exact? → Curator Block Builder → Send Curator Block | if + code (s40) | Blocks when not found/verified-draft-eligible problem: not found, verified (immutable), or empty input. |
| Get Current Drug Record → Extract Curated Draft | httpRequest + code (s32) | Load existing `clinical_drugs` row for the rxcui. |
| Record Exists? / Record Is Curatable Draft? | if | Verified rows are immutable — refuse with explanation. |
| Build Curator AI Request | code (s33) | VERBATIM `pharmacist_correction_text` + original bot message; "NEVER touch verification" hard rule. |
| AI Knowledge Curator | httpRequest | OpenAI structured output. |
| Validate Curator Output | code (s34) | Whitelist: `dosage_data`, `preparation_dilution`, `stability_data`, `renal_hepatic_adjustment`, `contraindications`, `clinical_notes_append`; forbid `rxcui`/`verification_status`/unknown fields; empty-object proposals rejected. |
| Curation Valid? → Build Feedback Proposal → Store Pharmacist Feedback → Extract Stored Feedback Id | code (s35) + httpRequest + code (s36) | Creates `pharmacist_feedback` (status pending) — **nothing is written to the drug table** without approval. |
| Telegram Knowledge Update Confirmation | telegram | "✅ Recorded for review" confirmation to the pharmacist. |

## 5. Callback branch (votes + review)

| Node | Type | Notes |
|---|---|---|
| Decode Callback Intent | code (s03) | Parses `qa:...:ok|fix`, `kfa:{id}`, `kfr:{id}`; non-pharmacist review callbacks → `blocked` → Answer Refused Callback. |
| Split Callback Action | switch | `qa_ok` → vote path; `qa_fix` → Answer Correction Nudge + Send Correction Guidance; `kfa`/`kfr` → review path; `unknown` → Answer Refused Callback. |
| Build Feedback Vote → Auth Session (Feedback) → Store Pharmacist Vote → Build Feedback Report → Answer Vote Callback | code (s23) + code (s08) + httpRequest + code (s24) + telegram | Inserts acknowledgement vote (`confirms_correct` / `requests_correction`); callback answered via `queryId`. |
| Answer Vote Callback (Error) · Answer Review Callback (Error) | telegram | answerQuery failures still must be answered. |
| Auth Session (Review) → Supabase Session OK? (Review) → System Error Builder (Review) → Send System Error (Review) | code (s08) + if + code (s41) | Review branch session + error surface. |
| Get Feedback Record → Extract Feedback Record | httpRequest + code (s25) | Row load; `already_reviewed` and error states block the pipeline (Review Blocked Builder). |
| Feedback Processable? | if | Blocks on non-pending states. |
| Is Approve Action? | if | `kfa` → approve path; `kfr` → **Mark Feedback Rejected** directly (nothing published). |
| Get Drug Draft For Review → Extract Approval Draft | httpRequest + code (s27) | Draft row load with `updated_at` captured before mutations. |
| Draft Applicable? → Merge Curation Into Draft | if + code (s26) | Whitelist merge of `suggested_changes`; identity/verification fields never patched; provenance stamp appended to `source_reference`/`clinical_notes`. |
| Patch Ready? → Apply Approved Curated Changes → Get Fresh Draft → Extract Patched And Fresh Draft | httpRequest ×3 + code (s28) | PATCH then re-read; round-trip check requires `updated_at` to change, else blocked. |
| Patch Applied? → Confirm Draft Verification → Mark Feedback Accepted | if + httpRequest ×2 | `confirm_clinical_record` RPC (optimistic-lock `p_expected_updated_at`) then feedback `review_pharmacist_feedback(p_decision: 'accepted')`. |
| Build Review Outcome Reply → Answer Review Callback + Notify Pharmacist Review | code (s29) + telegram ×2 | "Approved: draft merged and marked verified." answer + notice to the proposing pharmacist. |

## 6. Safety invariants baked into the graph

- **Dose gate is verbatim** (s17) and enforced again in s20 self-check — no patient-specific dosing ever leaves the bot.
- **Draft-first knowledge**: AI and curator outputs only ever insert drafts or pending feedback; verified rows are read-only and immutable.
- **Claim demotion**: stored interaction/label claims are re-labelled `unverified` downstream so nothing is presented as source-verified fact.
- **Fail-closed everywhere**: auth errors, DB errors, parse errors, and identity ambiguity all stop the chain with an explicit message — no degraded "best effort" answers.

## 7. Known structural notes

- The snippet file `s16_extract_stored_draft.js` intentionally powers **two** workflow nodes (`Extract Stored Drug Draft` = cache path, `Extract Fresh Stored Draft` = post-insert re-read) — the workflow executes each node at most once per run, which is why the instance split exists.
- DailyMed search responses are accepted as bare arrays or `{ data: [...] }` envelopes.
- Single-item Code nodes use the "Run Once for All Items" mode; several of them fetch context via `$('Node Name')` references instead of trusting HTTP-layer passthrough, because HTTP Request nodes replace the item payload with the response body.
