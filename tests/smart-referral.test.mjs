import test from "node:test";
import assert from "node:assert/strict";
import { loadTsModule } from "./load-ts-module.mjs";

const { extractSmartReferral } = loadTsModule("app/lib/smart-referral.ts");
const { extractReferral } = loadTsModule("app/lib/referral.ts");
const { referralSections, referralSummary } = loadTsModule("app/lib/referral-summary.ts");

test("copyable referral summary keeps labeled demographics, doses, qualifiers and procedures, and drops repeated chart noise", async () => {
  const text = [
    "Patient Name:", "Robin Example", "DOB: 1980-01-02 Age: 45 Gender: Nonbinary", "PMH: Asthma",
    "Insurance information", "Subscriber ID: 123456", "PSH: Right knee replacement",
    "Meds: Apixaban 2.5 mg twice daily", "Printed on 02/01/2025", "Page 1 of 2",
    "Meds: Apixaban 2.5 mg twice daily", "Allergies: No known drug allergies", "FHx: Father: sleep apnea", "SHx: Never smoked",
  ].join("\n");
  const summary = referralSummary(referralSections(await extractSmartReferral(text, new AbortController().signal, () => {})));
  assert.equal(summary, "Name: Robin Example\nAge: 45\nGender: nonbinary\n\nMedications\nApixaban 2.5 mg twice daily\n\nAllergies\nNo known drug allergies\n\nPast medical history\nAsthma\n\nPast surgical history\nRight knee replacement\n\nSocial history\nNever smoked\n\nFamily history\nFather: sleep apnea");
  assert.deepEqual(extractReferral("Provider name: Alex Example\nFamily History: Mother had asthma\nAge: 81\nGender: Female"), {familyHistory:"Mother had asthma"});
});

test("long history extraction accepts only source phrases and keeps negation intact", async t => {
  const long = "After evaluation by her referring clinician, the medical record confirmed stage 3 chronic kidney disease during the last outpatient visit.";
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), {line:long.slice(0,-1),focus:"pastMedicalHistory"});
    return Response.json({phrases:["stage 3 chronic kidney disease", "diabetes"]});
  });
  const result = await extractSmartReferral("PMH: " + long + "\nPSH: No previous surgeries", new AbortController().signal, () => {});
  assert.equal(result.pastMedicalHistory,"stage 3 chronic kidney disease");
  assert.equal(result.pastSurgicalHistory,"No previous surgeries");
});

test("smart import classifies only narrative, preserves wording and keeps relatives and plans out of patient history", async t => {
  const labels = new Map([
    ["She stopped metformin last year", "meds"],
    ["her mother had diabetes.", "pastMedicalHistory"],
    ["She might need surgery next year.", "pastSurgicalHistory"],
  ]);
  const visited = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "http://127.0.0.1:43111/referral/classify");
    assert.equal(options.redirect, "error");
    const { line } = JSON.parse(options.body);
    assert.ok(labels.has(line));
    visited.push(line);
    return Response.json({label: labels.get(line)});
  });
  const text = "Patient: Taylor Example\nHPI: She stopped metformin last year, and her mother had diabetes. She might need surgery next year.\nAllergies: Latex — rash\nPlan: See cardiology.";
  assert.deepEqual(await extractSmartReferral(text, new AbortController().signal, () => {}), {
    name: "Taylor Example", allergies: "Latex — rash", meds: "She stopped metformin last year", familyHistory: "her mother had diabetes.",
  });
  assert.deepEqual(visited, [...labels.keys()]);
  assert.deepEqual(extractReferral(text), {name:"Taylor Example", allergies:"Latex — rash"});
});

test("a missing model or a failed passage aborts smart import before applying partial fields", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({error: "Install the local model"}, {status: 503}));
  await assert.rejects(extractSmartReferral("HPI: She takes insulin.\nAllergies: NKDA", new AbortController().signal, () => {}), /Install the local model/);
});
