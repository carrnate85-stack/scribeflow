import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "./load-ts-module.mjs";

const { extractReferral } = loadTsModule("app/lib/referral.ts");
const { resolveMeasurementTokens, calculateAgeFromDateOfBirth } = loadTsModule("app/lib/pdf.ts");

test("referral preserves clinical wording across sections, page breaks, and wrapped lines", () => {
  const text = [
    "Patient Name: Robin Example DOB: 01/02/1980", "Family History", "Father: sleep apnea",
    "CURRENT OUTPATIENT MEDICATIONS", "Example drug 2.5 mg", "Page 1 of 2",
    "Patient: Example, Robin", "at bedtime as needed", "Discontinued medications: old drug",
    "Medication Allergies: Example allergen — rash", "PMHx: Asthma", "Past Surgical History: tonsillectomy",
    "SHx: Tobacco: never", "Alcohol: denies use", "Assessment and Plan: follow up",
  ].join("\n");
  assert.deepEqual(extractReferral(text), { name: "Example, Robin", dateOfBirth: "1980-01-02", age: calculateAgeFromDateOfBirth("01/02/1980"), meds: "Example drug 2.5 mg\nat bedtime as needed",
    familyHistory: "Father: sleep apnea", allergies: "Example allergen — rash", pastMedicalHistory: "Asthma", pastSurgicalHistory: "tonsillectomy",
    socialHistory: "Tobacco: never\nAlcohol: denies use" });
});

test("inline referral headings stay separate and missing or empty sections stay absent", () => {
  assert.deepEqual(extractReferral("Patient: Robin Example\nPMH: asthma FHx: unknown Meds: Allergies: NKDA Plan: referral"), {
    name: "Robin Example", pastMedicalHistory: "asthma", familyHistory: "unknown", allergies: "NKDA",
  });
  assert.throws(() => extractReferral("Patient: Robin Example\nMeds: A\nPatient: Jordan Other\nMeds: B"), /Multiple patient/);
  assert.throws(() => extractReferral("Patient: Robin Example\nHPI: Reviewed medications and family history today"), /No medication/);
  assert.equal(resolveMeasurementTokens(".meds", { meds: "<drug> $& .age", age: "50" }, true), "&lt;drug&gt; $&amp; .age");
});

test("dot phrases still in a note are found whole, and ordinary text with a full stop is not", () => {
  const { dotPhrasePattern } = loadTsModule("app/lib/referral-tokens.ts");
  const pattern = dotPhrasePattern([".hst", ".ess", ".sleep", ".sleep-hygiene", "plan", " "]);
  const found = text => text.match(pattern) ?? [];
  assert.deepEqual(found("ESS: .ess\nStudy (.HST). Advice: .sleep-hygiene then .sleep, .plan"), [".ess", ".HST", ".sleep-hygiene", ".sleep", ".plan"]);
  // A longer word, a decimal, a web address and the end of a sentence are not dot phrases.
  assert.deepEqual(found("Take 0.5 mg.essential .essay site.hst ..hst .hstdate Tired.ess"), []);
  assert.equal(dotPhrasePattern([]), undefined);
});
