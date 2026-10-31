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

- `src/calculations/renal.js`: standalone adult Cockcroft–Gault and CKD-EPI 2021 estimates with explicit inputs and limitations.
- `src/integrations/rxnorm.js`: candidate lookup, requiring human confirmation. Not connected to the server.
- `src/safety/response.js`: fail-closed patient-specific dose gate.
- `supabase/migrations/`: clinical database, provenance, role-specific RLS, confirmation and audit migrations. They are **not applied** to a Supabase instance.
- `supabase/seed.sql`: clearly labeled synthetic development-only placeholders.
- `src/db/supabase.js`: user-scoped PostgREST utilities; not connected to the health server.
- [Database architecture](docs/database.md) and [migration setup](docs/supabase-setup.md).
- `docs/` and `n8n/`: safety decisions and future architecture, including deliberate deviations from the supplied blueprint.
- `tests/`: automated tests. They are engineering checks, not clinical validation.

See [clinical safety](docs/clinical-safety.md) and [architecture](docs/architecture.md) before extending this project. No actual patient data should be used until a full clinical, privacy and security review is complete.
