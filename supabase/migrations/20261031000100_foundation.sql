-- Foundation only: no patient data, published facts, review approval or RAG embeddings.
-- Access is denied to browser roles; backend access must be designed separately.
create extension if not exists pgcrypto;

create table public.drug_concepts (
  id uuid primary key default gen_random_uuid(),
  rxcui text unique check (rxcui ~ '^[0-9]+$'),
  display_name text not null check (length(trim(display_name)) > 0),
  created_at timestamptz not null default now()
);

-- A document represents a retrieved version/snapshot, not an assertion of truth.
create table public.source_documents (
  id uuid primary key default gen_random_uuid(),
  source_system text not null check (source_system in ('dailymed', 'openfda', 'other')),
  source_identifier text not null,
  source_url text not null check (source_url ~ '^https://'),
  document_version text,
  content_sha256 text check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  retrieved_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.evidence_passages (
  id uuid primary key default gen_random_uuid(),
  source_document_id uuid not null references public.source_documents(id) on delete restrict,
  section_name text not null,
  passage_text text not null check (length(trim(passage_text)) > 0),
  created_at timestamptz not null default now()
);

-- Extracted content remains a draft. Publication and pharmacist confirmation
-- are deliberately not implemented in this migration.
create table public.claim_drafts (
  id uuid primary key default gen_random_uuid(),
  drug_concept_id uuid not null references public.drug_concepts(id) on delete restrict,
  evidence_passage_id uuid not null references public.evidence_passages(id) on delete restrict,
  claim_text text not null check (length(trim(claim_text)) > 0),
  origin text not null check (origin in ('ai_extraction', 'manual')),
  created_at timestamptz not null default now()
);

-- Feedback is not evidence or approval; a future review workflow must explicitly
-- authorize reviewers and bind decisions to immutable content versions.
create table public.pharmacist_feedback (
  id uuid primary key default gen_random_uuid(),
  claim_draft_id uuid not null references public.claim_drafts(id) on delete restrict,
  author_id uuid not null references auth.users(id) on delete restrict,
  feedback_text text not null check (length(trim(feedback_text)) > 0),
  created_at timestamptz not null default now()
);

create index evidence_passages_source_idx on public.evidence_passages(source_document_id);
create index claim_drafts_drug_idx on public.claim_drafts(drug_concept_id);
create index claim_drafts_evidence_idx on public.claim_drafts(evidence_passage_id);
create index pharmacist_feedback_claim_idx on public.pharmacist_feedback(claim_draft_id);

alter table public.drug_concepts enable row level security;
alter table public.source_documents enable row level security;
alter table public.evidence_passages enable row level security;
alter table public.claim_drafts enable row level security;
alter table public.pharmacist_feedback enable row level security;
revoke all on public.drug_concepts, public.source_documents, public.evidence_passages, public.claim_drafts, public.pharmacist_feedback from public, anon, authenticated;
-- No policies: public/anon/authenticated cannot access any foundation tables.
-- Service-role credentials bypass RLS; they must never be exposed to clients.
