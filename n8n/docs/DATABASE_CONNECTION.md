# Clinova Workflow — Database Connection Guide

## Current Stage 1 boundary

The seven-node Cloud workflow calls the **safety API**, not Supabase/Postgres. Only the backend owns the direct `pg` connection, protected runtime-role password, verified TLS policy, bounded pool and transaction-local actor. n8n receives no database, migration or pharmacist credentials. Its separate Header Auth and Crypto credentials authenticate transport and workflow assertions.

Follow [backend database architecture](../../docs/database.md) and the [Stage 1 operator runbook](../../docs/phase1.5-stage1-runbook.md#4-local-database-provisioning--operator-only). Provision `clinova_runtime` out of band with no memberships/ownership/DDL/TEMP/application-table privileges; run `npm run test:postgres` explicitly on an approved disposable local stack. Readiness is a catalog/privilege foundation check, **not** case persistence or case RLS. The explicit local suite passed 1/1 on 2026-11-08 (PostgreSQL 17.11) and operator negatives passed 15/15; the operator accepted Stage 1 the same day, with signed delivery operator-reported in the [evidence record](../../docs/phase1.5-stage1-verification.md).

## Historical clinical workflow — do not deploy for Stage 1

**All remaining pharmacist JWT, static-data session, bootstrap SQL and clinical-table instructions below are archived, disconnected and inapplicable to Stage 1.** Do not use them as a fallback or copy their secrets into the signed workflow/backend. They do not establish Telegram actor isolation; database owners/platform operators can still bypass or alter RLS despite historical wording about service-role revocation.

Historical target: the project's Supabase instance (set via `SUPABASE_URL`), clinical schema from `D:\Clinova\supabase\migrations\20261031000200_clinical_database.sql` (+ foundation migration).

## 1. Why the bot does not use the service role

The clinical migration **revoked all privileges from `service_role`** on every clinical table. Bot queries must therefore run as an *authenticated Supabase user* carrying the `pharmacist` role. This is deliberate: the pharmacist role is the only identity allowed to touch drafts, feedback, and confirmations, and nothing else (no keys, no other bots, no service processes) may bypass RLS.

## 2. The bot session (s08 "Auth Session (X)" nodes)

Each DB branch starts with an Auth Session code node that:

1. Reads `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PHARMACIST_EMAIL`, `SUPABASE_PHARMACIST_PASSWORD` from server env.
2. Posts to `POST {SUPABASE_URL}/auth/v1/token?grant_type=password` (cached sessions reuse `grant_type=refresh_token`; a failed refresh silently retries with a password grant).
3. Stores `(access_token, refresh_token, expires_at)` in **workflow static data** keyed by Supabase URL — so the JWT is obtained once and reused for hours.
4. Outputs `pharmacist_jwt`, `supabase_url`, and `supabase_anon_key` downstream; on any failure it outputs `auth_failed: true` and the branch stops (fail closed) with a system-error message.

## 3. PostgREST call pattern (all `httpRequest` DB nodes)

All Supabase REST nodes in the workflow use these headers:

```
Authorization: Bearer {{ pharmacist_jwt }}
apikey: {{ supabase_anon_key }}
Content-Type: application/json
```

- Reads: `GET ...?select=...` (e.g. `clinical_drugs?rxcui=eq.<rxcui>&order=version.desc&limit=1`).
- Inserts: `POST ...` with `Prefer: return=representation, resolution=ignore-duplicates`.
- Updates: `PATCH ...?id=eq.<id>` with consented fields only.
- Writes are configured `noRetry`; reads/external fetches retry twice.

## 4. Tables used by the bot

| Table | Bot usage | RLS context |
|---|---|---|
| `clinical_drugs` | read current row (version desc), insert AI drafts, patch draft fields, confirm verification | pharmacist read/insert/update — update restricted to `verification_status = 'draft'` |
| `drug_interactions` | read interaction pairs by rxcui filter | pharmacist read |
| `pharmacist_feedback` | insert AI-snapshot feedback + curator proposals + ack votes; update review status only via RPC | pharmacist read/insert |
| `clinical_queries` | insert full query audit log (payload, calculations, reply) | pharmacist read/insert, owner-scoped |
| `drug_source_records` | insert AI source snapshot (`Log AI Source Snapshot`) with excerpts + provenance | pharmacist read/insert |
| `clinical_confirmations` | used by the `confirm_clinical_record` RPC internally | — |
| `clinical_audit_log` | written by triggers; administrator read | not written by the bot |

## 5. Required bootstrap: grant the pharmacist role

The bot's Supabase user must have the `pharmacist` role in `public.clinova_roles` or **every** DB call will fail (policies call `clinova_has_role('pharmacist')`). The table's own policies only let `administrator`-roled users modify rows, so the row must be inserted through the **Supabase SQL Editor** (run as `postgres`, which bypasses RLS):

```sql
-- 1. Create the bot user with a real password (must match SUPABASE_PHARMACIST_PASSWORD):
--    Dashboard → Authentication → Add user (keep "Auto Confirm User" ON),
--    or via SQL with an arbitrary uuid:
select id, email from auth.users where email = 'the-bot-user@example.com';

-- 2. Insert the role row using the auth user's uuid:
insert into public.clinova_roles (user_id, role)
values ('<bot-user-uuid-from-step-1>', 'pharmacist')
on conflict (user_id, role) do nothing;
```

Verification from the SQL editor:

```sql
select * from public.clinova_roles where role = 'pharmacist';
```

If the row is missing, the Auth Session node itself still succeeds (it only validates credentials), but the first table read will fail with an empty/403-ish response and the workflow surfaces `Database Read Failed?` → system error — which is the intended fail-closed behavior.

## 6. RPC signatures used

| RPC (PostgREST `POST /rest/v1/rpc/...`) | Call site | Body built by the workflow |
|---|---|---|
| `confirm_clinical_record` | `Confirm Draft Verification` | `{ p_entity_type: 'clinical_drugs', p_id: <draft id>, p_expected_updated_at: <fresh updated_at>, p_confirm: true, p_review_note: <pharmacist comment ≤ 500 chars> }` |
| `review_pharmacist_feedback` | `Mark Feedback Accepted` / `Mark Feedback Rejected` | `{ p_id: <feedback id>, p_decision: 'accepted' \| 'rejected', p_confirm: true }` |

`confirm_clinical_record` is an **optimistic lock**: if the draft's `updated_at` changed between `Get Fresh Draft` and the confirm call (e.g. another pharmacist acted concurrently), the RPC raises "Draft changed or is already verified" and the review branch stops with a "Review blocked" answer — nothing is partially published. The workflow checks round-trip (`Extract Patched And Fresh Draft` requires the fresh `updated_at` ≠ before-value) before even calling the RPC.

## 7. Immutability rules enforced upstream

- `verified` rows: update policy itself demands `verification_status = 'draft'`, so a verified drug cannot be patched even if bot logic failed; s32/s40 additionally refuse curator work on non-draft rows before any write attempt.
- Feedback rows transition `pending → accepted/rejected` **only** via `review_pharmacist_feedback`; the bot never PATCHes `review_status` directly.
- Trigger-maintained `clinical_audit_log` entries exist for writes; do not disable those triggers.

## 8. Session/network checklist

- Password grant requires the bot user to be **Auto Confirm** (no email confirmation step) in Supabase Auth.
- The n8n server egress must allow: `{SUPABASE_URL}`, `api.openai.com`, `api.fda.gov` (OpenFDA), `dailymed.nlm.nih.gov`, `rxnav.nlm.nih.gov`, `api.telegram.org`.
- JWT expiry: s08 refreshes automatically ~1 minute before expiry; a hard invalid refresh falls back to password grant; total failure ⇒ `auth_failed` and the branch ends with a system error notice. No clinical answer is ever produced without a working pharmacist session.
