# Clinova

Clinical pharmacist decision-support foundation. **Not validated for clinical use. Do not enter real patient data.** No Telegram bot, clinical API, dosing recommendations, AI integration or pharmacist review interface is active yet.

## Requirements and commands

Node.js 20 or newer. Runtime code has no external dependencies; database tests use PGlite development dependencies.

```sh
npm ci
npm test
npm start
# Separate terminal:
curl http://localhost:3000/health
```

The server exposes only `GET /health`. `PORT` and `HOST` are optional; see `.env.example`. Never commit credentials.

## What's included

- `src/calculations/patient-renal.js`: deterministic adult IBW, adjusted weight and renal estimates with explicit clinician-selected inputs and safety checks.
- `src/patient/extraction.js`: multi-message, evidence-linked AI extraction validation. The optional OpenAI adapter is not connected to the server. See [patient engine documentation](docs/patient-engine.md).
- `src/integrations/rxnorm-service.js`: exact and ambiguity-aware RxNorm normalization, batch support, caching and retries. Not connected to the server; see [RxNorm documentation](docs/rxnorm.md). The legacy candidate lookup remains in `rxnorm.js`.
- `src/integrations/labels/`: candidate-only OpenFDA/DailyMed retrieval; see [label retrieval](docs/drug-label-retrieval.md).
- `src/interactions/engine.js`: pair engine without a configured interaction data source; see [interaction limitations](docs/interactions.md).
- `src/safety/response.js`: fail-closed patient-specific dose gate.
- `supabase/migrations/`: clinical database, provenance, role-specific RLS, confirmation and audit migrations. They are applied only when a project operator runs the migration commands.
- `supabase/seed.sql`: clearly labeled synthetic development-only placeholders.
- `src/db/supabase.js`: user-scoped PostgREST utilities; not connected to the health server.
- [Database architecture](docs/database.md) and [migration setup](docs/supabase-setup.md).
- `docs/` and `n8n/`: safety decisions and future architecture, including deliberate deviations from the supplied blueprint.
- `tests/`: automated tests. They are engineering checks, not clinical validation.

See [clinical safety](docs/clinical-safety.md) and [architecture](docs/architecture.md) before extending this project. No actual patient data should be used until a full clinical, privacy and security review is complete.
