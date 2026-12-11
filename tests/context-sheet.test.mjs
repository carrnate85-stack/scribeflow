import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { act, create } from "react-test-renderer";
import { loadTsModule, moduleLoader } from "./load-ts-module.mjs";

const { parseContextSheet } = loadTsModule("app/lib/context-sheet.ts");
const { pdfFieldTokens, calculateAgeFromDateOfBirth } = loadTsModule("app/lib/pdf.ts");
const { referralSummary } = loadTsModule("app/lib/referral-summary.ts");

// Synthetic patient. The layout matches the sheets the practice system generates.
const sheet = `## Demographics
**Name:** Robin Example
**DOB:** 1980-01-02
**Gender:** Female
**Phone:** 5550100
**State:** NY

## Active Diagnoses
- Snoring (R06.83)
- Witnessed Apnea (R06.81)

## Previous Note
### Referral Documents (2026-01-05)
Referral documents received via external upload.

## Onboarding Forms
**Visit Goals:**
- Feeling tired / low energy
**Accident Related:**
Accident: No
Date: N/A
Unit: Imperial
**Height:**
Feet: 5
Inches: 3
Cm: N/A
**Weight:**
Pounds: 200
Kg: N/A
**Recent Symptoms:**
- Cough
- Heartburn
Bothered By Weight: Very often
Allergic To Medications: Yes
**Medication Allergies:**
- Name: Example allergen
- Name: Second allergen
Has Primary Care Provider: Yes
**Primary Care Provider:**
Provider Name: Jordan Sample
Credentials: N/A
Practicing City: Springfield
Has Referring Provider: No
**Referring Provider:**
Provider Name: N/A
Credentials: N/A
Practicing City: N/A
Has Pace Maker: No
**General Medical Problems:**
- Name: Lungs
Description: Asthma
**Specific Medical Problems:**
- Name: Tonsils
Description: Tonsillectomy 1994
Type: Surgical
- Name: Thyroid
Description: Hypothyroidism
Type: Medical
**Family Medical Conditions:**
N/A
Marital Status: Single
**Social Statuses:**
- Name: employed
Description: N/A
**Sleep Behaviors:**
- Snoring
- Apnea (i.e. lapses in breathing, periods of no breathing)
**Personal Sleep History:**
- drowsyDay
Average Bedtime: 09:00 PM
Average Hours Slept: 4
Takes Naps: No
Nap Duration Minutes: N/A
**Past Sleep Study:**
Response: Yes
Description: N/A
Study Type: HST
Study Date: 2020
**Is On PAP:**
Response: No
Description: N/A
**Epworth Sleepiness Scale:**
Reading: Slight
Watching TV: Slight
Inactive Public: None
Passenger: High
Afternoon Lay Down: Moderate
Talking: None
After Lunch: None
In Traffic: None
Epworth Score: 7
**Plato Daytime:**
Tired: Always
Concentration: Often
**Plato Nighttime:**
Snored: Never
Sleep Quality: 4
Plato Score: 27
**Active Medications:**
N/A

## Active Orders
- HST: HST — Pending
`;

test("a context sheet fills every dot phrase without one section leaking into another", () => {
  const { fields, sections, missing } = parseContextSheet(sheet);
  assert.deepEqual(fields, {
    name: "Robin Example", dateOfBirth: "1980-01-02", age: calculateAgeFromDateOfBirth("01/02/1980"), gender: "female",
    height: "5 ft 3 in", weight: "200 lbs (90.7 kg)", bmi: "35.4",
    demographics: "Name: Robin Example\nDOB: 1980-01-02\nGender: Female\nPhone: 5550100\nState: NY",
    diagnoses: "Snoring (R06.83)\nWitnessed Apnea (R06.81)",
    previousNote: "Referral Documents (2026-01-05)\nReferral documents received via external upload.",
    visitGoals: "Feeling tired / low energy",
    additional: "Accident related — Accident: No\nBothered by weight: Very often\nPacemaker: No",
    symptoms: "Cough\nHeartburn",
    allergies: "Example allergen\nSecond allergen",
    pastMedicalHistory: "Lungs: Asthma\nThyroid: Hypothyroidism",
    pastSurgicalHistory: "Tonsils: Tonsillectomy 1994",
    socialHistory: "Marital status: Single\nEmployed",
    sleepQuestionnaire: [
      "Sleep behaviors: Snoring; Apnea (i.e. lapses in breathing, periods of no breathing)", "Sleep history: Drowsy during the day",
      "Average bedtime: 09:00 PM", "Average hours slept: 4", "Takes naps: No",
      "Past sleep study: Yes; Study type: HST; Study date: 2020", "On PAP: No",
    ].join("\n"),
    ess: "Reading: Slight (1)\nWatching TV: Slight (1)\nInactive public: None (0)\nPassenger: High (3)\nAfternoon lay down: Moderate (2)\nTalking: None (0)\nAfter lunch: None (0)\nIn traffic: None (0)\nTotal score: 7",
    plato: "Daytime — Tired: Always; Concentration: Often\nNighttime — Snored: Never\nSleep quality: 4\nPLATO score: 27",
    providers: "Primary care provider: Jordan Sample (Springfield)\nReferring provider: None reported",
    orders: "HST: HST — Pending",
    // Sections the patient left empty say so. They never take a neighbouring section's text.
    meds: "None reported", familyHistory: "None reported",
  });
  assert.deepEqual(missing, []);
  // A section that is absent from the paste is named so its placeholder is not mistaken for an answer.
  assert.deepEqual(parseContextSheet(sheet.replace("**Active Medications:**\nN/A\n", "")).missing, ["Medications"]);
  assert.equal(sections.find(section => section.field === "bmi").label, "BMI (calculated)");
  for (const { field } of sections) assert.ok(pdfFieldTokens.includes("." + field.toLowerCase()), `${field} needs a dot phrase`);
  assert.match(referralSummary(sections), /^Name: Robin Example\nAge: \d+\nGender: female\nHeight: 5 ft 3 in\n/);
});

test("a sheet copied without its formatting marks reads the same, and unfamiliar content is kept", () => {
  const plain = sheet.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "");
  assert.deepEqual(parseContextSheet(plain).fields, parseContextSheet(sheet).fields);

  const extended = sheet.replace("## Active Orders", "**Caffeine Use:**\nCups Per Day: 3\n\n## Care Team Notes\nCall before visit\n\n## Active Orders");
  assert.match(parseContextSheet(extended).fields.additional, /Caffeine use — Cups per day: 3\nCare team notes — Call before visit$/);

  const none = parseContextSheet(sheet.replace("Allergic To Medications: Yes", "Allergic To Medications: No").replace(/- Name: (?:Example|Second) allergen\n/g, ""));
  assert.equal(none.fields.allergies, "No medication allergies reported");
  const metric = parseContextSheet(sheet.replace("Feet: 5\nInches: 3\nCm: N/A", "Feet: N/A\nInches: N/A\nCm: 160").replace("Pounds: 200\nKg: N/A", "Pounds: N/A\nKg: 90"));
  assert.equal(metric.fields.height, "160 cm");
  assert.equal(metric.fields.weight, "198.4 lbs (90 kg)");
  assert.equal(metric.fields.bmi, "35.2");
  assert.throws(() => parseContextSheet("## Active Diagnoses\n- Snoring"), /Patient name not found/);
});

// The same synthetic patient after a sleep study and a follow-up visit. The sheet prints the newest form first.
const visits = sheet.replace("## Previous Note", `## Active Medications
- Test drug 10mg — Twice a day

## Previous Note
### Clinical Note: 09-12-2026 - Example Clinician (2026-09-12)
Sleep Questionnaire:
Average Bedtime: 10:00 PM
Epworth Score: 20
Meds:
No medications reported.
#   SIGNED BY Example Clinician`).replace("## Onboarding Forms", `## Prior Sleep Studies
### HST CheckMe: 09-05-2026 (2026-09-09)
Date of Study: 09/05/2026

INTERPRETATION: Mild obstructive sleep apnea.

RECOMMENDATIONS:
1. Offer APAP.

### DRW (2021-08-26)
DIAGNOSIS: VERTIGO

### PSG (2021-08-26)

## Compliance
### Current PAP Settings (PAP Therapy order, 09/12/2026)
Mode: CPAP Auto
Min Pressure: 5 cmH2O
Max Pressure: 15 cmH2O
Average AHI: 3.1
**Dates Range:**
From: 11/09/2026
To: 12/08/2026
**Average Usage:**
Hours: 5
Minutes: 7
USAGE DAYS RECORDED: 30/30 days
USAGE DAYS PERCENTAGE: 100%
USAGE DAYS 4 HOURS OR MORE: 25 days
USAGE DAYS 4 HOURS OR MORE PERCENTAGE: 83%
AVERAGE USAGE DAYS USED: 5 hours 7 minutes
THERAPY MODE: AutoSet
95 TH PERCENTILE CM H2 O PRESSURE: 11.7
LEAK RATE 95 TH PERCENTILE: 11.8
APNEA HYPOPNEA INDEX: 3.1
CENTRAL APNEA INDEX: 0.3

## HST Data Report
TYPE: HST
RECORDING DATE: 09/05/2026
TOTAL RECORDING HOURS: 8
TOTAL RECORDING MINUTES: 40
AHI 3: 11.3
AHI 4: 7.6
REM AHI: 27.7
RDI: 11.5
SAO2 MIN: 81
SAO2 MEAN: 95

## Follow-up Forms
**New Symptoms Since Last Visit:**
Response: No
Sleep Status: Better
**Current Sleep Treatment:**
- CPAP/BiPAP machine
Pap Nightly Use: Yes
**Pap Mask Issues:**
Response: Yes
Description: Sore nose
Average Bedtime: 11:00 PM
Average Hours Slept: 6
**Epworth Sleepiness Scale:**
Reading: High
Watching TV: None
Epworth Score: 3
**Weight:**
Pounds: 190
Kg: N/A
Allergic To Medications: No
**Medication Allergies:**
N/A
Marital Status: Married
**Active Medications:**
- Is Custom Option: No
Status: ACTIVE
Name: Test drug
Strength: 10mg
Frequency: Twice a day
**Prescriptions:**
N/A
- Is Custom Option: No
Status: STOPPED
Name: Old drug
Strength: 5 mg
Frequency: Once a day
**Prescriptions:**
N/A

## Onboarding Forms`);

test("ticked social statuses read as plain statements instead of bare option names", () => {
  const statuses = "**Social Statuses:**\n- Name: caffeinate\nDescription: N/A\n- Name: alcohol\nDescription: 2 beers a week\n- Name: substance abuse treatment\nDescription: N/A\n- Name: employed\nDescription: N/A\n";
  const { fields } = parseContextSheet(sheet.replace("**Social Statuses:**\n- Name: employed\nDescription: N/A\n", statuses));
  assert.equal(fields.socialHistory, "Marital status: Single\nCaffeine use\nAlcohol use: 2 beers a week\nHistory of substance abuse treatment\nEmployed");
});

test("a ticked None is no medical problem, and minute answers are worded for the note", () => {
  const none = sheet
    .replace("**General Medical Problems:**\n- Name: Lungs\nDescription: Asthma\n", "**General Medical Problems:**\n- Name: Lungs\nDescription: Asthma\n- Name: None\nDescription: N/A\n")
    .replace(/\*\*Specific Medical Problems:\*\*\n[\s\S]*?(?=\*\*Family Medical Conditions)/, "**Specific Medical Problems:**\n- Name: None\nDescription: N/A\nType: N/A\n")
    .replace("Nap Duration Minutes: N/A", "Nap Duration Minutes: 60\nAverage Minutes To Doze: 5");
  const { fields, missing } = parseContextSheet(none);
  assert.equal(fields.pastMedicalHistory, "Lungs: Asthma");
  assert.equal(fields.pastSurgicalHistory, "None reported");
  assert.ok(!missing.includes("Past surgical history"));
  assert.match(fields.sleepQuestionnaire, /Nap duration: 60 minutes\nAverage time to fall asleep: 5 minutes/);
  const onlyNone = parseContextSheet(none.replace("- Name: Lungs\nDescription: Asthma\n- Name: None", "- Name: None")).fields;
  assert.equal(onlyNone.pastMedicalHistory, "None reported");
});

test("on a sheet with several visits the newest answer wins, and the study and compliance sections fill .hst and .cpap", () => {
  const { fields, sections } = parseContextSheet(visits);
  // The follow-up Epworth replaces the intake one. Nothing is merged between the two forms.
  assert.equal(fields.ess, "Reading: High (3)\nWatching TV: None (0)\nTotal score: 3");
  assert.equal(fields.weight, "190 lbs (86.2 kg)");
  // A question the follow-up form does not ask keeps its intake answer.
  assert.equal(fields.height, "5 ft 3 in");
  assert.equal(fields.bmi, "33.7");
  assert.equal(fields.socialHistory, "Marital status: Married\nEmployed");
  // A blank follow-up list is no answer, so a recorded allergy is never dropped.
  assert.equal(fields.allergies, "Example allergen\nSecond allergen");
  // The practice's own medication list comes before either form.
  assert.equal(fields.meds, "Test drug 10mg — Twice a day");
  assert.equal(parseContextSheet(visits.replace("## Active Medications\n- Test drug 10mg — Twice a day\n", "")).fields.meds, "Test drug 10mg — Twice a day\nOld drug 5 mg — Once a day (stopped)");
  assert.equal(fields.sleepQuestionnaire, [
    "New symptoms since last visit: No", "Sleep status: Better", "Current sleep treatment: CPAP/BiPAP machine", "PAP nightly use: Yes",
    "PAP mask issues: Yes; Sore nose", "Average bedtime: 11:00 PM", "Average hours slept: 6",
    // Intake answers that are still the latest are labelled. "On PAP: No" is out of date and left out.
    "Reported at intake:", "Sleep behaviors: Snoring; Apnea (i.e. lapses in breathing, periods of no breathing)", "Sleep history: Drowsy during the day",
    "Takes naps: No", "Past sleep study: Yes; Study type: HST; Study date: 2020",
  ].join("\n"));
  assert.equal(fields.hst, [
    "HST date: 09/05/2026.", "Recording time: 8 hours 40 minutes.",
    "Respiratory findings: AHI (3%) 11.3 events/hour; AHI (4%) 7.6 events/hour; RDI 11.5 events/hour.",
    "Oximetry: mean SpO2 95%; nadir 81%.", "Impression: Mild obstructive sleep apnea.", "Recommendations: 1. Offer APAP.",
  ].join("\n"));
  assert.equal(fields.cpap, [
    "PAP compliance period: 11/09/2026 - 12/08/2026.", "Usage days: 30/30 days (100%).", "Days with at least 4 hours: 25 days (83%).",
    "Average usage on days used: 5 hours 7 minutes.", "Settings: AutoSet 5-15 cmH2O.", "95th percentile pressure: 11.7 cmH2O.",
    "95th percentile leak: 11.8 L/min.", "Residual AHI: 3.1 events/hour.",
  ].join("\n"));
  // The previous note stays whole. Its own questionnaire and signature lines are not read as answers.
  assert.equal(fields.previousNote, [
    "Clinical Note: 09-12-2026 - Example Clinician (2026-09-12)", "Sleep Questionnaire:", "Average Bedtime: 10:00 PM", "Epworth Score: 20",
    "Meds:", "No medications reported.", "#   SIGNED BY Example Clinician", "Referral Documents (2026-01-05)", "Referral documents received via external upload.",
  ].join("\n"));
  // Whatever the summaries leave out is still available.
  assert.match(fields.additional, /^HST data report — Type: HST; REM AHI: 27\.7$/m);
  assert.match(fields.additional, /^PAP compliance detail — Current PAP Settings \(PAP Therapy order, 09\/12\/2026\); Mode: CPAP Auto; Average AHI: 3\.1; Central apnea index: 0\.3$/m);
  assert.match(fields.additional, /^Prior sleep study — DRW \(2021-08-26\)\nDIAGNOSIS: VERTIGO\nPrior sleep study — PSG \(2021-08-26\) \(no details on the sheet\)$/m);
  assert.doesNotMatch(fields.additional, /Prescriptions|Custom Option|INTERPRETATION/);
  for (const { field } of sections) assert.ok(pdfFieldTokens.includes("." + field.toLowerCase()), `${field} needs a dot phrase`);

  // A report from a different night is never attached to these measurements.
  const otherNight = parseContextSheet(visits.replace("RECORDING DATE: 09/05/2026", "RECORDING DATE: 10/01/2026")).fields;
  assert.match(otherNight.hst, /^HST date: 10\/01\/2026\./);
  assert.doesNotMatch(otherNight.hst, /Impression|Recommendations/);
  assert.match(otherNight.additional, /Prior sleep study — HST CheckMe: 09-05-2026/);
  // Without the data block, the newest study report is summarized on its own.
  assert.equal(parseContextSheet(visits.replace(/## HST Data Report[^]*?(?=## Follow-up Forms)/, "")).fields.hst,
    "HST date: 09/05/2026.\nImpression: Mild obstructive sleep apnea.\nRecommendations: 1. Offer APAP.");
  // Copied without formatting marks, the answers come out the same.
  const plain = parseContextSheet(visits.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "")).fields;
  for (const field of ["ess", "weight", "meds", "allergies", "sleepQuestionnaire", "hst", "cpap", "socialHistory", "symptoms", "plato"]) assert.equal(plain[field], fields[field], field);
});

test("answers that belong together come from one form, and nothing on the sheet is lost or attached to the wrong item", () => {
  const read = (body, plain) => {
    const text = "## Demographics\n**Name:** Robin Example\n**DOB:** 1980-01-02\n" + body;
    return parseContextSheet(plain ? text.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "") : text).fields;
  };
  const epworth = (reading, score) => `**Epworth Sleepiness Scale:**\n${reading ? `Reading: ${reading}\nWatching TV: ${reading}` : "N/A"}\nEpworth Score: ${score}\n`;

  // An Epworth total is never shown with another visit's ratings.
  assert.equal(read(`## Follow-up Forms\n${epworth("", "0")}## Onboarding Forms\n${epworth("High", "6")}`).ess, "Total score: 0");
  assert.equal(read(`## Follow-up Forms\n${epworth("None", "N/A")}## Onboarding Forms\n${epworth("High", "6")}`).ess, "Reading: None (0)\nWatching TV: None (0)");
  assert.equal(read("## Follow-up Forms\n**Plato Daytime:**\nN/A\nPlato Score: 5\n## Onboarding Forms\n**Plato Daytime:**\nTired: Always\nSleep Quality: 4\nPlato Score: 27\n").plato, "PLATO score: 5\nSleep quality: 4");
  // Two follow-up visits printed in one section: the first one printed is used whole.
  const twice = read(`## Follow-up Forms\n${epworth("None", "1")}**Weight:**\nPounds: 180\n${epworth("Moderate", "4")}**Weight:**\nPounds: 185\n## Onboarding Forms\n${epworth("High", "6")}**Weight:**\nPounds: 200\n**Height:**\nFeet: 5\nInches: 3\nBMI: 35.4\n`);
  assert.equal(twice.ess, "Reading: None (0)\nWatching TV: None (0)\nTotal score: 1");
  assert.equal(twice.weight, "180 lbs (81.6 kg)");
  // A BMI printed beside an older weight is recalculated. One printed beside the weight in use is kept.
  assert.equal(twice.bmi, "31.9");
  assert.equal(read("## Onboarding Forms\n**Height:**\nFeet: 5\nInches: 3\n**Weight:**\nPounds: 200\nBMI: 35.9\n").bmi, "35.9");

  // Each medication keeps its own status, with or without its bullet, and in a paste without formatting marks.
  const drug = (status, name, dose) => `Status: ${status}\nName: ${name}\nStrength: ${dose}\nFrequency: Daily\n**Prescriptions:**\nN/A\n`;
  const list = "## Onboarding Forms\n**Active Medications:**\n" + drug("ACTIVE", "Alpha", "10mg") + drug("STOPPED", "Bravo", "5mg") + drug("ACTIVE", "Charlie", "1mg");
  const expectedList = "Alpha 10mg — Daily\nBravo 5mg — Daily (stopped)\nCharlie 1mg — Daily";
  const bulleted = list.replace(/Status:/g, "- Is Custom Option: No\nStatus:");
  for (const variant of [list, bulleted]) for (const plain of [false, true]) {
    const fields = read(variant, plain);
    assert.equal(fields.meds, expectedList);
    assert.equal(fields.additional, undefined);
  }
  // A filled-in prescription is kept apart and never changes the medication's status.
  const prescribed = read(bulleted.replace("N/A", "- Prescribed On: 2026-09-12\nStatus: CANCELLED\nQuantity: 30"));
  assert.equal(prescribed.meds, expectedList);
  assert.equal(prescribed.additional, "Prescriptions — Prescribed On: 2026-09-12; Status: CANCELLED; Quantity: 30");
  // Other details stay with their medication. An unfamiliar answer after the list is not attached to the last drug.
  const detailed = read("## Onboarding Forms\n**Active Medications:**\n- Is Custom Option: No\nStatus: ACTIVE\nName: Alpha\nStrength: 10mg\nFrequency: Daily\nInstructions: Take at bedtime only\nPatient halves the dose\n**Prescriptions:**\nN/A\nPharmacy Name: Example Pharmacy\n");
  assert.equal(detailed.meds, "Alpha 10mg — Daily (Instructions: Take at bedtime only; Patient halves the dose)");
  assert.equal(detailed.additional, "Pharmacy name: Example Pharmacy");

  // A previous note is kept whole, even when it contains a heading, a form-like answer or an N/A line.
  const noted = read(`## Previous Note\n### Clinical Note (2026-09-12)\nAllergies:\nN/A\n## Plan\nEpworth Score: 20\n**Weight:**\nPounds: 300\n## Follow-up Forms\n${epworth("None", "0")}**Weight:**\nPounds: 190\n`);
  assert.equal(noted.previousNote, "Clinical Note (2026-09-12)\nAllergies:\nN/A\n## Plan\nEpworth Score: 20\n**Weight:**\nPounds: 300");
  assert.equal(noted.ess, "Reading: None (0)\nWatching TV: None (0)\nTotal score: 0");
  assert.equal(noted.weight, "190 lbs (86.2 kg)");
  // A stray "#" line in a paste without formatting marks does not stop the sheet from being read.
  assert.equal(parseContextSheet("Demographics\nName: Robin Example\nPrevious Note\nClinical Note (2026-09-12)\n#   SIGNED BY Example Clinician\nOnboarding Forms\nWeight:\nPounds: 200\n").fields.previousNote, "Clinical Note (2026-09-12)\n#   SIGNED BY Example Clinician");

  // Only an intake "No" goes out of date. A "Yes" with its description stays.
  const treatment = "## Follow-up Forms\n**Current Sleep Treatment:**\n- Oral appliance\n## Onboarding Forms\n**Is On PAP:**\n";
  assert.equal(read(treatment + "Response: Yes\nDescription: BiPAP 14/8 since 2019\n").sleepQuestionnaire, "Current sleep treatment: Oral appliance\nReported at intake:\nOn PAP: Yes; Description: BiPAP 14/8 since 2019");
  assert.equal(read(treatment + "Response: No\nDescription: N/A\n").sleepQuestionnaire, "Current sleep treatment: Oral appliance");
  // Sections printed empty are not studies.
  const empty = read("## Prior Sleep Studies\nN/A\n## Compliance\nN/A\n## HST Data Report\nTYPE: N/A\nAHI 3: N/A\n## Onboarding Forms\n**Past Sleep Study:**\nResponse: No\n**Is On PAP:**\nResponse: No\n");
  assert.deepEqual([empty.sleepQuestionnaire, empty.additional, empty.hst, empty.cpap], ["Past sleep study: No\nOn PAP: No", undefined, undefined, undefined]);

  // A titration report that mentions an earlier HST is not the home sleep test.
  const titration = read("## Prior Sleep Studies\n### PSG Titration (2026-10-15)\nDate of Study: 10/15/2026\nPrior HST showed AHI 22.\nIMPRESSION: Optimal pressure 11 cmH2O.\n### HST CheckMe: 09-05-2026 (2026-09-09)\nDate of Study: 09/05/2026\nREM AHI 31.0, AHI 14.2\nINTERPRETATION: Moderate obstructive sleep apnea.\n");
  assert.equal(titration.hst, "HST date: 09/05/2026.\nRespiratory findings: AHI 14.2 events/hour.\nImpression: Moderate obstructive sleep apnea.");
  assert.match(titration.additional, /^Prior sleep study — PSG Titration \(2026-10-15\)\nDate of Study: 10\/15\/2026\nPrior HST showed AHI 22\./);
  // The study date survives a year-first date, and values the summary cannot show are kept under .additional.
  const partial = read("## HST Data Report\nRECORDING DATE: 2026-09-05\nTOTAL RECORDING MINUTES: 520\nAHI 3: 11.3\nODI 4: 9.2\n");
  assert.equal(partial.hst, "HST date: 09/05/2026.\nRecording time: 520 minutes.\nRespiratory findings: AHI (3%) 11.3 events/hour.");
  assert.equal(partial.additional, "HST data report — ODI 4: 9.2");
  assert.equal(read("## HST Data Report\nTYPE: HST\nRECORDING DATE: 09/05/2026\nTOTAL RECORDING HOURS: 8\nAHI 3: N/A\n").additional, "HST data report — Recording Date: 09/05/2026; Recording Time: 8 hours; Type: HST");
  assert.equal(read("## HST Data Report\nREM AHI: 27.7\nTechnician comment: poor signal\n").additional, "HST data report — REM AHI: 27.7; Technician comment: poor signal");
  // Report text ahead of the interpretation is kept when the report is joined to its measurements.
  const joined = read("## Prior Sleep Studies\n### HST CheckMe: 09-05-2026 (2026-09-09)\nDate of Study: 09/05/2026\nCARDIAC PARAMETERS: The baseline heart rate was 70.\nINTERPRETATION: Moderate obstructive sleep apnea.\n## HST Data Report\nRECORDING DATE: 09/05/2026\nAHI 3: 14.2\n");
  assert.equal(joined.hst, "HST date: 09/05/2026.\nRespiratory findings: AHI (3%) 14.2 events/hour.\nImpression: Moderate obstructive sleep apnea.");
  assert.equal(joined.additional, "HST report detail — HST CheckMe: 09-05-2026 (2026-09-09)\nCARDIAC PARAMETERS: The baseline heart rate was 70.");

  // A follow-up form with no sleep answers still marks the intake answers as old. Usage data means the intake "On PAP: No" is out of date.
  const quiet = read("## Compliance\nUSAGE DAYS RECORDED: 30/30 days\n## Follow-up Forms\n**Weight:**\nPounds: 190\n## Onboarding Forms\n**Sleep Behaviors:**\n- Snoring\nAverage Hours Slept: 4\n**Is On PAP:**\nResponse: No\n");
  assert.equal(quiet.sleepQuestionnaire, "Reported at intake:\nSleep behaviors: Snoring\nAverage hours slept: 4");
  // An empty medication row or a zero height on the newer form is no answer, so the intake answer stands.
  const row = (status, name) => `**Active Medications:**\n- Is Custom Option: No\nStatus: ${status}\nName: ${name}\nStrength: N/A\nFrequency: N/A\n**Prescriptions:**\nN/A\n`;
  const unanswered = read(`## Follow-up Forms\n**Height:**\nFeet: 0\nInches: 0\n${row("N/A", "N/A")}## Onboarding Forms\n**Height:**\nFeet: 5\nInches: 3\n${row("ACTIVE", "Intake drug")}`);
  assert.deepEqual([unanswered.meds, unanswered.height], ["Intake drug", "5 ft 3 in"]);
  // Two wordings of one question are still one question.
  const worded = read(`## Active Medications\n- Test drug 10mg\n## Follow-up Forms\n**Epworth Sleepiness Scale (ESS):**\nReading: High\nEpworth Score: 3\n${row("STOPPED", "Old drug").replace("Active", "Current")}## Onboarding Forms\n${epworth("Slight", "2")}`);
  assert.deepEqual([worded.ess, worded.meds], ["Reading: High (3)\nTotal score: 3", "Test drug 10mg"]);
  // A lone follow-up "Sleep Quality" answer replaces only that answer. The intake PLATO answers stay.
  assert.equal(read("## Follow-up Forms\nSleep Quality: 8\n## Onboarding Forms\n**Plato Daytime:**\nTired: Always\nSleep Quality: 4\nPlato Score: 27\n").plato, "Sleep quality: 8\nDaytime — Tired: Always\nPLATO score: 27");

  // Compliance: a fixed pressure is shown, units are not doubled, and a value the summary does not print stays in the detail.
  const fixed = read("## Compliance\nMode: CPAP\nMin Pressure: 10 cmH2O\nMax Pressure: N/A\nUSAGE DAYS PERCENTAGE: 90%\n95 TH PERCENTILE CM H2 O PRESSURE: 11.7 cmH2O\nAPNEA HYPOPNEA INDEX: 3.1 events/hr\nUSAGE DAYS 4 HOURS OR MORE: 25 days (83%)\nUSAGE DAYS 4 HOURS OR MORE PERCENTAGE: 83%\n");
  assert.equal(fixed.cpap, "Days with at least 4 hours: 25 days (83%).\nSettings: CPAP 10 cmH2O.\n95th percentile pressure: 11.7 cmH2O.\nResidual AHI: 3.1 events/hr.");
  assert.equal(fixed.additional, "PAP compliance detail — Usage days percentage: 90%");
  // A second usage period is never mixed into the first.
  const periods = read("## Compliance\nUSAGE DAYS RECORDED: 30/30 days\nUSAGE DAYS RECORDED: 20/90 days\nUSAGE DAYS PERCENTAGE: 22%\n");
  assert.equal(periods.cpap, "Usage days: 30/30 days.");
  assert.equal(periods.additional, "PAP compliance detail — Usage days recorded: 20/90 days; Usage days percentage: 22%");
});

test("pasting a context sheet fills the note, opens its summary, adds to the same patient and can be undone", async context => {
  const originalWindow = globalThis.window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = {};
  const load = moduleLoader({ "pdfjs-dist": {}, "pdfjs-dist/build/pdf.worker.min.mjs?url": "/worker.mjs" });
  const { resolveMeasurementTokens } = load("app/lib/pdf.ts");
  const { usePdfImports } = load("app/hooks/use-pdf-imports.ts");
  const template = "Dx: .diagnoses\nGoals: .visitgoals\nMeds: .meds\nESS: .ess\nPLATO: .plato\nPMH: .pastmedicalhistory\nPSH: .pastsurgicalhistory";
  const view = { innerText: template, innerHTML: template };
  const messages = [];
  let patientChanges = 0;
  const editor = {
    noteRef: { current: view },
    get noteHtml() { return view.innerHTML; },
    populateMeasurementTokensInNote(fields) {
      const updated = resolveMeasurementTokens(view.innerHTML, fields, true);
      if (updated === view.innerHTML) return false;
      view.innerHTML = updated; view.innerText = updated; return true;
    },
    insertEditorText(value) { view.innerText += value; view.innerHTML += value; },
    setEditorText(value, html = value) { view.innerText = value; view.innerHTML = html; },
  };
  let api, root;
  function Harness() { api = usePdfImports(editor, message => messages.push(message), () => { patientChanges++; editor.setEditorText(""); return true; }); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  context.after(async () => { await act(async () => root.unmount()); globalThis.window = originalWindow; });
  const paste = async text => {
    await act(async () => api.setContextPasteText(text));
    await act(async () => api.importContextSheet({ preventDefault() {} }));
  };

  await paste("## Active Diagnoses\n- Snoring");
  assert.match(api.pdfStatus, /Patient name not found/);
  assert.equal(api.pdfMeasurements, null);
  assert.equal(view.innerText, template);

  await paste(sheet);
  assert.equal(api.pdfMeasurements.name, "Robin Example");
  assert.match(view.innerText, /Dx: Snoring \(R06\.83\)/);
  assert.match(view.innerText, /PLATO: Daytime — Tired: Always/);
  assert.match(view.innerText, /Total score: 7/);
  // The sheet marks medications N/A, so the note says none were reported.
  assert.match(view.innerText, /Meds: None reported/);
  assert.equal(api.summaryTitle, "Context sheet summary");
  assert.equal(api.summaryNote, "");
  assert.match(api.referralText, /Active orders\nHST: HST — Pending/);
  assert.equal(api.showContextPaste, false);
  assert.equal(api.contextPasteText, "");
  assert.equal(api.canUndo, true);

  await act(async () => api.undoImport());
  assert.equal(view.innerText, template);
  assert.equal(api.pdfMeasurements, null);
  assert.equal(api.referralText, null);

  // A later sheet for the same patient keeps earlier imports. Another patient starts a new note.
  await paste(sheet);
  await act(async () => api.setHstPasteText("Patient Name: Robin Example\nDOB: 1980-01-02\nOverall AHI: 14.2"));
  await act(async () => api.importHstResults({ preventDefault() {} }));
  await paste(sheet.replace("- Cough\n", "- Wheeze\n"));
  assert.equal(patientChanges, 0);
  assert.match(api.pdfMeasurements.hst, /14\.2/);
  assert.match(api.pdfMeasurements.symptoms, /Wheeze/);
  await paste(sheet.replace("Robin Example", "Jordan Other"));
  assert.equal(patientChanges, 1);
  assert.equal(api.pdfMeasurements.name, "Jordan Other");
  assert.equal(api.pdfMeasurements.hst, undefined);
  assert.doesNotMatch(view.innerText, /Snoring|Robin/);
});
