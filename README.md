# Clinova

Clinical pharmacist decision-support foundation. **Not validated for clinical use. Do not enter real patient data.** Clinical recommendations remain disabled. The repository's Telegram workflow is inactive; Stage 1 was accepted by the operator on 2026-11-08, with Cloud delivery operator-reported rather than independently verified. See the [current state](docs/project/CURRENT_STATE.md).

## Requirements and commands

Node.js 20 or newer. The direct Postgres foundation uses `pg` (the only new runtime dependency); migration tests use PGlite development dependencies. `npm test` is offline and needs no database or Cloud credentials.

```sh
npm ci
npm test
npm start
# Separate terminal:
curl http://localhost:3000/health
```

The unchanged default server exposes only `GET /health`. The separate synthetic-only safety runtime (`npm run start:safety`) now requires protected Bearer/HMAC configuration and a separately provisioned, least-privilege direct Postgres login. It verifies signed workflow assertions and requires database readiness before case operations. `/health` stays database-free; `/ready` is Bearer-gated. **Cases and replay state are still process-local, not persistent.**

Follow the [Stage 1 runbook](docs/phase1.5-stage1-runbook.md) and [verification/blocker record](docs/phase1.5-stage1-verification.md). Run `npm run test:postgres` explicitly only after approved local provisioning and protected runtime configuration; it fails rather than skipping missing configuration. Database privilege changes, resets and workflow publication remain separate operator gates. See [Phase 1 integration](docs/phase1-integration.md) for the unchanged commands/statuses. Never commit credentials.

## What's included

- `src/calculations/patient-renal.js`: deterministic adult IBW, adjusted weight and renal estimates with explicit clinician-selected inputs and safety checks.
- `src/patient/extraction.js`: multi-message, evidence-linked AI extraction validation. The optional OpenAI adapter is not enabled in the Phase 1 workflow. See [patient engine documentation](docs/patient-engine.md).
- `src/integrations/rxnorm-service.js`: exact and ambiguity-aware RxNorm normalization, batch support, caching and retries. Used by the separate synthetic-only safety API; see [RxNorm documentation](docs/rxnorm.md). The legacy candidate lookup remains in `rxnorm.js`.
- `src/integrations/labels/`: candidate-only OpenFDA/DailyMed retrieval; see [label retrieval](docs/drug-label-retrieval.md).
- `src/interactions/engine.js`: pair engine without a configured interaction data source; see [interaction limitations](docs/interactions.md).
- `src/safety/response.js`: fail-closed patient-specific dose gate.
- `supabase/migrations/`: clinical database, provenance, role-specific RLS, confirmation and audit migrations. They are applied only when a project operator runs the migration commands.
- `supabase/seed.sql`: clearly labeled synthetic development-only placeholders.
- `src/db/supabase.js`: user-scoped PostgREST utilities; not connected to the health server. They need Supabase and do not work with the local PostgreSQL database.
- `src/security/actor-assertion.js`, `src/db/config.js`, `src/db/postgres.js`, `src/api/runtime.js`: signed ingress and a verified-TLS, bounded-pool database foundation, separate from the clinical PostgREST adapter. No case schema or repository is added.
- [Local PostgreSQL with pgAdmin](docs/local-postgresql.md): `db/local/` holds the setup and access-check scripts for local development.
- [Database architecture](docs/database.md) and [Supabase setup](docs/supabase-setup.md).
- `docs/` and `n8n/`: safety decisions and an inactive synthetic-only workflow, including deliberate deviations from the supplied blueprint.
- `tests/`: automated tests. They are engineering checks, not clinical validation.

See the approved [safety contract](docs/project/SAFETY_CONTRACT_DRAFT.md), [clinical safety](docs/clinical-safety.md) and [architecture](docs/architecture.md) before extending this project. No actual patient data should be used until a full clinical, privacy and security review is complete.
