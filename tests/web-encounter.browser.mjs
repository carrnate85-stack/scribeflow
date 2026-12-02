import assert from "node:assert/strict";
import { openTestPage, uploadPdf } from "./web-browser-fixtures.mjs";

export async function testEncounter(browser, url) {
  const { page, context } = await openTestPage(browser, url, () => {
    const readBytes = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "held-intake.pdf") {
        await new Promise(resolve => { window.releaseIntake = resolve; });
      }
      const bytes = await readBytes.call(this);
      if (this.name === "held-intake.pdf") window.intakeRead = true;
      return bytes;
    };
    Object.defineProperty(navigator, "clipboard", { value: {
      write: () => new Promise(resolve => { window.finishCopy = resolve; }),
      writeText: () => new Promise(resolve => { window.finishCopy = resolve; }),
    } });
  });
  try {
    const editor = page.locator(".note-editor");
    const intake = (name, birthDate = "01/01/1980") => ["Name: " + name + " Date of Birth: " + birthDate + " Gender: Female"];
    await editor.fill("Visit: .name, download: .cpap");
    await uploadPdf(page, "Intake PDF", "first-intake.pdf", intake("Avery Example"));
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("Avery Example"));
    await uploadPdf(page, "PAP PDF", "first-pap.pdf", ["Usage days 28/30 days (93%)", "AHI: 3.7"]);
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("3.7"));
    const firstNote = await editor.innerText();

    const cancel = page.waitForEvent("dialog").then(async dialog => {
      assert.match(dialog.message(), /new note.*intake/i);
      await dialog.dismiss();
    });
    await uploadPdf(page, "Intake PDF", "second-intake.pdf", intake("Bailey Example"));
    await cancel;
    await page.getByText(/Intake cancelled\. Current note kept/).first().waitFor({ state: "attached" });
    assert.equal(await editor.innerText(), firstNote);

    page.once("dialog", dialog => dialog.accept());
    await uploadPdf(page, "Intake PDF", "second-intake.pdf", intake("Bailey Example"));
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("Bailey Example"));
    assert.doesNotMatch(await editor.innerText(), /Avery|3\.7/);
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: /Ognomy CPAP Follow-up/i }).first().click();
    assert.match(await editor.innerText(), /Bailey Example/);
    assert.match(await editor.innerText(), /\.cpap\b/);
    assert.doesNotMatch(await editor.innerText(), /Avery|3\.7/);

    // Equivalent date formats keep the note; explicitly different dates or suffixes start a fresh encounter.
    await editor.fill("Keep my draft: .name");
    await uploadPdf(page, "Intake PDF", "same-person.pdf", intake("Bailey Example Jr", "1980-01-01"));
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("Keep my draft: Bailey Example Jr"));
    for (const [filename, name, birthDate] of [
      ["different-dob.pdf", "Bailey Example Jr", "01/02/1980"],
      ["different-suffix.pdf", "Bailey Example Sr", "1/2/80"],
    ]) {
      await editor.fill("Prior patient's note");
      const switchPatient = page.waitForEvent("dialog").then(async dialog => {
        const text = dialog.message();
        await dialog.accept();
        return text;
      });
      await uploadPdf(page, "Intake PDF", filename, intake(name, birthDate));
      assert.match(await switchPatient, /new note.*intake/i);
      await page.waitForFunction(n => document.querySelector(".note-editor").innerText.includes(n), name);
      assert.doesNotMatch(await editor.innerText(), /Prior patient's note/);
    }

    await uploadPdf(page, "Intake PDF", "held-intake.pdf", intake("Avery Example"));
    await page.waitForFunction(() => !!window.releaseIntake);
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await editor.fill("Next encounter: .name");
    await page.evaluate(() => window.releaseIntake());
    await page.waitForFunction(() => window.intakeRead);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await editor.innerText(), "Next encounter: .name");
    await uploadPdf(page, "Intake PDF", "fresh-intake.pdf", intake("Casey Example"));
    await page.waitForFunction(() => document.querySelector(".note-editor").innerText.includes("Casey Example"));

    await editor.fill("Copy this version");
    await page.getByRole("button", { name: "Copy note", exact: true }).click();
    await page.waitForFunction(() => !!window.finishCopy);
    await editor.fill("Uncopied revision");
    await page.evaluate(() => window.finishCopy());
    const discard = page.waitForEvent("dialog").then(async dialog => {
      const warning = dialog.message();
      await dialog.dismiss();
      return warning;
    });
    await page.getByRole("button", { name: "New note", exact: true }).click();
    assert.match(await discard, /not been copied/i);
    assert.equal(await editor.innerText(), "Uncopied revision");
  } finally {
    await context.close();
  }
}
