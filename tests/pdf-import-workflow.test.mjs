import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { act, create } from "react-test-renderer";
import { moduleLoader } from "./load-ts-module.mjs";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

async function workspace(context) {
  const originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  let text = "", deleted = 0, patientChanges = 0;
  let allowPatientChange = true;
  const messages = [];
  const view = { innerText: "Existing draft", innerHTML: "Existing draft" };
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
  const handle = {
    getFile: async () => ({ name: "report.pdf", size: 3, type: "application/pdf", arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
    requestPermission: async () => "granted",
    remove: async () => { deleted++; },
  };
  globalThis.window = { showOpenFilePicker: async () => [handle] };
  globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
  let parsing = null;
  const pdfjs = { GlobalWorkerOptions: {}, getDocument() {
    const captured = text, wait = parsing;
    return { promise: (async () => {
      if (wait) await wait.promise;
      return { numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: captured.split("\n").map(str => ({ str, hasEOL: true })) }), getOperatorList: async () => ({ fnArray: [] }), cleanup() {} }), cleanup() {} };
    })(), destroy() {} };
  } };
  const load = moduleLoader({ "pdfjs-dist": pdfjs, "pdfjs-dist/build/pdf.worker.min.mjs?url": "/worker.mjs" });
  const { resolveMeasurementTokens } = load("app/lib/pdf.ts");
  const { usePdfImports } = load("app/hooks/use-pdf-imports.ts");
  let api, root;
  function Harness() { api = usePdfImports(editor, message => messages.push(message), () => { if (!allowPatientChange) return false; patientChanges++; editor.setEditorText(""); return true; }); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  context.after(async () => { await act(async () => root.unmount()); globalThis.window = originalWindow; globalThis.fetch = originalFetch; });
  return {
    get api() { return api; }, view, messages,
    get deleted() { return deleted; }, get patientChanges() { return patientChanges; },
    set text(value) { text = value; },
    pauseParsing() { parsing = deferred(); return parsing; },
    async choose(value, kind = "intake") { text = value; await act(async () => api.choosePdf(kind)); },
    async deleteAfterImport(value = true) { await act(async () => api.setDeletePdfAfterScan(value)); },
    declinePatientChange() { allowPatientChange = false; },
  };
}

const intake = name => `Name: ${name} Date of Birth: 01/01/1980 Gender: Male`;
const pap = name => `Patient Name: ${name}\nUsage days 28/30 days (93%)\nAHI: 0.5`;

test("same-name intake conflicts start a fresh note, including when the two birthdays give the same age", async context => {
  const w = await workspace(context);
  await w.choose("Patient Name: Chris Example, Jr.\nDOB: 01/02/1980");
  w.view.innerHTML = w.view.innerText = "Prior patient text";
  await w.choose("Patient Name: Example, Chris Jr.\nDOB: 1980-01-02");
  assert.equal(w.patientChanges, 0);
  assert.match(w.view.innerText, /Prior patient text/);
  // A repeated intake without corroborating fields must retain known identifiers.
  await w.choose("Patient Name: Chris Example\nGender: Male");
  assert.equal(w.api.pdfMeasurements.dateOfBirth, "1980-01-02");
  await w.choose("Patient Name: Chris Example Sr.\nDOB: 01/02/1980");
  assert.equal(w.patientChanges, 1);
  assert.doesNotMatch(w.view.innerText, /Prior patient text/);
  w.view.innerHTML = w.view.innerText = "Second patient's note";
  const age = w.api.pdfMeasurements.age;
  // Both patients have had the same number of birthdays as of the test day.
  const otherBirthDay = new Date().getMonth() === 0 && new Date().getDate() === 2 ? "01" : "03";
  await w.choose("Patient Name: Chris Example Sr.\nDOB: 1980-01-" + otherBirthDay);
  assert.equal(w.api.pdfMeasurements.age, age);
  assert.equal(w.patientChanges, 2);
  assert.doesNotMatch(w.view.innerText, /Second patient's note|1980-01-/);
  assert.equal(w.api.canUndo, false);
});

test("a named intake after an unnamed PAP import clears already inserted patient text", async context => {
  const w = await workspace(context);
  w.view.innerHTML = w.view.innerText = "Device: .cpap";
  await w.choose("Usage days 28/30 days (93%)\nAHI: 0.5", "cpap");
  assert.match(w.view.innerText, /Residual AHI/);
  await w.choose(intake("New Example"));
  assert.equal(w.patientChanges, 1);
  assert.equal(w.api.pdfMeasurements.cpap, undefined);
  assert.doesNotMatch(w.view.innerText, /Residual AHI/);
});

test("HST and named referral imports reject conflicting dates of birth; PAP continues to accept an unverified name", async context => {
  const w = await workspace(context);
  await w.choose(intake("Jordan Example"));
  const wrongHeader = "Patient Name: Jordan Example\nDOB: 1980-01-02";
  await act(async () => w.api.setHstPasteText(wrongHeader + "\nOverall AHI: 14.2"));
  await act(async () => w.api.importHstResults({ preventDefault() {} }));
  assert.match(w.api.hstStatus, /mismatch/);
  assert.equal(w.api.pdfMeasurements.hst, undefined);
  await w.choose(wrongHeader + "\nPast Medical History: Asthma", "referral");
  assert.match(w.api.pdfStatus, /mismatch/);
  assert.equal(w.api.referralText, null);
  assert.equal(w.deleted, 1);
  await act(async () => w.api.setHstPasteText("Patient Name: Example, Jordan\nDOB: 1980-01-01\nOverall AHI: 14.2"));
  await act(async () => w.api.importHstResults({ preventDefault() {} }));
  assert.match(w.api.pdfMeasurements.hst, /14\.2/);
  await w.choose(pap("Other Example"), "cpap");
  assert.equal(w.patientChanges, 0);
  assert.match(w.api.pdfMeasurements.cpap, /Residual AHI/);
});

test("PAP follow-up imports both questionnaires independently of a device download or PLATO score", async context => {
  const w = await workspace(context);
  const note = "Sleep: .sleepquestionnaire\nESS: .ess\nDevice: .cpap";
  await w.choose(pap("Jordan Example"), "cpap");
  const device = w.api.pdfMeasurements.cpap;
  w.view.innerHTML = w.view.innerText = note;
  const answers = "Average hours of sleep per night: 7\nTakes naps: No";
  const source = [intake("Jordan Example"), "Sleep Questionnaire:", answers, "Epworth Sleep Score:",
    "- Sitting and reading: Moderate", "- Watching TV: Slight", "SCORE: 3",
    "Daytime & Nighttime Experiences (PLATO):", "SCORE: 17", "Therapy Usage: CPAP"].join("\n");
  await w.choose(source, "cpap");
  assert.equal(w.api.pdfMeasurements.sleepQuestionnaire, answers);
  assert.equal(w.api.pdfMeasurements.ess, "- Sitting and reading: Moderate (2)\n- Watching TV: Slight (1)\nSCORE: 3");
  assert.equal(w.api.pdfMeasurements.cpap, device);
  assert.match(w.view.innerHTML, /Takes naps: No/);
  assert.match(w.view.innerHTML, /SCORE: 3/);
  assert.match(w.view.innerHTML, /Device: \.cpap/);
  assert.doesNotMatch(w.view.innerHTML, /PLATO|17/);
  await act(async () => w.api.undoImport());
  assert.equal(w.view.innerHTML, note);
  assert.deepEqual(w.api.pdfMeasurements, { cpap: device });
});

test("the standard referral picker classifies narrative locally by default", async context => {
  const w = await workspace(context);
  const sentence = "She takes apixaban 2.5 mg twice daily.";
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    // With no OpenAI key saved, nothing but the local model is asked.
    if (url === "http://127.0.0.1:43111/gpt/key") return Response.json({ configured: false });
    assert.equal(url, "http://127.0.0.1:43111/referral/classify");
    assert.deepEqual(JSON.parse(options.body), {line: sentence});
    calls++;
    return Response.json({label: "meds"});
  };
  await w.choose("HPI: " + sentence, "referral");
  assert.equal(calls, 1);
  assert.equal(w.api.referralText, "Medications\napixaban 2.5 mg twice daily");
  assert.equal(w.view.innerText, "Existing draft");
});

test("with a saved key the referral goes to GPT only after consent, for the same patient, and falls back locally", async context => {
  const w = await workspace(context);
  const stored = new Map();
  globalThis.window.localStorage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
  const referral = "Patient: Smith, Jordan\nDx: G47.33 Obstructive sleep apnea\nMeds: Test drug 2.5 mg daily\nPMH: Asthma";
  const sent = [];
  let gpt = () => Response.json({ fields: { name: "Jordan Smith", diagnoses: ["G47.33 Obstructive sleep apnea"], meds: ["Test drug 2.5 mg daily", "Test drug 25 mg daily"], pastMedicalHistory: ["Asthma"] } });
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/gpt/key")) return Response.json({ configured: true, billingBlocked: false });
    if (url.endsWith("/files/delete-uploaded-pdf")) return Response.json({});
    // The local reader may still classify a narrative line on this PC.
    if (url.endsWith("/referral/classify")) return Response.json({ label: "other" });
    sent.push(url.replace("http://127.0.0.1:43111", ""));
    if (url.endsWith("/gpt/referral")) { assert.deepEqual(JSON.parse(options.body), { text: referral + "\n" }); return gpt(); }
    throw new Error("Unexpected request " + url);
  };
  const choose = async answer => {
    let done;
    await act(async () => { w.text = referral; done = w.api.choosePdf("referral"); await new Promise(resolve => setTimeout(resolve, 20)); });
    if (answer) {
      assert.equal(w.api.askGptReferral, true);
      await act(async () => { w.api.answerGptReferral(answer); await done; });
    } else await act(async () => { await done; });
    assert.equal(w.api.askGptReferral, false);
  };
  w.view.innerHTML = w.view.innerText = "Dx: .diagnoses";
  // Declined: the text stays on this PC.
  await choose("local");
  assert.deepEqual(sent, []);
  assert.equal(w.api.summaryNote, "");
  assert.equal(w.api.referralText, "Name: Smith, Jordan\n\nMedications\nTest drug 2.5 mg daily\n\nPast medical history\nAsthma");
  // Allowed once: the changed dose GPT returned is left out and named.
  await choose("once");
  assert.deepEqual(sent, ["/gpt/referral"]);
  assert.equal(w.api.referralText, "Name: Smith, Jordan\n\nDemographics\nName: Smith, Jordan\n\nReferral diagnoses\nG47.33 Obstructive sleep apnea\n\nMedications\nTest drug 2.5 mg daily\n\nPast medical history\nAsthma");
  assert.match(w.api.summaryNote, /^Read by GPT\. Check each section.*Left out because the wording is not in the referral: Test drug 25 mg daily\.$/);
  assert.match(w.api.pdfStatus, /^Referral read by GPT/);
  assert.equal(w.view.innerText, "Dx: .diagnoses");
  // A one-time answer is asked again. A remembered one is not.
  await choose("remember");
  await choose();
  assert.equal(sent.length, 3);
  // A failed reading says why and uses the local reader.
  gpt = () => Response.json({ error: "OpenAI reached a usage limit." }, { status: 429 });
  await choose();
  assert.equal(w.api.summaryNote, "GPT was not used: OpenAI reached a usage limit. Read by the model on this PC instead.");
  assert.match(w.api.referralText, /Medications\nTest drug 2\.5 mg daily/);
  // Another patient's referral is refused before anything is sent.
  await w.choose(intake("Taylor Jones"));
  const before = sent.length;
  await w.choose(referral, "referral");
  assert.equal(sent.length, before);
  assert.match(w.api.pdfStatus, /Patient identity mismatch/);
  assert.equal(w.api.referralText, null);
});

test("intake brings the separate histories into blank notes and partial or full templates", async context => {
  const w = await workspace(context);
  const source = intake("Taylor Example") + "\nPMHx\nAsthma since childhood\nPSH: Appendectomy in 2015\nFamily History: Diabetes";
  for (const draft of ["", "Patient: .name", "PMH: .pastmedicalhistory", "PMH: .pastmedicalhistory\nPSH: .pastsurgicalhistory"]) {
    w.view.innerText = w.view.innerHTML = draft;
    await w.choose(source);
    assert.equal(w.api.pdfMeasurements.pastMedicalHistory, "Asthma since childhood");
    assert.equal(w.view.innerText.match(/Asthma since childhood/g)?.length, 1);
    assert.match(w.view.innerText, draft.startsWith("PMH") ? /PMH: Asthma/ : /Past medical history: Asthma/);
    assert.equal(w.api.pdfMeasurements.pastSurgicalHistory, "Appendectomy in 2015");
    assert.equal(w.view.innerText.match(/Appendectomy in 2015/g)?.length, 1);
    assert.match(w.view.innerText, draft.includes(".pastsurgicalhistory") ? /PSH: Appendectomy/ : /Past surgical history: Appendectomy/);
    assert.doesNotMatch(w.view.innerText, /Diabetes/);
    await act(async () => w.api.undoImport());
    assert.equal(w.view.innerText, draft);
  }
  await w.choose(intake("Taylor Example") + "\nPast Medical History:\nPast Surgical History:\nFamily Medical History: Diabetes");
  assert.equal(w.api.pdfMeasurements.pastMedicalHistory, undefined);
  assert.equal(w.api.pdfMeasurements.pastSurgicalHistory, undefined);
  assert.doesNotMatch(w.view.innerText, /Past (?:medical|surgical) history|Diabetes/);
});

test("a referral opens separately and preserves the template, intake and PAP", async context => {
  const w = await workspace(context);
  await w.choose(intake("Jordan Smith"));
  await w.choose(pap("Jordan Smith"), "cpap");
  w.view.innerHTML = w.view.innerText = "Medications: .meds";
  await w.choose("Patient: Smith, Jordan\nCurrent meds: Test drug 2.5 mg daily\nFHx: Mother with asthma\nPSHx: No prior surgery", "referral");
  assert.match(w.api.referralText, /Medications\nTest drug 2\.5 mg daily/);
  assert.match(w.api.referralText, /Past surgical history\nNo prior surgery\n\nFamily history\nMother with asthma/);
  assert.equal(w.view.innerText, "Medications: .meds");
  assert.equal(w.api.pdfMeasurements.gender, "male");
  assert.match(w.api.pdfMeasurements.cpap, /0.5/);
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith");
  assert.equal(w.api.pdfMeasurements.familyHistory, undefined);
  assert.match(w.api.pdfMeasurements.cpap, /0.5/);
});

test("referral rejects mismatched and unsupported documents before deletion and clears stale summaries", async context => {
  const w = await workspace(context);
  await w.choose(intake("Jordan Smith"));
  const note = w.view.innerText;
  for (const input of ["Patient: Taylor Jones\nAllergies: penicillin", "Provider Name: Jordan Smith\nAssessment: well", "Patient: Jordan Smith\nAssessment: well"]) {
    await w.choose(input, "referral");
    assert.equal(w.view.innerText, note);
    assert.equal(w.deleted, 1);
    assert.equal(w.api.referralText, null);
  }
});

test("an unnamed referral opens a copyable panel in a fresh or named encounter", async context => {
  const w = await workspace(context);
  const referral = "Provider Name: Jamie Example\nPatient Name: Not available\nPMH: Asthma\nPSH: Appendectomy";
  await w.choose(referral, "referral");
  assert.equal(w.api.pdfMeasurements, null);
  assert.match(w.api.referralText, /Past surgical history\nAppendectomy/);
  assert.doesNotMatch(w.api.referralText, /Jamie Example|Not available/);
  assert.equal(w.deleted, 1);
  await w.choose(intake("Jordan Smith"));
  const previousNote = w.view.innerText;
  await w.choose(referral, "referral");
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith");
  assert.match(w.api.referralText, /Past medical history\nAsthma/);
  assert.equal(w.api.pdfMeasurements.pastMedicalHistory, undefined);
  assert.equal(w.patientChanges, 0);
  assert.match(w.api.pdfStatus, /Patient name unavailable/);
  assert.equal(w.view.innerText, previousNote);
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith");
});

test("unchecking deletion keeps the original and import supports undo", async context => {
  const w = await workspace(context);
  assert.equal(w.api.deletePdfAfterScan, true);
  await w.deleteAfterImport(false);
  await w.choose(intake("Jordan Smith"));
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith"); assert.equal(w.deleted, 0);
  assert.match(w.view.innerText, /Jordan Smith/); assert.equal(w.api.canUndo, true);
  assert.equal(w.api.review, undefined);
  await act(async () => w.api.undoImport());
  assert.equal(w.view.innerText, "Existing draft"); assert.equal(w.api.pdfMeasurements, null);
});

test("deletion is enabled by default and removes the original only after a successful import", async context => {
  const w = await workspace(context);
  assert.equal(w.api.deletePdfAfterScan, true);
  await w.choose(intake("Jordan Smith"));
  assert.equal(w.deleted, 1); assert.match(w.api.pdfStatus, /permanently deleted/);
  await w.choose("Patient Name: Taylor Jones", "cpap");
  assert.equal(w.deleted, 1); assert.match(w.api.papPdfStatus, /No PAP compliance data/);
});

test("PAP ignores mismatched names and a new intake clears previous patient results", async context => {
  const w = await workspace(context);
  await w.choose(intake("Jordan Smith"));
  await w.choose(pap("Jordan Smith"), "cpap");
  assert.match(w.api.pdfMeasurements.cpap, /0.5/);
  await w.choose(pap("Taylor Jones"), "cpap");
  assert.match(w.api.papPdfStatus, /summary ready/);
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith");
  assert.equal(w.patientChanges, 0);
  await w.choose(intake("Taylor Jones"));
  assert.equal(w.api.pdfMeasurements.name, "Taylor Jones"); assert.equal(w.api.pdfMeasurements.cpap, undefined);
  assert.equal(w.patientChanges, 1); assert.doesNotMatch(w.view.innerText, /Jordan Smith/); assert.equal(w.api.canUndo, false);
});

test("PAP without a readable name imports without intake and supports undo", async context => {
  const w = await workspace(context);
  await w.choose("Usage days 28/30 days (93%)\nAHI: 0.5", "cpap");
  assert.match(w.api.papPdfStatus, /summary ready/);
  assert.match(w.api.pdfMeasurements.cpap, /0.5/);
  assert.equal(w.api.pdfMeasurements.name, undefined);
  assert.equal(w.deleted, 1);
  await act(async () => w.api.undoImport());
  assert.equal(w.api.pdfMeasurements, null);
});

test("new note during a PDF scan discards the late result and never deletes its file", async context => {
  const w = await workspace(context); await w.deleteAfterImport();
  const wait = w.pauseParsing(); w.text = intake("Jordan Smith");
  let scan;
  await act(async () => { scan = w.api.choosePdf(); await new Promise(resolve => setTimeout(resolve, 0)); });
  await act(async () => w.api.reset());
  await act(async () => { wait.resolve(); await scan; });
  assert.equal(w.api.pdfMeasurements, null); assert.equal(w.deleted, 0);
  assert.equal(w.api.isScanningPdf, false);
});

test("declining a different patient preserves the uncopied note, current patient, and PDF", async context => {
  const w = await workspace(context);
  await w.choose(intake("Jordan Smith"));
  const previousNote = w.view.innerText;
  const previousDeletions = w.deleted;
  w.declinePatientChange(); await w.deleteAfterImport();
  await w.choose(intake("Taylor Jones"));
  assert.equal(w.view.innerText, previousNote);
  assert.equal(w.api.pdfMeasurements.name, "Jordan Smith");
  assert.equal(w.patientChanges, 0); assert.equal(w.deleted, previousDeletions);
  assert.match(w.api.pdfStatus, /cancelled/);
});
