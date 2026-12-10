import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

async function readWebEditionBuild() {
  const outputRoot = new URL("../dist-pages/", import.meta.url);
  const html = await readFile(new URL("index.html", outputRoot), "utf8");
  const assetNames = await readdir(new URL("assets/", outputRoot));
  const entryBundles = assetNames.filter(
    (name) => name.startsWith("index-") && name.endsWith(".js"),
  );
  assert.ok(entryBundles.length > 0, "expected a built web entry bundle");
  const javascript = (
    await Promise.all(
      entryBundles.map((name) =>
        readFile(new URL(`assets/${name}`, outputRoot), "utf8"),
      ),
    )
  ).join("\n");
  return { html, source: `${html}\n${javascript}` };
}

test("builds the Dragon-ready web edition without local dictation setup", async () => {
  const { html, source } = await readWebEditionBuild();
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /assets\/index-[^"']+\.js/);
  assert.match(source, /ScribeFlow Web/);
  assert.match(source, /Dragon ready/);
  assert.match(source, /ScribeFlow itself does not upload clinical content/);
  assert.match(source, /Never put PHI/);
  assert.match(source, /Intake PDF/);
  assert.match(source, /PAP PDF/);
  assert.match(source, /Paste HST/);
  assert.match(source, /Clinical note editor/);
  assert.match(source, /Shared across computers/);
  assert.match(source, /Checking shared library/);
  assert.doesNotMatch(source, /Publish|GitHub token|publishing key/);
  assert.doesNotMatch(source, /Top bar microphone selection/);
  assert.doesNotMatch(source, /Persistent dictation controls/);
  assert.doesNotMatch(source, /Install Whisper|Update Whisper\?/);
  assert.doesNotMatch(source, /Open system check|Open shared library status/);
  assert.doesNotMatch(source, /Delete after import/);
});

test("follow-up forms keep the sleep questionnaire, Epworth and PLATO scores separate", async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
  try {
    const { parseFollowUp } = await server.ssrLoadModule("/github-pages/follow-up.ts");
    const form = [
      "Medication Allergies: Latex", "Social History: Never smoked", "Sleep Questionnaire:",
      "Average hours of sleep per night: 7", "Takes naps: No", "Epworth Sleep Score:",
      "- Sitting and reading: Moderate", "- Watching TV: Slight", "SCORE: 3",
      "Daytime & Nighttime Experiences (PLATO):", "SCORE: 17",
    ].join("\n");
    const questions = { sleepQuestionnaire: "Average hours of sleep per night: 7\nTakes naps: No", ess: "- Sitting and reading: Moderate (2)\n- Watching TV: Slight (1)\nSCORE: 3" };
    assert.deepEqual(parseFollowUp(form, "cpap"), questions);
    assert.deepEqual(parseFollowUp(form, "intake"), { ...questions, allergies: "Latex", socialHistory: "Never smoked" });
    assert.deepEqual(parseFollowUp("Epworth Sleepiness Scale (ESS): 0/24", "cpap"), { ess: "0/24" });
    assert.deepEqual(parseFollowUp("Daytime & Nighttime Experiences (PLATO):\nSCORE: 17", "cpap"), {});
  } finally {
    await server.close();
  }
});

test("a pasted context sheet fills every dot phrase without one section leaking into another", async () => {
  const { source } = await readWebEditionBuild();
  assert.match(source, /Paste context sheet/);
  assert.match(source, /Import context sheet/);
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
  try {
    const { parseContextSheet, contextFields } = await server.ssrLoadModule("/github-pages/context-sheet.ts");
    // Synthetic patient in the layout the practice system generates.
    const sheet = [
      "## Demographics", "**Name:** Robin Example", "**DOB:** 1980-01-02", "**Gender:** Female", "**State:** NY", "",
      "## Active Diagnoses", "- Snoring (R06.83)", "",
      "## Onboarding Forms", "**Visit Goals:**", "- Feeling tired / low energy", "Unit: Imperial",
      "**Height:**", "Feet: 5", "Inches: 3", "Cm: N/A", "**Weight:**", "Pounds: 200", "Kg: N/A",
      "**Recent Symptoms:**", "- Cough", "Bothered By Weight: Very often", "Allergic To Medications: Yes",
      "**Medication Allergies:**", "- Name: Example allergen", "Has Primary Care Provider: Yes",
      "**Primary Care Provider:**", "Provider Name: Jordan Sample", "Credentials: N/A", "Practicing City: Springfield",
      "Has Pace Maker: No", "**General Medical Problems:**", "- Name: Lungs", "Description: Asthma",
      "**Specific Medical Problems:**", "- Name: Tonsils", "Description: Tonsillectomy 1994", "Type: Surgical",
      "**Family Medical Conditions:**", "N/A", "Marital Status: Single", "**Sleep Behaviors:**", "- Snoring",
      "Average Hours Slept: 4", "**Is On PAP:**", "Response: No", "Description: N/A",
      "**Epworth Sleepiness Scale:**", "Reading: Slight", "Passenger: High", "Epworth Score: 4",
      "**Plato Daytime:**", "Tired: Always", "Plato Score: 27", "**Active Medications:**", "N/A", "",
      "## Active Orders", "- HST: HST — Pending",
    ].join("\n");
    const { fields, sections, missing, birthTime } = parseContextSheet(sheet);
    assert.equal(birthTime, new Date(1980, 0, 2).getTime());
    assert.match(fields.age, /^\d+$/);
    delete fields.age;
    assert.deepEqual(fields, {
      name: "Robin Example", gender: "female", height: "5 ft 3 in", weight: "200 lbs (90.7 kg)", bmi: "35.4",
      demographics: "Name: Robin Example\nDOB: 1980-01-02\nGender: Female\nState: NY",
      diagnoses: "Snoring (R06.83)", visitGoals: "Feeling tired / low energy", symptoms: "Cough",
      additional: "Bothered by weight: Very often\nPacemaker: No", allergies: "Example allergen",
      providers: "Primary care provider: Jordan Sample (Springfield)",
      pastMedicalHistory: "Lungs: Asthma", pastSurgicalHistory: "Tonsils: Tonsillectomy 1994",
      socialHistory: "Marital status: Single",
      sleepQuestionnaire: "Sleep behaviors: Snoring\nAverage hours slept: 4\nOn PAP: No",
      ess: "Reading: Slight (1)\nPassenger: High (3)\nTotal score: 4",
      plato: "Daytime — Tired: Always\nPLATO score: 27", orders: "HST: HST — Pending",
      // Sections the patient left empty say so. They never take a neighbouring section's text.
      meds: "None reported", familyHistory: "None reported",
    });
    assert.deepEqual(missing, []);
    // A section that is absent from the paste is named so its placeholder is not mistaken for an answer.
    assert.deepEqual(parseContextSheet(sheet.replace("**Active Medications:**\nN/A\n", "")).missing, ["Medications"]);
    for (const { field } of sections) {
      assert.ok(contextFields.includes(field));
      assert.ok(source.includes("." + field.toLowerCase()), `${field} needs a dot phrase`);
    }
    // After a follow-up visit the newest answers win, and the study and compliance sections fill .hst and .cpap.
    const visits = sheet.replace("## Onboarding Forms", [
      "## Prior Sleep Studies", "### HST CheckMe: 09-05-2026 (2026-09-09)", "Date of Study: 09/05/2026", "INTERPRETATION: Mild obstructive sleep apnea.", "",
      "## Compliance", "USAGE DAYS RECORDED: 30/30 days", "USAGE DAYS PERCENTAGE: 100%", "THERAPY MODE: AutoSet", "Min Pressure: 5 cmH2O", "Max Pressure: 15 cmH2O", "APNEA HYPOPNEA INDEX: 3.1", "",
      "## HST Data Report", "RECORDING DATE: 09/05/2026", "AHI 3: 11.3", "SAO2 MIN: 81", "",
      "## Follow-up Forms", "**Epworth Sleepiness Scale:**", "Reading: None", "Epworth Score: 0", "**Weight:**", "Pounds: 190", "Kg: N/A",
      "**Current Sleep Treatment:**", "- CPAP/BiPAP machine", "Average Hours Slept: 7", "", "## Onboarding Forms",
    ].join("\n"));
    const summarize = text => text.split("\n").filter(line => /^(?:Recording Date|AHI 3%|Minimum SpO2|INTERPRETATION)/.test(line)).join(" | ");
    const later = parseContextSheet(visits, summarize).fields;
    assert.equal(later.ess, "Reading: None (0)\nTotal score: 0");
    assert.equal(later.weight, "190 lbs (86.2 kg)");
    assert.equal(later.height, "5 ft 3 in");
    assert.equal(later.sleepQuestionnaire, "Current sleep treatment: CPAP/BiPAP machine\nAverage hours slept: 7\nReported at intake:\nSleep behaviors: Snoring");
    assert.equal(later.hst, "Recording Date: 09/05/2026 | AHI 3%: 11.3 | Minimum SpO2: 81% | INTERPRETATION: Mild obstructive sleep apnea.");
    assert.equal(later.cpap, "Usage days: 30/30 days (100%).\nSettings: AutoSet 5-15 cmH2O.\nResidual AHI: 3.1 events/hour.");
    for (const field of ["hst", "cpap"]) assert.ok(contextFields.includes(field));
    // An Epworth total is never shown with another visit's ratings, and each medication keeps its own status.
    const mixed = parseContextSheet([
      "## Demographics", "**Name:** Robin Example", "## Follow-up Forms", "**Epworth Sleepiness Scale:**", "N/A", "Epworth Score: 0",
      "## Onboarding Forms", "**Epworth Sleepiness Scale:**", "Reading: High", "Epworth Score: 6",
      "**Active Medications:**", "Status: ACTIVE", "Name: Alpha", "**Prescriptions:**", "N/A", "Status: STOPPED", "Name: Bravo", "**Prescriptions:**", "N/A",
    ].join("\n")).fields;
    assert.equal(mixed.ess, "Total score: 0");
    assert.equal(mixed.meds, "Alpha\nBravo (stopped)");
    const plain = sheet.replace(/^#{1,6}\s+/gm, "").replace(/\*\*/g, "");
    assert.deepEqual({ ...parseContextSheet(plain).fields, age: undefined }, { ...fields, age: undefined });
    assert.throws(() => parseContextSheet("## Active Diagnoses\n- Snoring"), /Patient name not found/);
  } finally {
    await server.close();
  }
});
