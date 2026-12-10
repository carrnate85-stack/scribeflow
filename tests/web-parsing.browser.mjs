import assert from "node:assert/strict";
import { openTestPage, uploadPdf } from "./web-browser-fixtures.mjs";

export async function testParsing(browser, url) {
  const { page, context } = await openTestPage(browser, url);
  try {
    const editor = page.locator(".note-editor");
    const patient = "Name: Rowan Example Date of Birth: 01/01/1980 Gender: Male";
    await editor.fill(".name | .allergies");
    await uploadPdf(page, "Intake PDF", "allergies.pdf", [
      patient, "Medication Allergies:", "Immunizations:", "Influenza vaccine", "Social History: Never smoked",
    ]);
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("Rowan Example"));
    assert.equal(await editor.innerText(), "Rowan Example | .allergies");

    async function importHst(lines) {
      await editor.fill(".hst");
      await page.getByRole("button", { name: "Paste HST", exact: true }).click();
      await page.getByRole("textbox", { name: "HST report text" }).fill(["Patient Name: Rowan Example", ...lines].join("\n"));
      await page.getByRole("button", { name: "Prepare .hst", exact: true }).click();
      await page.waitForFunction(() => document.querySelector(".note-editor").innerText !== ".hst");
      return editor.innerText();
    }
    const positional = await importHst([
      "Pulse (bpm) Min: 43 Max: 89", "SpO2 Nadir: 84%", "Non-supine AHI: 3.1", "Supine AHI: 18.2", "Overall AHI (3%): 7.1",
    ]);
    assert.match(positional, /nadir 84%/);
    assert.match(positional, /supine AHI 18\.2 events\/hour/);
    assert.doesNotMatch(positional, /nadir 43%|supine AHI 3\.1/);
    const noOximetry = await importHst(["Overall REI: 2", "Non-supine REI: 6", "Pulse (bpm) Min: 42"]);
    assert.doesNotMatch(noOximetry, /nadir|supine REI/i);

    await editor.fill(".ess");
    await uploadPdf(page, "PAP PDF", "numbered-ess.pdf", [
      "Previous ESS: 12/24", "Current Epworth Sleepiness Scale:",
      "1. Sitting and reading: Moderate", "2. Watching TV:", "3. Sitting quietly: Slight", "4. In a car:", "Total score: 3",
      "Daytime & Nighttime Experiences (PLATO):", "Score: 17",
    ]);
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText !== ".ess");
    const ess = await editor.innerText();
    assert.match(ess, /1\. Sitting and reading: Moderate \(2\)/);
    assert.match(ess, /3\. Sitting quietly: Slight \(1\)/);
    assert.match(ess, /Total score: 3/);
    assert.doesNotMatch(ess, /Watching TV|In a car|12\/24|17/);
  } finally {
    await context.close();
  }
}
