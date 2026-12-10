import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "./load-ts-module.mjs";

const { verifyGptReferral } = loadTsModule("app/lib/gpt-referral.ts");
const { referralSummary } = loadTsModule("app/lib/referral-summary.ts");

// Synthetic referral. The filler pushes the family history far from the patient's own list.
const referral = [
  "Patient: Robin Example  DOB: 01/02/1980  Sex: F",
  "Phone: 555-0100",
  "Referring provider: Jordan Sample MD, Springfield Family Care, fax 555-0199",
  "Reason for referral: evaluate for obstructive sleep apnea",
  "Dx: G47.33 Obstructive sleep apnea; R06.83 Snoring",
  "She reports loud snoring and witnessed apneas. BMI 35.4. Height 5 ft 3 in, weight 200 lb.",
  "Medications: lisinopril 10 mg daily; metformin 500 mg BID",
  "Allergies: NKDA",
  "PMH: hypertension, type 2 diabetes",
  "PSH: tonsillectomy 1994",
  "Social: denies tobacco",
  "Epworth score 14",
  "Prior study: HST 03/2021 AHI 22.4",
  "Please schedule a home sleep test.",
  ...Array.from({ length: 40 }, (_, row) => `Clinic note line ${row} reviewed with the care team today.`),
  "Family history: father with atrial fibrillation",
].join("\n");

test("GPT's reading is filed under the known dot phrases, and only wording found in the referral is kept", () => {
  const { fields, sections, dropped } = verifyGptReferral(referral, {
    name: "Robin Example", dateOfBirth: "01/02/1980", gender: "F", height: "5 ft 3 in", weight: "200 lb", bmi: "35.4",
    referringProvider: "Jordan Sample MD, Springfield Family Care, fax 555-0199", primaryCareProvider: "Alex Invented MD",
    demographics: ["Phone: 555-0100"],
    diagnoses: ["G47.33 Obstructive sleep apnea", "R06.83 Snoring"],
    visitGoals: ["evaluate for obstructive sleep apnea"],
    symptoms: ["loud snoring", "witnessed apneas", "- loud snoring"],
    // A changed dose, and a real dose moved onto a different drug's line, are both rejected.
    meds: ["lisinopril 10 mg daily", "metformin 500 mg BID", "lisinopril 20 mg daily", "apixaban 5 mg daily"],
    allergies: ["NKDA"],
    // An illness the referral never mentions, and a relative's illness filed under the patient.
    pastMedicalHistory: ["hypertension", "type 2 diabetes", "chronic kidney disease", "hypertension and atrial fibrillation"],
    pastSurgicalHistory: ["tonsillectomy 1994"], familyHistory: ["father with atrial fibrillation"], socialHistory: ["denies tobacco"],
    sleepQuestionnaire: [], ess: ["Epworth score 14"], hst: ["HST 03/2021 AHI 22.4"], cpap: [],
    orders: ["home sleep test"], additional: [],
  });
  assert.match(fields.age, /^\d+$/);
  delete fields.age;
  assert.deepEqual(fields, {
    name: "Robin Example", dateOfBirth: "1980-01-02", gender: "female", height: "5 ft 3 in", weight: "200 lb", bmi: "35.4",
    demographics: "Name: Robin Example\nDOB: 01/02/1980\nGender: female\nPhone: 555-0100",
    diagnoses: "G47.33 Obstructive sleep apnea\nR06.83 Snoring", visitGoals: "evaluate for obstructive sleep apnea",
    symptoms: "loud snoring\nwitnessed apneas", meds: "lisinopril 10 mg daily\nmetformin 500 mg BID", allergies: "NKDA",
    pastMedicalHistory: "hypertension\ntype 2 diabetes", pastSurgicalHistory: "tonsillectomy 1994",
    familyHistory: "father with atrial fibrillation", socialHistory: "denies tobacco", ess: "Epworth score 14",
    hst: "HST 03/2021 AHI 22.4", providers: "Referring provider: Jordan Sample MD, Springfield Family Care, fax 555-0199",
    orders: "home sleep test",
  });
  assert.deepEqual(dropped, ["lisinopril 20 mg daily", "apixaban 5 mg daily", "chronic kidney disease", "hypertension and atrial fibrillation", "Alex Invented MD"]);
  assert.deepEqual(sections.map(section => section.field), ["name", "age", "gender", "height", "weight", "bmi", "demographics", "diagnoses", "visitGoals",
    "symptoms", "meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "ess", "hst", "providers", "orders"]);
  assert.match(referralSummary(sections), /^Name: Robin Example\nAge: \d+\nGender: female\nHeight: 5 ft 3 in\nWeight: 200 lb\nBMI: 35\.4\n\nDemographics\n/);
});

test("the referral's own header decides the patient, and a reading with no clinical content is refused", () => {
  const header = { name: "Robin Example", dateOfBirth: "1980-01-02", age: "46", gender: "female", ess: "Total score: 14" };
  const { fields } = verifyGptReferral(referral, { name: "Jordan Sample", gender: "M", ess: ["Epworth score 14"], meds: [], pastMedicalHistory: ["hypertension"] }, header);
  assert.equal(fields.name, "Robin Example");
  assert.equal(fields.gender, "female");
  assert.equal(fields.age, "46");
  // The questionnaire reader's own result is kept over GPT's.
  assert.equal(fields.ess, "Total score: 14");
  assert.throws(() => verifyGptReferral(referral, { name: "Robin Example", pastMedicalHistory: ["sarcoidosis"] }), /no clinical history/);
  // A word split by the PDF across two lines still counts as present.
  assert.equal(verifyGptReferral("PMH: hyper\ntension", { pastMedicalHistory: ["hypertension"] }).fields.pastMedicalHistory, "hypertension");
});
