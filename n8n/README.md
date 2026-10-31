# n8n workflow plan

No executable workflow is supplied yet. Do not import the attached blueprint as a clinical workflow: it assumes missing parameters and automatically verifies comments.

n8n is an orchestration layer only. Calculations, RxNorm integration, authorization and database operations, evidence matching, and clinical safety rules belong in reusable, independently tested services. Do not duplicate those decisions in n8n expressions or prompts.

Planned flow: authenticated Telegram webhook → validated intake and deduplication → clarify missing patient/drug details → service-based evidence retrieval and deterministic processing → safety gate → sourced response. A separate authorized review flow must show an exact immutable draft and require explicit pharmacist confirmation before publication. Workflow exports must not contain credentials; errors and execution data must not leak patient data. This design requires privacy and security review before patient use.
