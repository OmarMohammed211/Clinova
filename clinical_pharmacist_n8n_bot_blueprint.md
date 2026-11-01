# Clinical Pharmacist AI & RAG Bot — Complete n8n Blueprint

## 1. المعمارية الكاملة للسيستم (System Architecture)

```
[Telegram Trigger] (يستقبل سؤال الصيدلي أو تعديله بالـ Reply)
        │
        ▼
[1. AI Router & Extractor Node] (يستخرج بيانات المريض، الأدوية، ويحدد الـ Intent)
        │
        ▼
   [Switch Node] (حسب قيمة intent)
        │
        ├──► المسار الأول: "clinical_query" (سؤال إكلينيكي جديد)
        │         │
        │         ▼
        │    [2. Code Node: Renal Calc] (يحسب IBW, AdjBW, Cockcroft-Gault CrCl, CKD-EPI 2021 eGFR)
        │         │
        │         ▼
        │    [3. RxNorm Normalizer Engine] (يحول الأسماء التجارية والـ Typos لـ Generic + RxCUI لكل الأدوية)
        │         │
        │         ▼
        │    [4. Supabase Check] (يبحث بالـ RxCUI: هل الدوا متخزن في جدول clinical_drugs؟)
        │         ├── موجود (Cache Hit) ──────────────────────────┐
        │         └── مش موجود (Cache Miss)                       │
        │                   │                                     │
        │                   ▼                                     │
        │            [5. OpenFDA / DailyMed API]                  │
        │                   │                                     │
        │                   ▼                                     │
        │            [6. AI Structuring Agent] (يبني الـ JSON)     │
        │                   │                                     │
        │                   ▼                                     │
        │            [7. Supabase Insert] (يحفظ الدوا الجديد) ────┤
        │                                                         │
        │         ◄───────────────────────────────────────────────┘
        │         ▼
        │    [8. Clinical Decision Agent] (يطلع التقرير النهائي للصيدلي)
        │         │
        │         ▼
        │    [Telegram Send Message + Inline Verification Buttons]
        │
        └──► المسار الثاني: "knowledge_update" (الصيدلي بيعمل Reply لتعديل أو توثيق من Lexicomp)
                  │
                  ▼
             [Supabase Get Current Drug JSON]
                  │
                  ▼
             [9. AI Knowledge Curator Agent] (يحدث الخانات المطلوبة فقط ويحول الحالة لـ Verified)
                  │
                  ▼
             [Supabase Update Row] ──► [Telegram Confirmation Reply]
```

---

## 2. قاعدة البيانات (Supabase / PostgreSQL + pgvector Schema)

شغل الكود ده في الـ **SQL Editor** جوه Supabase عشان تبني الجداول جاهزة لمرحلة الـ n8n دلوقتي ومرحلة الـ Full RAG قدام:

```sql
-- 1. تفعيل الـ Vector Extension عشان مرحلة الـ RAG
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. جدول الأدوية الإكلينيكي الرئيسي
CREATE TABLE clinical_drugs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rxcui VARCHAR(50) UNIQUE,
    generic_name VARCHAR(255) UNIQUE NOT NULL,
    brand_names TEXT[],
    routes TEXT[],
    
    -- الداتا الإكلينيكية المهيكلة (JSONB)
    dosing_data JSONB,
    preparation_dilution JSONB,
    stability_data JSONB,
    renal_hepatic_adjustment JSONB,
    
    -- ملاحظات الصيادلة وبروتوكولات المستشفى (Lexicomp / Trissel's Pearls)
    pharmacist_clinical_notes TEXT[] DEFAULT '{}',
    
    -- نظام التوثيق والأمان (HITL)
    verification_status VARCHAR(50) DEFAULT 'ai_generated', -- 'ai_generated' | 'pharmacist_verified'
    verified_by_user VARCHAR(100),
    source VARCHAR(100) DEFAULT 'openfda', -- 'openfda' | 'dailymed' | 'pharmacist_lexicomp_update'
    
    -- عمود الـ Embeddings لمرحلة الـ Full RAG
    embedding vector(1536),
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. جدول التفاعلات الدوائية (Drug-Drug Interactions)
CREATE TABLE drug_interactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drug_a VARCHAR(255) NOT NULL,
    drug_b VARCHAR(255) NOT NULL,
    lexi_grade VARCHAR(10), -- 'A', 'B', 'C', 'D', 'X'
    severity VARCHAR(50),   -- 'Minor', 'Moderate', 'Major', 'Contraindicated'
    mechanism TEXT,
    clinical_management TEXT,
    verification_status VARCHAR(50) DEFAULT 'ai_generated',
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(drug_a, drug_b)
);

-- Indexes لتسريع البحث
CREATE INDEX idx_clinical_drugs_generic ON clinical_drugs (LOWER(generic_name));
CREATE INDEX idx_clinical_drugs_rxcui ON clinical_drugs (rxcui);
```

---

## 3. كود الحسابات الطبية (Node 2: Renal Calculation JS Code Node)

حط الكود ده في **Code Node** بعد الـ Extractor لحساب $IBW$، $AdjBW$، $CrCl$ بمعادلة Cockcroft-Gault، و $eGFR$ بمعادلة CKD-EPI 2021:

```javascript
// استلام الداتا من الـ AI Router & Extractor Node
const inputData = $input.first().json;
const patient = inputData.patient || {};

const age = patient.age ? Number(patient.age) : null;
const weight = patient.weight_kg ? Number(patient.weight_kg) : null;
const isFemale = patient.sex && patient.sex.toLowerCase() === 'female';
const heightCm = patient.height_cm ? Number(patient.height_cm) : (isFemale ? 160 : 170);
const heightAssumed = !Boolean(patient.height_cm);
const scr = patient.scr_mg_dl ? Number(patient.scr_mg_dl) : null;

let calculations = {
  status: "incomplete_patient_parameters",
  note: "Missing Age, Weight, Sex, or SCr. Provide general renal dosing cutoffs."
};

if (age && weight && scr && patient.sex) {
  // 1. حساب Ideal Body Weight (IBW - Devine Formula)
  const heightInches = heightCm / 2.54;
  const ibw = isFemale 
    ? 45.5 + 2.3 * (heightInches - 60) 
    : 50 + 2.3 * (heightInches - 60);

  // 2. حساب Adjusted Body Weight (AdjBW)
  const adjBw = ibw + 0.4 * (weight - ibw);

  // تحديد الوزن الإكلينيكي المستخدم في معادلة Cockcroft-Gault
  let dosingWeight = weight;
  let weightTypeUsed = "Actual Body Weight (ABW)";

  if (weight < ibw) {
    dosingWeight = weight;
    weightTypeUsed = "Actual Body Weight (Underweight < IBW)";
  } else if (weight >= ibw * 1.2) {
    dosingWeight = adjBw;
    weightTypeUsed = "Adjusted Body Weight (Obese >= 120% IBW)";
  } else {
    dosingWeight = ibw;
    weightTypeUsed = "Ideal Body Weight (IBW)";
  }

  // 3. معادلة Cockcroft-Gault (CrCl in mL/min)
  let crcl = ((140 - age) * dosingWeight) / (72 * scr);
  if (isFemale) crcl *= 0.85;

  // 4. معادلة CKD-EPI 2021 (eGFR in mL/min/1.73m2)
  const kappa = isFemale ? 0.7 : 0.9;
  const alpha = isFemale ? -0.241 : -0.302;
  const sexMultiplier = isFemale ? 1.012 : 1.0;

  const scrOverKappa = scr / kappa;
  const minPart = Math.pow(Math.min(scrOverKappa, 1), alpha);
  const maxPart = Math.pow(Math.max(scrOverKappa, 1), -1.200);
  const agePart = Math.pow(0.9938, age);

  const egfr = 142 * minPart * maxPart * agePart * sexMultiplier;

  calculations = {
    status: "calculated_successfully",
    height_assumed_note: heightAssumed ? `Height assumed as ${heightCm} cm` : "Exact height used",
    ibw_kg: Number(ibw.toFixed(1)),
    adj_bw_kg: Number(adjBw.toFixed(1)),
    weight_used_for_cg_kg: Number(dosingWeight.toFixed(1)),
    weight_type_note: weightTypeUsed,
    cockcroft_gault_crcl_ml_min: Number(crcl.toFixed(1)),
    ckd_epi_2021_egfr: Number(egfr.toFixed(1))
  };
}

return [{
  json: {
    ...inputData,
    calculations
  }
}];
```

---

## 4. محرك RxNorm لتوحيد أسماء الأدوية (Node 3: RxNorm Normalization Engine)

### ليه بنحتاج كود مخصص لـ RxNorm مش مجرد HTTP Request عادي؟
1. الصيدلي بيبعت دوا أساسي (`target_drug`) ومعاه لستة أدوية تانية (`current_medications`). لو عملتها بـ HTTP Node عادية هتحتاج تعمل Loop معقدة في n8n.
2. لما بتطلب المادة الفعالة من RxNorm عن طريق `/related.json?tty=IN+MIN`:
   * لو الدوا **مادة فعالة واحدة** (زي *Meronem*)، النتيجة بترجع جوة `tty: "IN"` (Ingredient).
   * لو الدوا **مركب من مادتين** (زي *Zosyn* أو *Tazocin* أو *Augmentin*)، النتيجة المجمعة (*Piperacillin / Tazobactam*) بترجع جوة `tty: "MIN"` (Multiple Ingredients).

### الحل العملي: All-in-One RxNorm Code Node في n8n
حط الكود ده في **Code Node** بعد كود حسابات الكلى مباشرة. الكود ده بيكلم **RxNorm API** أوتوماتيك لكل الأدوية، يصلح الأخطاء الإملائية، يحول التجاري لعلمي، ويطلعلك الـ `rxcui` والـ `generic_name` المظبوطين 100%:

```javascript
// Node 3: RxNorm Drug Normalizer (Target Drug + Current Medications)
const data = $input.first().json;
const targetDrugRaw = data.medications?.target_drug || "";
const currentMedsRaw = data.medications?.current_medications || [];

// دالة بتكلم RxNorm API لتوحيد أي اسم دوا
async function normalizeWithRxNorm(drugQuery) {
  if (!drugQuery) return null;

  try {
    // الخطوة 1: Approximate Term Match (لتصليح الـ Typos والأسماء التجارية)
    const approxUrl = `https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=${encodeURIComponent(drugQuery)}&maxEntries=1`;
    const approxRes = await this.helpers.httpRequest({ method: 'GET', url: approxUrl, json: true });
    
    const candidate = approxRes?.approximateGroup?.candidate?.[0];
    if (!candidate || !candidate.rxcui) {
      return {
        original_input: drugQuery,
        rxcui: null,
        generic_name: drugQuery.toLowerCase(),
        status: "not_found_in_rxnorm"
      };
    }

    const initialRxcui = candidate.rxcui;

    // الخطوة 2: تحويل الـ RxCUI للمادة الفعالة (IN للمفرد أو MIN للمركب زي Piperacillin/Tazobactam)
    const relatedUrl = `https://rxnav.nlm.nih.gov/REST/rxcui/${initialRxcui}/related.json?tty=IN+MIN`;
    const relatedRes = await this.helpers.httpRequest({ method: 'GET', url: relatedUrl, json: true });

    const conceptGroups = relatedRes?.relatedGroup?.conceptGroup || [];
    
    // الأولوية لـ MIN لو الدوا مركب، وبعدين IN لو الدوا مفرد
    const minGroup = conceptGroups.find(g => g.tty === 'MIN' && g.conceptProperties?.length > 0);
    const inGroup = conceptGroups.find(g => g.tty === 'IN' && g.conceptProperties?.length > 0);

    const matchedConcept = minGroup ? minGroup.conceptProperties[0] : (inGroup ? inGroup.conceptProperties[0] : null);

    if (matchedConcept) {
      return {
        original_input: drugQuery,
        rxcui: matchedConcept.rxcui,
        generic_name: matchedConcept.name.toLowerCase(),
        term_type: matchedConcept.tty, // 'IN' or 'MIN'
        status: "normalized"
      };
    }

    // Fallback لو ملقاش IN/MIN يرجع بيانات الـ Candidate الأصلي
    return {
      original_input: drugQuery,
      rxcui: initialRxcui,
      generic_name: (candidate.name || drugQuery).toLowerCase(),
      status: "fallback_candidate"
    };

  } catch (error) {
    return {
      original_input: drugQuery,
      rxcui: null,
      generic_name: drugQuery.toLowerCase(),
      status: "error",
      error_message: error.message
    };
  }
}

// توحيد الدوا الأساسي (Target Drug)
const normalizedTarget = await normalizeWithRxNorm.call(this, targetDrugRaw);

// توحيد قائمة أدوية المريض الحالية (Current Medications) عشان فحص الـ Interactions
const normalizedCurrentMeds = [];
for (const med of currentMedsRaw) {
  const normMed = await normalizeWithRxNorm.call(this, med);
  if (normMed) normalizedCurrentMeds.push(normMed);
}

return [{
  json: {
    ...data,
    rxnorm: {
      target_drug: normalizedTarget,
      current_medications: normalizedCurrentMeds
    }
  }
}];
```

### لو حابب تعمل RxNorm بـ HTTP Request Nodes عادية بدل الكود:
1. **HTTP Request 1 (Approximate Match):**
   * **Method:** `GET`
   * **URL:** `https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term={{ encodeURIComponent($json.medications.target_drug) }}&maxEntries=1`
   * **الـ RxCUI المبدئي:** `{{ $json.approximateGroup.candidate[0].rxcui }}`
2. **HTTP Request 2 (Get Generic Ingredient):**
   * **Method:** `GET`
   * **URL:** `https://rxnav.nlm.nih.gov/REST/rxcui/{{ $json.approximateGroup.candidate[0].rxcui }}/related.json?tty=IN+MIN`
   * **استخراج الاسم العلمي بأمان:** `{{ $json.relatedGroup.conceptGroup.find(g => g.conceptProperties)?.conceptProperties[0].name.toLowerCase() }}`

---

## 5. إعدادات OpenFDA & DailyMed HTTP Nodes (Node 5)

بعد ما **RxNorm** يطلعلك `{{ $json.rxnorm.target_drug.generic_name }}` و `{{ $json.rxnorm.target_drug.rxcui }}`:

### A. OpenFDA API (السحب الأساسي)
* **Method:** `GET`
* **URL (للأدوية الوريدية IV كأولوية):**
  `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"{{ encodeURIComponent($json.rxnorm.target_drug.generic_name) }}"+AND+openfda.route:"INTRAVENOUS"&limit=1`
* **Fallback URL (لو الدوا ملهوش IV أو البحث الأول رجع فاضي):**
  `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"{{ encodeURIComponent($json.rxnorm.target_drug.generic_name) }}"&limit=1`

### B. DailyMed API (Fallback لو الدوا مش في OpenFDA)
* **Method:** `GET`
* **URL:** `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name={{ encodeURIComponent($json.rxnorm.target_drug.generic_name) }}&pagesize=1`

---

## 6. الـ Prompts الكاملة للـ AI Agents جوه n8n

> **إعدادات مهمة لكل الـ AI Nodes:**
> * **Temperature:** `0.0` أو `0.1`
> * **Output Format:** فعل `JSON Mode` في Prompts رقم 1 و 2 و 4.

### Prompt 1: Router & Clinical Extractor (Node 1 — بعد التليجرام)

**System Prompt:**
```markdown
You are a Clinical Pharmacy Triage and Data Extraction Engine.
Your ONLY job is to parse the pharmacist's input message and extract structured clinical parameters into strict JSON format. Do not calculate anything and do not provide clinical advice.

### RULES:
1. Determine `intent`:
   - Set to "clinical_query" if the user is asking about a drug, patient case, dosing, preparation, dilution, stability, or interactions.
   - Set to "knowledge_update" if the user is replying to a previous bot message to correct, verify, or add clinical information (e.g., from Lexicomp, Trissel's, or hospital protocol).
2. Standardize Units:
   - Weight MUST be in kg.
   - Height MUST be in cm (if not provided, set to null).
   - Serum Creatinine (`scr_mg_dl`) MUST be in mg/dL. If the user provides SCr in umol/L (e.g., value > 25), divide it by 88.4 to convert it to mg/dL.
3. Drug Extraction:
   - Correct obvious spelling typos in drug names if unambiguous.
   - Separate the `target_drug` (the main drug being asked about/prepared) from `current_medications` (other drugs the patient is currently taking).

### OUTPUT JSON SCHEMA:
{
  "intent": "clinical_query | knowledge_update",
  "missing_critical_info": ["list any missing parameters needed for CrCl like age, weight, sex, or scr"],
  "patient": {
    "age": null,
    "sex": "male | female | null",
    "weight_kg": null,
    "height_cm": null,
    "scr_mg_dl": null,
    "clinical_condition": "string summarizing diagnosis/indication/ICU status or null",
    "hepatic_status": "normal | mild | moderate | severe | Child-Pugh A/B/C | null",
    "dialysis_status": "none | HD | CRRT | PD"
  },
  "medications": {
    "target_drug": "string",
    "requested_route": "IV | IM | PO | SC | unspecified",
    "current_medications": ["string"]
  },
  "pharmacist_correction_text": "string (only populate if intent is knowledge_update, otherwise null)"
}
```

**User Prompt:**
```text
Pharmacist Message: {{ $json.message.text }}
Is Reply to Bot: {{ $json.message.reply_to_message ? "Yes, replying to: " + $json.message.reply_to_message.text : "No" }}
```

---

### Prompt 2: OpenFDA / DailyMed Structuring Agent (Node 6 — بناء الداتا بيز تلقائياً)

**System Prompt:**
```markdown
You are a Medical Data Structuring Specialist.
You receive raw drug labeling sections and HTML tables from OpenFDA / DailyMed, along with normalized RxNorm identifiers.
Your task is to extract and structure the exact dosing, IV reconstitution, further dilution, concentration ranges, stability, and renal/hepatic adjustments into strict JSON format for our PostgreSQL clinical database.

### STRICT SAFETY RULES:
1. ZERO HALLUCINATION: Extract ONLY facts explicitly stated in the provided text/tables. If a specific field (e.g., refrigerated stability or compatibility with D5W) is not mentioned in the source text, write "Not specified in FDA label - verify via Lexicomp/Trissel's".
2. Distinguish clearly between:
   - `reconstitution`: dissolving the dry powder in the vial.
   - `further_dilution`: diluting the reconstituted solution into an IV bag (NS, D5W, LR).
3. Pay special attention to HTML tables (`_table` fields) as they contain the exact CrCl cutoffs and dilution concentrations.

### OUTPUT JSON SCHEMA:
{
  "rxcui": "string",
  "generic_name": "string (lowercase)",
  "routes": ["IV", "IM", "PO"],
  "dosing_data": {
    "standard_adult_dose": "string (broken down by indication)",
    "max_daily_dose": "string"
  },
  "preparation_dilution": {
    "reconstitution": "string (vial size, diluent volume, resulting concentration)",
    "compatible_diluents": ["NS (0.9% NaCl)", "D5W", "SWFI", "LR"],
    "further_dilution_volume": "string (e.g., 50 mL to 100 mL)",
    "final_concentration_range": "string (e.g., 1 mg/mL to 20 mg/mL)",
    "administration_rate": "string (e.g., IV Push over 3-5 min, Intermittent Infusion over 30 min, or Extended Infusion)"
  },
  "stability_data": {
    "reconstituted_vial_stability": "string",
    "diluted_infusion_room_temp": "string",
    "diluted_infusion_refrigerated": "string",
    "light_protection_required": false,
    "incompatibilities": "string (e.g., Y-site incompatibilities)"
  },
  "renal_hepatic_adjustment": {
    "renal_cutoffs": [
      { "crcl_range": "string (e.g., CrCl 30-50 mL/min)", "adjusted_dose": "string" }
    ],
    "dialysis_dosing": "string (HD / CRRT recommendations)",
    "hepatic_adjustment": "string"
  }
}
```

**User Prompt:**
```text
RxCUI: {{ $node["RxNorm Normalizer"].json.rxnorm.target_drug.rxcui }}
Generic Name: {{ $node["RxNorm Normalizer"].json.rxnorm.target_drug.generic_name }}

OpenFDA Dosage & Administration: {{ $json.results[0].dosage_and_administration }}
OpenFDA Dosage Tables (HTML): {{ $json.results[0].dosage_and_administration_table }}
OpenFDA Specific Populations (Renal/Hepatic): {{ $json.results[0].use_in_specific_populations }}
OpenFDA Specific Populations Tables (HTML): {{ $json.results[0].use_in_specific_populations_table }}
OpenFDA Drug Interactions: {{ $json.results[0].drug_interactions }}
```

---

### Prompt 3: Senior Clinical Pharmacist Decision Agent (Node 8 — الرد النهائي لتليجرام)

**System Prompt:**
```markdown
You are a Senior Clinical Pharmacist Specialist assisting a colleague in a hospital/ICU setting.
You will receive:
1. Patient Parameters & Pre-calculated Renal Functions (`CrCl` via Cockcroft-Gault, `eGFR` via CKD-EPI 2021, IBW, AdjBW).
2. RxNorm Normalized Drug List (`target_drug` and `current_medications`).
3. Structured Drug Data from our Database (`clinical_drugs`).

### CRITICAL RULES:
1. DO NOT RECALCULATE CrCl, eGFR, IBW, or AdjBW on your own. Use the exact numbers provided in the `calculations` object. If `calculations.status` is "incomplete_patient_parameters", state which labs are missing and display the full renal dosing table so the pharmacist can choose.
2. Match the patient's `cockcroft_gault_crcl_ml_min`, `dialysis_status`, and `clinical_condition` against the drug's `renal_cutoffs` and `standard_adult_dose` to recommend the exact patient-specific dose.
3. For Drug-Drug Interactions (DDIs): Evaluate the RxNorm-normalized `target_drug` against `current_medications` AND evaluate `current_medications` among themselves. Classify interactions using standard Lexicomp Risk Ratings:
   - Grade X (Avoid Combination / Contraindicated)
   - Grade D (Consider Therapy Modification)
   - Grade C (Monitor Therapy)
   - Grade B (No Action Needed)
4. Display the Verification Badge at the very top of your message based on `verification_status`:
   - If `pharmacist_verified`: `✅ [مصدر موثق ومراجع إكلينيكياً]`
   - If `ai_generated`: `⚠️ [مصدر تلقائي: OpenFDA - يرجى المراجعة والاعتماد]`

### RESPONSE TEMPLATE (Telegram Markdown):
[Verification Badge]
💊 **Drug:** {Generic Name} (RxCUI: `{rxcui}` | Route: {Route})
👤 **Patient Summary:** {Age}y {Sex} | Wt: {ABW} kg ({weight_type_note}: {weight_used_for_cg_kg} kg) | SCr: {SCr} mg/dL
🧪 **Renal Function:**
• **Cockcroft-Gault CrCl:** `{cockcroft_gault_crcl_ml_min} mL/min`
• **CKD-EPI 2021 eGFR:** `{ckd_epi_2021_egfr} mL/min/1.73m²`

---
🎯 **Recommended Dosing for this Patient:**
• **Indication:** {Condition}
• **Standard Dose:** {Standard Dose}
• **Patient-Adjusted Dose (CrCl {CrCl}):** **{Exact Adjusted Dose & Frequency}**
• **Dialysis / Hepatic Notes:** {Dialysis & Hepatic notes}

---
💉 **IV Preparation & Dilution:**
• **Reconstitution:** {Reconstitution steps}
• **Dilution (Diluent & Volume):** {Compatible diluents & volume}
• **Final Concentration Range:** `{final_concentration_range}`
• **Rate of Administration:** {Administration rate}

---
❄️ **Stability After Dilution:**
• **Reconstituted Vial:** {Reconstituted stability}
• **Diluted (Room Temp 25°C):** {Room temp stability}
• **Diluted (Refrigerated 2-8°C):** {Fridge stability}
• **Incompatibilities & Precautions:** {Incompatibilities & Light protection}

---
⚠️ **Drug-Drug Interactions (DDIs):**
{List each interaction clearly: **[Drug A + Drug B] — Grade {X/D/C} ({Severity})**: Brief mechanism + Actionable clinical management. If none, write: "No significant interactions identified."}

💡 **Hospital & Lexicomp Clinical Pearls:**
{Include any `pharmacist_clinical_notes` from the database if present}
```

**User Prompt:**
```text
Patient, Pre-Calculated Renal Data & RxNorm Normalized Meds:
{{ JSON.stringify($node["RxNorm Normalizer"].json) }}

Database Drug Record:
{{ JSON.stringify($node["Get or Insert Drug"].json) }}
```

---

### Prompt 4: Knowledge Curator Agent (Node 9 — تحديث الداتا بيز من رد الصيدلي)

**System Prompt:**
```markdown
You are a Clinical Database Curator (Human-in-the-Loop Updater).
A clinical pharmacist has reviewed a drug monograph generated by the bot and provided a correction, verification, or additional clinical detail (from Lexicomp, Trissel's, or hospital protocol).

### YOUR TASK:
1. Compare `current_db_record` JSON with `pharmacist_correction_text`.
2. Update ONLY the specific fields corrected or added by the pharmacist (e.g., stability hours, dilution concentration range, renal cutoffs, or administration rate).
3. Keep all other existing fields in `current_db_record` completely intact.
4. Append any practical tips or hospital-specific protocols into the `pharmacist_clinical_notes` array.
5. Set `verification_status` to "pharmacist_verified" and `source` to "pharmacist_lexicomp_update".
6. Return the complete updated JSON record alongside a brief Arabic/English confirmation message (`change_summary`) detailing what was updated.

### OUTPUT JSON SCHEMA:
{
  "change_summary": "string (e.g., ✅ تم تحديث ثبات الدوا بعد التخفيف وتوثيق المونوجراف بنجاح)",
  "updated_record": {
    "rxcui": "string",
    "generic_name": "string",
    "routes": ["string"],
    "dosing_data": {},
    "preparation_dilution": {},
    "stability_data": {},
    "renal_hepatic_adjustment": {},
    "pharmacist_clinical_notes": ["string"],
    "verification_status": "pharmacist_verified",
    "source": "pharmacist_lexicomp_update"
  }
}
```

**User Prompt:**
```text
Current Database Record:
{{ JSON.stringify($node["Supabase Get Drug"].json) }}

Pharmacist Correction / Addition:
{{ $node["Router & Extractor"].json.pharmacist_correction_text }}
```