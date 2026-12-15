import assert from "node:assert/strict";
import {
  applyWebLibraryOperations,
  createEmptyWebLibraryDeviceRecord,
  createWebLibraryOperation,
} from "../app/web-library-utils.mjs";

function deviceRecord(digit, deleted = false) {
  const device = digit.repeat(32);
  const id = "example-" + digit;
  const operation = createWebLibraryOperation({
    collection: "templates", itemId: id, actorId: device + "." + digit.repeat(16),
    counter: deleted ? 2 : 1, tombstone: deleted,
    value: { id, name: "Template " + digit, type: "Test", description: "Reusable", content: "Original draft" },
  });
  return applyWebLibraryOperations(createEmptyWebLibraryDeviceRecord(device, 10), [operation], 20);
}

export async function testLibrary(browser, url) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const model = [deviceRecord("1"), deviceRecord("2")];
  const site = new URL(url);
  let offlineDevice = false;
  let legacy = null;
  try {
    await context.addInitScript(() => {
      localStorage.setItem("scribe-web-library-owner-key-v1", "fictional");
    });
    await context.route("**/*", async route => {
      const req = route.request();
      const dest = new URL(req.url());
      if (req.method() === "GET" && dest.origin === site.origin) return route.continue();
      if (dest.hostname !== "mantledb.sh") return route.abort();
      const reply = (status, value) => route.fulfill({
        status, json: value, headers: { "access-control-allow-origin": "*" },
      });
      if (req.method() !== "GET") return reply(503, {});
      if (dest.pathname.startsWith("/v2/list/")) {
        return reply(200, { entries: model.map(r => ({ path: "library-device-v2-" + r.deviceId, public_read: true })) });
      }
      const record = model.find(r => dest.pathname.endsWith(r.deviceId));
      if (record && offlineDevice && record === model[1]) return reply(503, {});
      if (record) return reply(200, record);
      return legacy && dest.pathname.endsWith("/library") ? reply(200, legacy) : reply(404, {});
    });
    const page = await context.newPage();
    await page.goto(url);
    const cached = () => page.evaluate(() => JSON.parse(localStorage.getItem("scribe-templates-v1") || "[]"));
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("scribe-templates-v1") || "[]").some(t => t.id === "example-2"));
    const before = await cached();
    offlineDevice = true;
    legacy = { version: 1, updatedAt: 4, templates: [before[0]], quicktexts: [], vocabulary: [] };
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.getByText("Library check failed · browser copy kept", {exact:true}).waitFor();
    assert.deepEqual(await cached(), before, "A failed device read must retain the complete cached library");

    offlineDevice = false;
    legacy = null;
    await page.getByRole("button", { name: "Templates", exact: true }).click();
    await page.getByRole("button", { name: "Edit Template 2", exact: true }).click();
    const draft = page.getByRole("textbox", { name: "Template text" });
    await draft.fill("Revised fictional draft");
    model[1] = deviceRecord("2", true);
    await page.evaluate(() => {
      const earlier = Date.now.bind(Date);
      Date.now = () => earlier() + 65_000;
      window.dispatchEvent(new Event("focus"));
    });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("scribe-templates-v1")).every(t => t.id !== "example-2"));
    const save = page.getByRole("button", { name: "Save changes", exact: true });
    page.once("dialog", dialog => dialog.dismiss());
    await save.click();
    assert.equal(await draft.innerText(), "Revised fictional draft");
    page.once("dialog", dialog => dialog.accept());
    await save.click();
    const recovered = (await cached()).find(t => t.content === "Revised fictional draft");
    assert.ok(recovered && recovered.id !== "example-2", "Recovery saves a new template and respects the deletion");
  } finally {
    await context.close();
  }
}

export async function testKeylessTemplateEditing(browser, url) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const model = [deviceRecord("3")];
  const site = new URL(url);
  const writes = [];
  try {
    await context.route("**/*", async route => {
      const req = route.request();
      const dest = new URL(req.url());
      if (req.method() === "GET" && dest.origin === site.origin) return route.continue();
      if (dest.hostname !== "mantledb.sh") return route.abort();
      const reply = (status, value) => route.fulfill({
        status, json: value, headers: { "access-control-allow-origin": "*" },
      });
      if (req.method() !== "GET") {
        writes.push(req.headers()["x-mantle-key"] || "");
        return reply(503, {});
      }
      if (dest.pathname.startsWith("/v2/list/")) {
        return reply(200, { entries: model.map(r => ({ path: "library-device-v2-" + r.deviceId, public_read: true })) });
      }
      const record = model.find(r => dest.pathname.endsWith(r.deviceId));
      return record ? reply(200, record) : reply(404, {});
    });
    const page = await context.newPage();
    await page.goto(url);
    const cached = () => page.evaluate(() => JSON.parse(localStorage.getItem("scribe-templates-v1") || "[]"));
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("scribe-templates-v1") || "[]").some(t => t.id === "example-3"));
    await page.getByRole("button", { name: "Templates", exact: true }).click();
    await page.getByRole("button", { name: "Edit Template 3", exact: true }).click();
    const draft = page.getByRole("textbox", { name: "Template text" });
    await draft.fill("Keyless fictional draft");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    assert.ok((await cached()).some(t => t.content === "Keyless fictional draft"), "Templates save without a sync key");
    assert.equal(writes.length, 0, "Nothing is written online without a sync key");

    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.waitForTimeout(500);
    assert.ok((await cached()).some(t => t.content === "Keyless fictional draft"), "A library check keeps browser edits");

    await page.getByRole("button", { name: "Sync setup", exact: true }).click();
    await page.getByLabel(/Sync key/).fill("fictional-key");
    await page.getByRole("button", { name: "Turn on sync", exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes("Copy sync link"));
    await page.waitForTimeout(1000);
    assert.ok(writes.includes("fictional-key"), "Saving the sync key sends waiting browser edits");
  } finally {
    await context.close();
  }
}
