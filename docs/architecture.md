# Architecture and delivery status

## Implemented foundation

- Health-only Node.js service; it accepts no clinical requests and does not connect to Telegram, Supabase, OpenAI, DailyMed or openFDA.
- Pure adult renal estimate functions, a fail-closed patient-specific dosing gate, and an RxNorm candidate-search adapter. These are not connected to the service.
- Local, unapplied Supabase migrations for clinical records, source snapshots, RLS, explicit pharmacist confirmation and audit. The query schema can hold sensitive information but must not be used for real patients before privacy review. There are no embeddings.
- Automated tests using Node's built-in test runner and mocked network responses.

## Intended direction

Telegram → authenticated n8n workflow → authenticated application service → validation/evidence/calculation/safety modules → Supabase. External APIs sit behind separate adapters. Responses must preserve product applicability and passage-level provenance. Future pgvector embeddings should reference evidence passage IDs, not replace source data or authorization. No real workflow export exists yet: see `n8n/README.md`.

## Release gates

Before clinical use: approved sources and licensed interaction coverage; product-specific evidence matching and versioning; safety-reviewed intake and unit conversion; deterministic tested decision rules; a reviewed, authenticated pharmacist approval interface; auditing; security, privacy and clinical validation; operational monitoring. An LLM is not a source or a clinical safety gate. Avoid sending patient data to third parties until privacy and contractual review is complete.
