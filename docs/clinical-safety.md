# Clinical safety and scope

This repository is **not validated for clinical use**. It cannot deliver patient-specific dose recommendations. The dose gate always fails closed. No patient data should be submitted or stored during this foundation milestone.

## Blueprint decisions

The attached blueprint is a design input, not an approved clinical specification. The following suggestions conflict with the project safety requirements and are intentionally excluded:

- Assuming height or converting creatinine based on its magnitude; units and all used inputs must be explicit.
- Choosing a Cockcroft–Gault weight automatically or using a non-female input as male. A clinician must explicitly select equation sex and the numeric weight and basis. The newer patient renal engine calculates IBW and adjusted weight only from explicit inputs, without automatically choosing a dosing weight.
- Treating AI-generated information or a pharmacist's reply as verified. An explicit pharmacist confirmation RPC is available in the migration, but no review interface is implemented. Feedback cannot become a published fact.
- Generating Lexicomp interaction grades or declaring no significant interactions without an appropriate source and adequate coverage. The interaction engine in this repository has no data source, so it cannot establish that an interaction is absent.
- Selecting the first approximate RxNorm match automatically. Candidates require confirmation, including applicable formulation and route.
- Using first search results as a universally applicable drug monograph or presenting AI extraction as source-backed without evidence validation.

## Calculator limitations

The calculators are deterministic adult mathematical estimates, not a clinical decision rule. Serum creatinine must include an explicit unit; the patient renal engine converts µmol/L to mg/dL deterministically without rounding the input. The lower-level equations require mg/dL. Cockcroft–Gault expects an explicit clinician-selected weight (kg) and basis. CKD-EPI is indexed to 1.73 m² and is not automatically interchangeable with Cockcroft–Gault for drug dosing. Clinical suitability (e.g. non-steady-state kidney function, dialysis, unusual body composition and applicability of equation sex) must be assessed independently. Neither estimate gives a dose. Clinician validation is needed before any clinical use.

Equation references: Cockcroft and Gault, 1976, Nephron 1976;16:31–41, https://doi.org/10.1159/000180580; CKD-EPI 2021 creatinine equation: https://www.kidney.org/ckd-epi-creatinine-equation-2021. Validate methods against clinical policy before deployment.

## Future release gates

Define question-specific required data, approved evidence sources and applicability rules. Build and independently test citation verification, conflicting-source reporting, pharmacist identity and explicit version-bound approval. Obtain clinical and privacy review before handling real patient information. Missing evidence, missing inputs and source outages must remain explicit failures, never a fabricated answer.
