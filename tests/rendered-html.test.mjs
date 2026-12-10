import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadTsModule } from "./load-ts-module.mjs";
const { extractCpapSummary, extractHstSummary, extractPdfMeasurements, extractHstPatientName, patientNamesMatch } = loadTsModule("app/lib/pdf.ts");

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("renders the clinical dictation workspace", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  assert.match(
    response.headers.get("content-security-policy") ?? "",
    /connect-src 'self'/,
  );
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");

  const html = await response.text();
  assert.match(html, /<title>ScribeFlow — Clinical Dictation<\/title>/i);
  assert.match(html, /Clinical dictation/);
  assert.match(html, /Writing tools/);
  assert.match(html, /Start dictating or choose a template/);
  assert.match(html, /aria-label="Dictation engine"[\s\S]*?GPT Transcribe/);
  assert.doesNotMatch(html, /Nemotron/);
  assert.match(html, /Dictation stays on this device/);
  assert.match(html, /Library syncs through OneDrive/);
  assert.match(html, /Patient:/);
  assert.match(html, /aria-label="Bold"/);
  assert.match(html, /aria-label="Underline"/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("release checks include lint, type checks, and behavioral tests", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.test, /typecheck/);
  assert.match(pkg.scripts.test, /lint/);
  assert.match(pkg.scripts.test, /node --test/);
});

test("extracts past medical history only through the next section", async () => {
  const intakeText = [
    "Medication Allergies: None",
    "Past Medical History:",
    "The patient has the following past medical history:",
    "Asthma",
    "Hypertension",
    "Past Surgical History:",
    "Appendectomy",
  ].join("\n");
  const extracted = extractPdfMeasurements(intakeText).pastMedicalHistory;

  assert.equal(extracted, "Asthma\nHypertension");
});

test("summarizes PAP compliance metrics for the .cpap field", async () => {
  const reportText = [
    "Compliance Report",
    "Usage 07/06/2026 - 08/04/2026",
    "Usage days 28/30 days (93%)",
    ">= 4 hours 23 days (77%)",
    "Average usage (days used) 5 hours 20 minutes",
    "Mode AutoSet",
    "Min Pressure 7 cmH2O",
    "Max Pressure 12 cmH2O",
    "Pressure - cmH2O Median: 10.0 95th percentile: 11.5 Maximum: 11.8",
    "Leaks - L/min Median: 14.5 95th percentile: 23.6 Maximum: 34.4",
    "Events per hour AI: 0.4 HI: 0.1 AHI: 0.5",
  ].join("\n");

  assert.equal(
    extractCpapSummary(reportText),
    [
      "PAP compliance period: 07/06/2026 - 08/04/2026.",
      "Usage days: 28/30 days (93%).",
      "Days with at least 4 hours: 23 days (77%).",
      "Average usage on days used: 5 hours 20 minutes.",
      "Settings: AutoSet 7-12 cmH2O.",
      "95th percentile pressure: 11.5 cmH2O.",
      "95th percentile leak: 23.6 L/min.",
      "Residual AHI: 0.5 events/hour.",
    ].join("\n"),
  );

  const airViewFixedCpapText = [
    "Compliance Report",
    "Patient ID: AHI 731",
    "Usage 03/01/2025 - 03/30/2025",
    "Usage days 25/30 days (83%)",
    ">= 4 hours 22 days (73%)",
    "Average usage (total days) 6 hours 00 minutes",
    "Average usage (days used) 7 hours 12 minutes",
    "AirSense 11 AutoSet",
    "Mode CPAP",
    "Set pressure 10.6 cmH2O",
    "Therapy",
    "Leaks - L/min Median: 1.2 95th percentile: 8.4 Maximum: 14.3",
    "Events per hour AI: 0.4 HI: 0.3 AHI: 0.7",
    "Patient ID: AHI 731",
    "Used/day (avg.) 7.2 hrs.",
    "AHI (events/hour) AHI 0.7 HI 0.3 AI 0.4",
  ].join("\n");

  assert.equal(
    extractCpapSummary(airViewFixedCpapText),
    [
      "PAP compliance period: 03/01/2025 - 03/30/2025.",
      "Usage days: 25/30 days (83%).",
      "Days with at least 4 hours: 22 days (73%).",
      "Average usage on days used: 7 hours 12 minutes.",
      "Settings: CPAP 10.6 cmH2O.",
      "95th percentile leak: 8.4 L/min.",
      "Residual AHI: 0.7 events/hour.",
    ].join("\n"),
  );

  assert.equal(
    extractCpapSummary(
      [
        "Patient ID: AHI 804",
        "Usage days 1/1 days (100%)",
        "Used/day (avg.) 6.5 hrs.",
        "Mode CPAP Set pressure 10 cmH2O",
        "AHI: 1.4",
      ].join("\n"),
    ),
    "Usage days: 1/1 days (100%).\nAverage usage on days used: 6.5 hrs.\nSettings: CPAP 10 cmH2O.\nResidual AHI: 1.4 events/hour.",
  );
});

test("requires the pasted HST patient name to match the current intake", async () => {
  const safety = { extractHstPatientName, patientNamesMatch };

  assert.equal(
    safety.extractHstPatientName(
      "Patient Name: Smith, Jordan A.  DOB: 01/02/1980 Study Date: 08/18/2026",
    ),
    "Smith, Jordan A.",
  );
  assert.equal(safety.patientNamesMatch("Jordan Smith", "Smith, Jordan A."), true);
  assert.equal(safety.patientNamesMatch("Jordan Smith", "Taylor Smith"), false);
  assert.equal(safety.patientNamesMatch("Jordan Smith", "Jordan Jones"), false);
});

test("summarizes pasted HST metrics for the .hst field", async () => {
  const reportText = [
    "Home Sleep Test",
    "Patient Name: Jordan Smith",
    "Study Date: 08/18/2026",
    "Total Recording Time: 7 hours 14 minutes",
    "AHI 3% (AASM 1A): 18.6 events/hour",
    "AHI-4%: 14.2 events/hour",
    "Supine REI: 27.4 events/hour",
    "ODI: 17.9 events/hour",
    "Mean SpO2: 93%",
    "SpO2 Nadir: 82%",
    "Time at <= 88%: 6.4 minutes",
    "Impression:",
    "1. Moderate obstructive sleep apnea with a positional component.",
    "2. Sleep-related hypoxemia was observed during the recording.",
    "The findings should be correlated with the patient's clinical history.",
    "Recommendations:",
    "1. Consider PAP therapy.",
    "2. Avoid driving while drowsy.",
    "Report Status:",
    "Final",
  ].join("\n");

  assert.equal(
    extractHstSummary(reportText),
    [
      "HST date: 08/18/2026.",
      "Recording time: 7 hours 14 minutes.",
      "Respiratory findings: AHI (3%) 18.6 events/hour; AHI (4%) 14.2 events/hour; supine REI 27.4 events/hour; ODI 17.9 events/hour.",
      "Oximetry: mean SpO2 93%; nadir 82%; <=88% for 6.4 minutes.",
      [
        "Impression: 1. Moderate obstructive sleep apnea with a positional component.",
        "2. Sleep-related hypoxemia was observed during the recording.",
        "The findings should be correlated with the patient's clinical history.",
      ].join("\n"),
      [
        "Recommendations: 1. Consider PAP therapy.",
        "2. Avoid driving while drowsy.",
      ].join("\n"),
    ].join("\n"),
  );
  assert.equal(
    extractHstSummary("Overall REI: 9.2 events/hour"),
    "Respiratory findings: REI 9.2 events/hour.",
    "falls back to the overall AHI or REI when scored thresholds are absent",
  );
  assert.equal(
    extractHstSummary(
      [
        "AHI 3% oxygen desaturation criteria: 22.7 events/hour",
        "AHI (4% desaturation criteria): 17.4 events/hour",
      ].join("\n"),
    ),
    "Respiratory findings: AHI (3%) 22.7 events/hour; AHI (4%) 17.4 events/hour.",
    "recognizes threshold labels that include desaturation criteria",
  );
  assert.equal(
    extractHstSummary("AHI 3%"),
    undefined,
    "never mistakes a percentage threshold for an events-per-hour result",
  );
});
