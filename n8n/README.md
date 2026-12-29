# n8n: Phase 1 safety integration

`clinova-workflow.json` is the **seven-node, inactive, synthetic-only Stage 1 artifact**. Authorized original private text passes the decoder/private gate, then a credential-backed Crypto v2 signer, before reaching the safety API with Bearer authentication and five assertion headers. All replies still pass the restricted status renderer. Clinical recommendations remain disabled. The backend requires a direct-Postgres readiness probe, but cases and replay remain process-local, not persistent.

Follow the mandatory [Cloud capability/credential preflight](../docs/phase1.5-stage1-runbook.md#5-live-cloud-capability-and-credential-preflight) and [current evidence/blockers](../docs/phase1.5-stage1-verification.md). The November 4 n8n/Telegram tests in the unchanged [historical runtime report](docs/PHASE1_RUNTIME_TEST_REPORT.md) were **unsigned Phase 1** tests, not proof of Stage 1 Crypto, SQL or signed delivery.

The workflow has no embedded renal, RxNorm, label-matching or clinical decision logic. `build/generator.mjs` rebuilds the export. The older `s06`, `s07`, `s12`, `s19`, `s20` and other legacy snippets remain for historical tests but are not in the exported graph. Do not use them as an alternative clinical pathway.

See [Phase 1 integration](../docs/phase1-integration.md) for the architecture, API contract, commands, test results, and remaining work. Do not enter real patient data or activate clinical processing until privacy, security and clinical validation are complete. An existing imported workflow is not changed by this repository update.

## Workflow Artifact Status & Legacy Exclusion

- **Canonical Stage 1 Artifact:** Only `n8n/clinova-workflow.json` (and instance-specific exports generated from it via `build/cloud-export.mjs` imported onto an empty canvas) represents the 7-node Stage 1 workflow accepted by the operator.
- **Legacy Combined Export (`n8n/Clinova Phase 1 Safety Hold.json`):** This file is a historical legacy artifact that was never accepted containing multiple independent trigger roots:
  1. An unverified legacy clinical pipeline reachable from `Telegram Trigger` (`Decode Incoming Update` → `AI Router & Extractor` → `Validate Patient Information` → `Renal Function Assessment` → `RxNorm Normalizer` → `Query Stored Interactions` → `Clinical Decision Agent` → `Assemble Final Response` → `Send Clinical Response`).
  2. A Phase 1 Safety Hold route reachable from `Telegram Trigger1` (`Decode Incoming Update1` → `Private Authorized Message?` → `Call Phase 1 Safety API` → `Render Restricted Status` → `Send Phase 1 Safety Hold`).
  Because this file contains legacy unverified clinical pathways and references cloud credentials, it is **strictly excluded** from Stage 1/Stage 2 deployment, must **never** be activated or imported, and is ignored from Git. The local copy was deleted on 2026-12-29 on the operator's instruction.

For Cloud, follow [Cloud setup](docs/CLOUD_SETUP.md). `build/cloud-export.mjs` builds a **new** instance-specific output using non-secret allowlists plus Telegram, Header Auth and Crypto credential references only. It refuses to overwrite existing exports. A placeholder signer is explicitly unconfigured. Do not save/pin signed execution data or enable automatic HTTP retries. Import only into an empty **unpublished** canvas; ask for separate operator publication approval after verification. Saving/importing is not publishing, and workflow `success` alone does not prove Telegram delivery. Keep one approved webhook owner per bot.
