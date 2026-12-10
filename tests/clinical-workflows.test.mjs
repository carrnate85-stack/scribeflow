import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "./load-ts-module.mjs";

const { cleanWhisperTranscript, applySpokenPunctuation, applyVocabularyCorrections, normalizeDictationPunctuation } = loadTsModule("app/lib/dictation.ts");
const { mergePatientMeasurements, EncounterSession, canUndoImport } = loadTsModule("app/lib/encounter.ts");
const { extractPdfMeasurements } = loadTsModule("app/lib/pdf.ts");
const { DictationWork, finishAndCopyNote } = loadTsModule("app/lib/copy-note.ts");
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test("HST summary distinguishes non-supine indices and requires an oxygen label for the nadir", () => {
  const { extractHstSummary } = loadTsModule("app/lib/pdf.ts");
  for (const position of ["Non-supine", "Non supine", "Non‑supine", "Nonsupine"]) {
    const nonSupine = position + " AHI: 2.5";
    assert.equal(extractHstSummary(nonSupine), undefined);
    assert.equal(extractHstSummary(nonSupine + "\nSupine AHI: 21.2"), "Respiratory findings: supine AHI 21.2 events/hour.");
  }
  assert.equal(extractHstSummary("Heart rate minimum: 51 bpm"), undefined);
  for (const reading of ["SpO2 Nadir: 89%", "Minimum SpO₂: 89%", "Oxygen saturation (min): 89%"]) {
    assert.equal(extractHstSummary("Heart rate minimum: 51 bpm\n" + reading), "Oximetry: nadir 89%.");
  }
});

test("PAP summary preserves the averaging denominator and recognizes the printed four-hour comparison", () => {
  const { extractCpapSummary } = loadTsModule("app/lib/pdf.ts");
  for (const mark of ["≥", ">="]) {
    const text = "Usage days 15/30 days (50%)\nAverage usage (total days) 3 hours 10 minutes\n" + mark + " 4 hours 10 days (33%)";
    assert.equal(extractCpapSummary(text), "Usage days: 15/30 days (50%).\nDays with at least 4 hours: 10 days (33%).\nAverage usage across all days: 3 hours 10 minutes.");
  }
  assert.equal(extractCpapSummary("Average usage (days used) 6 hours 20 minutes"), "Average usage on days used: 6 hours 20 minutes.");
  assert.equal(extractCpapSummary("< 4 hours 5 days (17%)"), undefined);
});

test("intake allergies stop before immunizations, with and without a documented reaction", () => {
  for (const heading of ["Immunizations", "Immunisation history", "Vaccinations", "Vaccines administered"]) {
    for (const separator of ["\n", " "]) {
      const rest = separator + heading + ":\nInfluenza vaccine\nSocial History: Never smoked";
      assert.equal(extractPdfMeasurements("Allergies:" + rest).allergies, undefined);
      assert.equal(extractPdfMeasurements("Allergies: Latex (rash)" + rest).allergies, "Latex (rash)");
    }
  }
});

test("follow-up ESS uses current assessments and skips unanswered numbered questions before a printed total", () => {
  assert.equal(extractPdfMeasurements("Previous ESS: 12/24\nCurrent ESS: 3/24").ess, "3/24");
  assert.equal(extractPdfMeasurements("Previous ESS: 12/24").ess, undefined);
  const form = "Epworth Sleep Score:\n1. Sitting and reading: Moderate\n2. Watching TV:\n3. As a passenger: Slight\nSCORE: 3\nDaytime & Nighttime Experiences (PLATO): SCORE: 19";
  assert.equal(extractPdfMeasurements(form).ess, "1. Sitting and reading: Moderate (2)\n3. As a passenger: Slight (1)\nSCORE: 3");
});

test("sleep follow-ups recognize documented ESS scores and preserve questionnaire boundaries", () => {
  const { extractSleepFormFields } = loadTsModule("app/lib/pdf.ts");
  assert.deepEqual(extractSleepFormFields("Sleep Questionnaire:\nTakes naps: No\nEpworth Sleepiness Scale (ESS): 0/24"), {sleepQuestionnaire: "Takes naps: No", ess: "0/24"});
  assert.deepEqual(extractSleepFormFields("Sleep Questionnaire:\nTakes naps: Yes\nDaytime & Nighttime Experiences (PLATO):\nSCORE: 17"), {sleepQuestionnaire: "Takes naps: Yes"});
  assert.deepEqual(extractSleepFormFields("Epworth Sleep Score:\nDaytime & Nighttime Experiences (PLATO):\nSCORE: 17"), {});
  assert.deepEqual(extractSleepFormFields("Epworth Sleep Score: 25"), {});
});

test("follow-up forms keep allergies and all social-history answers within their sections", () => {
  const { extractReferral } = loadTsModule("app/lib/referral.ts");
  const rows = [
    "Active Medications: Test medicine", "Medication Allergies:",
    "The patient is allergic to the following medications:", "- Example allergen (rash)",
    "Social History:", "Marital Status: Married", "Patient reports the following social history: None",
    "Sleep Questionnaire:", "Subjective sleep quality: Good",
  ];
  for (const extract of [extractPdfMeasurements, extractReferral]) {
    const result = extract(rows.join("\n"));
    assert.equal(result.allergies, "- Example allergen (rash)");
    assert.equal(result.socialHistory, "Marital Status: Married\nPatient reports the following social history: None");
    assert.equal(result.meds, "Test medicine");
  }
  const sameLine = extractPdfMeasurements("Drug Allergies: Latex Social History: Never smoked Family History: Unknown");
  assert.equal(sameLine.allergies, "Latex");
  assert.equal(sameLine.socialHistory, "Never smoked");
  const blank = extractPdfMeasurements("Medication Allergies:\nThe patient is allergic to the following medications:\nSocial History:\nSleep Questionnaire: Good");
  assert.equal(blank.allergies, undefined);
  assert.equal(blank.socialHistory, undefined);
  assert.equal(extractPdfMeasurements("Allergies\nNKDA").allergies, "NKDA");
  assert.equal(extractPdfMeasurements("Patient reports the following social history: Retired\nFamily History: Unknown").socialHistory, "Retired");
});

test("both dictation paths preserve numeric values, ratios, and spoken punctuation", () => {
  for (const input of ["Take 2.5 mg nightly", "AHI is 3.2", "BMI is 28.6", "Take .5 mg", "Ratio 1:2", "Review at 10:30", "Change by -0.5 mg"]) {
    assert.equal(applySpokenPunctuation(cleanWhisperTranscript(input)), input);
    assert.equal(applySpokenPunctuation(input), input);
  }
  assert.equal(applySpokenPunctuation(cleanWhisperTranscript("take 2.5 mg period new line AHI is 3.2")), "Take 2.5 mg.\nAHI is 3.2");
  assert.equal(applySpokenPunctuation(applyVocabularyCorrections("dose low", [{ heard: "low", replacement: "0.25 mg" }])), "Dose 0.25 mg");
  assert.equal(normalizeDictationPunctuation("snoring,, waking tired,. Next visit"), "snoring, waking tired. Next visit");
  assert.equal(cleanWhisperTranscript("patient is well thank you for watching"), "patient is well");
});

test("both dictation paths format spoken pressure pairs with a slash", () => {
  const examples = [
    ["5 over 15", "5/15"],
    ["CPAP five over fifteen", "CPAP 5/15"],
    ["BiPAP 15 over 5", "BiPAP 15/5"],
    ["Pressure twenty-five over ten", "Pressure 25/10"],
    ["Pressure 5.5 over 15.5", "Pressure 5.5/15.5"],
    ["5 OVER fifteen and 8 over 12", "5/15 and 8/12"],
    ["BiPAP sixteen over eight", "BiPAP 16/8"],
    ["Pressure twenty five over twelve", "Pressure 25/12"],
    ["CPAP 6 slash 14", "CPAP 6/14"],
    ["BiPAP eighteen forward slash six", "BiPAP 18/6"],
    ["10 divided by 5", "10/5"],
    ["120 over 80", "120/80"],
    ["CPAP 5/15", "CPAP 5/15"],
    ["AHI is 2.5", "AHI is 2.5"],
    ["Review over the next 5 days", "Review over the next 5 days"],
    ["Pressure over 15", "Pressure over 15"],
  ];
  for (const [input, expected] of examples) {
    assert.equal(applySpokenPunctuation(input), expected);
    assert.equal(applySpokenPunctuation(cleanWhisperTranscript(input)), expected);
  }
});

test("new intake cannot inherit PAP/HST or fields from the prior patient", () => {
  const previous = { name: "Jordan Smith", cpap: "Prior PAP", hst: "Prior HST", allergies: "Prior allergy" };
  const intake = extractPdfMeasurements("Name: Taylor Jones Date of Birth: 01/01/1980 Gender: Female");
  const next = mergePatientMeasurements(previous, intake, "intake");
  assert.equal(next.name, "Taylor Jones");
  assert.equal(next.cpap, undefined); assert.equal(next.hst, undefined); assert.equal(next.allergies, undefined);
  assert.throws(() => mergePatientMeasurements(next, { name: "Jordan Smith", hst: "wrong patient" }, "hst"), /mismatch/);
  assert.throws(() => mergePatientMeasurements(null, { name: "Jordan Smith", hst: "report" }, "hst"), /intake/);
  assert.deepEqual(mergePatientMeasurements(next, { name: "Misread Name", cpap: "PAP summary" }, "cpap"), { ...next, cpap: "PAP summary" });
  assert.deepEqual(mergePatientMeasurements(null, { cpap: "PAP summary" }, "cpap"), { cpap: "PAP summary" });
});

test("a note switch invalidates an import started before the switch", () => {
  const session = new EncounterSession(); const upload = session.current;
  session.invalidate(); assert.equal(session.accepts(upload), false);
  assert.equal(session.accepts(session.current), true);
});

test("undo is unavailable after editing or switching the note", () => {
  const snapshot = { generation: 1, before: { text: "before", html: "before", measurements: null }, afterHtml: "imported" };
  assert.equal(canUndoImport(snapshot, 1, "imported"), true);
  assert.equal(canUndoImport(snapshot, 1, "edited after import"), false);
  assert.equal(canUndoImport(snapshot, 2, "imported"), false);
});

test("copy waits for every final transcription and reads the completed note", async () => {
  const work = new DictationWork(), first = deferred(), second = deferred();
  let note = "", copied = "", marked = false;
  const results = [];
  const commit = () => { if (results[0] && results[1]) note = results.join(" "); };
  work.track(first.promise.then(text => { results[0] = text; commit(); }), 1);
  work.track(second.promise.then(text => { results[1] = text; commit(); }), 1);
  const copying = finishAndCopyNote({ finish: () => work.finish(1), isCurrent: () => true, read: () => ({ text: note, html: note }), write: async content => { copied = content.text; }, markCopied: () => { marked = true; } });
  second.resolve("Final sentence."); await Promise.resolve();
  assert.equal(copied, ""); assert.equal(marked, false);
  first.resolve("First sentence."); await copying;
  assert.equal(copied, "First sentence. Final sentence."); assert.equal(marked, true);
});

test("failed transcription blocks copy and leaves the note uncopied", async () => {
  const work = new DictationWork(), segment = deferred(); let wrote = false;
  work.track(segment.promise, 1);
  const copying = finishAndCopyNote({ finish: () => work.finish(1), isCurrent: () => true, read: () => ({ text: "partial", html: "partial" }), write: async () => { wrote = true; }, markCopied: () => assert.fail("must not mark copied") });
  segment.reject(new Error("service failed"));
  await assert.rejects(copying, /could not be transcribed/); assert.equal(wrote, false);
});

test("switching notes during transcription cancels copy", async () => {
  const finishing = deferred(); let current = true;
  const copying = finishAndCopyNote({ finish: () => finishing.promise, isCurrent: () => current, read: () => assert.fail("new note must not be read"), write: async () => assert.fail("must not copy"), markCopied: () => assert.fail("must not mark copied") });
  current = false; finishing.resolve(); assert.equal(await copying, false);
});

test("clipboard failure and editing during clipboard write cannot mark new text copied", async () => {
  const failure = { finish: async () => {}, isCurrent: () => true, read: () => ({ text: "note", html: "note" }), write: async () => { throw new Error("permission denied"); }, markCopied: () => assert.fail("must not mark copied") };
  await assert.rejects(finishAndCopyNote(failure), /permission denied/);
  let text = "old";
  assert.equal(await finishAndCopyNote({ ...failure, read: () => ({ text, html: text }), write: async () => { text = "new"; } }), false);
});

test("copy cancellation and timeout never touch the clipboard", async () => {
  const options = { finish: () => new Promise(() => {}), isCurrent: () => true, read: () => assert.fail(), write: async () => assert.fail(), markCopied: () => assert.fail() };
  await assert.rejects(finishAndCopyNote({ ...options, timeoutMs: 5 }), /taking too long/);
  const controller = new AbortController();
  const copying = finishAndCopyNote({ ...options, signal: controller.signal });
  controller.abort(); await assert.rejects(copying, /cancelled/);
});
