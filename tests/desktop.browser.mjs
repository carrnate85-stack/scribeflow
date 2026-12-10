// Run against a built desktop app with Chrome and Playwright installed.
// SCRIBEFLOW_TEST_URL selects the local build. SCRIBEFLOW_PLAYWRIGHT can point to a shared driver.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { reconcileTemplatePayload, reconcileWritingToolsPayload } from "../scripts/library-sync-utils.mjs";

const { chromium } = createRequire(import.meta.url)(process.env.SCRIBEFLOW_PLAYWRIGHT || "playwright");
const url = new URL(process.env.SCRIBEFLOW_TEST_URL || "http://127.0.0.1:43110/");
assert.equal(url.hostname, "127.0.0.1");
let browser;
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser?.close(); });

function template(id, name) {
  return { id, name, type: "Follow-up", description: "Fictional template", content: "Original text" };
}

async function workspace(t, engine = "whisper") {
  const context = await browser.newContext({ serviceWorkers: "block" });
  t.after(() => context.close());
  const quicktexts = [".review", ".cpap90", ".review-1", ".review_2"].map(shortcut => ({
    id: shortcut, shortcut, category: "Test", title: shortcut, content: "One phrase.",
  }));
  const state = {
    templates: { version: 1, updatedAt: 100, templates: [template("first", "Fictional first")] },
    tools: { version: 1, updatedAt: 100, quicktexts, vocabulary: [] },
    failSave: false, requests: [],
  };
  await context.addInitScript(engine => {
    localStorage.setItem("scribe-dictation-engine-v1", engine);
    localStorage.setItem("scribe-allow-gpt-transcribe-v1", "allowed");
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
    const audio = window.testAudio = { tracks: [], contexts: [], processor: null, failStart: false };
    Object.defineProperty(navigator, "mediaDevices", { value: {
      enumerateDevices: async () => [{ kind: "audioinput", deviceId: "default", label: "Fictional microphone" }],
      addEventListener() {}, removeEventListener() {},
      getUserMedia: async () => {
        const track = { stopped: false, stop() { this.stopped = true; } };
        audio.tracks.push(track);
        return { getTracks: () => [track] };
      },
    } });
    window.AudioContext = class {
      sampleRate = 16000;
      destination = {};
      constructor() { audio.contexts.push(this); }
      async resume() { if (audio.failStart) throw new Error("Simulated audio setup failure"); }
      async close() { this.closed = true; }
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createScriptProcessor() { return audio.processor = { connect() {}, disconnect() {}, onaudioprocess: null }; }
      createGain() { return { connect() {}, disconnect() {}, gain: { value: 0 } }; }
    };
  }, engine);
  // Only the app shell and its assets are read from disk through the local web server.
  // Every model and shared-library request stays inside this test.
  await context.route("**/*", async route => {
    const req = route.request();
    const dest = new URL(req.url());
    if (dest.origin === url.origin && req.method() === "GET") return route.continue();
    if (dest.hostname !== "127.0.0.1" || !["43111", "43112"].includes(dest.port)) return route.abort();
    const reply = (json, status = 200) => route.fulfill({ status, json, headers: {
      "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, PUT, POST, OPTIONS",
    } });
    if (req.method() === "OPTIONS") return reply({});
    if (["/gpt/transcribe", "/inference"].includes(dest.pathname)) {
      state.requests.push({ reply, failNetwork: () => route.abort("failed") });
      return;
    }
    if (dest.pathname === "/gpt/key") return reply({ configured: true });
    if (dest.pathname === "/whisper/install-status") return reply({ status: "installed", installed: true, message: "Test model" });
    if (dest.pathname === "/" && dest.port === "43112") return reply({});
    const key = dest.pathname === "/config/templates" ? "templates" : dest.pathname === "/config/writing-tools" ? "tools" : null;
    if (key && req.method() === "GET") return reply(state[key]);
    if (key && req.method() === "PUT") {
      if (state.failSave) return reply({}, 503);
      const { payload, base } = req.postDataJSON();
      const reconcile = key === "templates" ? reconcileTemplatePayload : reconcileWritingToolsPayload;
      const result = reconcile({ current: state[key], incoming: payload, base, deviceName: "Test PC" });
      state[key] = result.payload;
      return reply({ payload: result.payload, conflictCount: result.conflicts.length, message: "Test save" });
    }
    return reply({}, 404);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(url.href);
  await page.waitForFunction(() => localStorage.getItem("scribe-templates-v1")?.includes("Fictional first"));
  return { page, state, editor: page.getByRole("textbox", { name: "Clinical note editor" }), context };
}

async function importPdf(page, button, lines) {
  const source = await page.context().newPage();
  let buffer;
  try {
    await source.setContent('<main style="font:14px Arial;white-space:pre"></main>');
    await source.locator("main").evaluate((el, text) => { el.textContent = text; }, lines.join("\n"));
    buffer = await source.pdf();
  } finally { await source.close(); }
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await chooser).setFiles({ name: "fictional.pdf", mimeType: "application/pdf", buffer });
}

async function waitForNote(page, expected) {
  await page.waitForFunction(text => document.querySelector(".note-editor").innerText.includes(text), expected);
}

test("desktop Intake, HST and PAP controls preserve patient boundaries, units, position and current scores", async t => {
  const { page, editor } = await workspace(t);
  await page.getByRole("checkbox", { name: "Delete after import" }).uncheck();
  const intake = (name, dob) => "Name: " + name + " Date of Birth: " + dob + " Gender: Male";
  await editor.fill(".name | .allergies");
  await importPdf(page, "Intake PDF", [intake("Rowan Example Sr", "01/01/1980"), "Medication Allergies:", "Immunizations:", "Influenza vaccine", "Social History: Never smoked"]);
  await waitForNote(page, "Rowan Example Sr");
  assert.equal(await editor.innerText(), "Rowan Example Sr | .allergies");
  await editor.fill(".hst");
  await page.getByRole("button", { name: "Paste HST", exact: true }).click();
  await page.getByRole("textbox", { name: "HST report text" }).fill([
    "Patient Name: Rowan Example Sr", "Heart rate minimum: 51 bpm", "SpO2 Nadir: 89%",
    "Non-supine AHI: 2.5", "Supine AHI: 21.2", "Overall AHI (3%): 7.1",
  ].join("\n"));
  await page.getByRole("button", { name: "Prepare .hst", exact: true }).click();
  await waitForNote(page, "7.1");
  const hst = await editor.innerText();
  assert.match(hst, /nadir 89%/);
  assert.match(hst, /supine AHI 21\.2/);
  assert.doesNotMatch(hst, /nadir 51%|\bsupine AHI 2\.5/);
  await editor.fill(".cpap | .ess");
  await importPdf(page, "PAP PDF", ["Usage days 15/30 days (50%)", "≥ 4 hours 10 days (33%)",
    "Average usage (total days) 3 hours 10 minutes", "AHI: 3.7", "Previous ESS: 12/24", "Current ESS: 3/24"]);
  await waitForNote(page, "3.7");
  const pap = await editor.innerText();
  assert.match(pap, /10 days \(33%\)/);
  assert.match(pap, /(?:all|total|reporting) days[^\n]*3 hours 10 minutes/i);
  assert.match(pap, /3\/24/);
  assert.doesNotMatch(pap, /12\/24/);
  await editor.fill("Earlier encounter | .name");
  for (const accept of [false, true]) {
    const decision = page.waitForEvent("dialog").then(async dialog => {
      assert.match(dialog.message(), /different patient|new note/i);
      if (accept) await dialog.accept(); else await dialog.dismiss();
    });
    await importPdf(page, "Intake PDF", [intake("Rowan Example Sr", "01/02/1980")]);
    await decision;
    if (!accept) assert.equal(await editor.innerText(), "Earlier encounter | .name");
  }
  await waitForNote(page, "Rowan Example Sr");
  assert.doesNotMatch(await editor.innerText(), /Earlier encounter/);
});

test("desktop shortcuts expand exactly once with Tab and support digits, hyphens and underscores", async t => {
  const { page, editor } = await workspace(t);
  await page.waitForFunction(() => localStorage.getItem("scribe-quicktexts-v1")?.includes(".cpap90"));
  for (const [shortcut, key] of [[".review", "Tab"], [".cpap90", "Space"], [".review-1", "Enter"], [".review_2", "Tab"]]) {
    await editor.fill("");
    await editor.pressSequentially(shortcut);
    await editor.press(key);
    assert.equal((await editor.innerText()).trim(), "One phrase.", shortcut);
  }
});

test("desktop template actions preserve open edits on duplicate and remote deletion", async t => {
  const { page, state } = await workspace(t);
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const edit = () => page.getByRole("button", { name: "Edit Fictional first", exact: true }).click();
  const draft = page.getByRole("textbox", { name: "Template text" });
  await edit();
  await page.getByRole("textbox", { name: "Short description" }).fill("Updated description");
  await draft.fill("Revised before duplication");
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("scribe-templates-v1")).some(t => t.name.endsWith(" copy")));
  assert.equal(await draft.innerText(), "Revised before duplication");
  await waitUntil(() => state.templates.templates.some(t => t.name.endsWith(" copy")));
  assert.equal(state.templates.templates.find(t => t.id === "first").content, "Original text");
  const copy = state.templates.templates.find(t => t.name.endsWith(" copy"));
  assert.equal(copy.content, "Revised before duplication");
  assert.equal(copy.description, "Updated description");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await edit();
  await draft.fill("Keep this draft after a remote deletion");
  state.templates = { ...state.templates, templates: [copy], updatedAt: Date.now() + 100 };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("scribe-templates-v1")).every(t => t.id !== "first"));
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await draft.waitFor({ state: "hidden" });
  await waitUntil(() => state.templates.templates.some(t => t.content === "Keep this draft after a remote deletion"));
  assert.ok(state.templates.templates.every(t => t.id !== "first"));
  await page.getByRole("button", { name: "Edit Fictional first copy", exact: true }).click();
  await draft.fill("Local concurrent edit");
  state.templates = { ...state.templates, updatedAt: state.templates.updatedAt + 1,
    templates: state.templates.templates.map(t => t.id === copy.id ? { ...t, content: "Remote concurrent edit" } : t) };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForFunction(() => localStorage.getItem("scribe-templates-v1")?.includes("Remote concurrent edit"));
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await waitUntil(() => state.templates.templates.some(t => t.content === "Local concurrent edit"));
  assert.equal(state.templates.templates.find(t => t.id === copy.id).content, "Remote concurrent edit");
});

async function waitUntil(predicate) {
  const deadline = Date.now() + 7000;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail("Timed out waiting for the simulated service");
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

test("a failed save survives a restart and an unrelated change on the other PC", async t => {
  const { page, state } = await workspace(t);
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: "Edit Fictional first", exact: true }).click();
  await page.getByRole("textbox", { name: "Template text" }).fill("Revised while offline");
  state.failSave = true;
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.waitForFunction(() => localStorage.getItem("scribe-templates-backup-v1")?.includes("Revised while offline"));
  state.templates = { ...state.templates, updatedAt: Date.now() + 100,
    templates: [...state.templates.templates, template("remote", "Other PC addition")] };
  state.failSave = false;
  await page.reload();
  await page.waitForFunction(() => {
    const backup = localStorage.getItem("scribe-templates-backup-v1");
    return backup?.includes("Other PC addition") && backup.includes("Revised while offline");
  });
  assert.equal(state.templates.templates.find(t => t.id === "first").content, "Revised while offline");
  assert.ok(state.templates.templates.some(t => t.id === "remote"));
});

async function speechControls(t, engine) {
  const { page, state, editor } = await workspace(t, engine);
  const button = name => page.getByRole("button", { name, exact: true });
  const start = () => button("Start dictation").click();
  const speak = () => page.evaluate(() => window.testAudio.processor.onaudioprocess({
    inputBuffer: { getChannelData: () => new Float32Array(16000).fill(0.1) },
  }));
  const stop = () => button("Stop dictation").click();
  async function clip() {
    await start();
    await button("Stop dictation").waitFor();
    await speak();
    await stop();
    await waitUntil(() => state.requests.length);
    return state.requests.shift();
  }
  const transcribe = async (text, expected) => {
    const req = await clip();
    await req.reply({ text });
    if (expected) await waitForNote(page, expected);
  };
  return { page, state, editor, button, start, speak, stop, clip, transcribe };
}

for (const engine of ["whisper", "gpt-transcribe"]) {
  test(engine + " keeps clinical words, grouped doses and paragraph breaks across clips", async t => {
    const { page, editor, transcribe } = await speechControls(t, engine);
    await editor.click();
    await transcribe("Family history of colon cancer period", "colon cancer.");
    await transcribe("Take 1,000 mg over a period of six months new paragraph", "six months");
    await transcribe("Follow up", "ollow up");
    const text = await editor.innerText();
    assert.match(text, /1,000 mg over a period of six months[^\S\n]*\n\nFollow up/i);
    const beforeBreak = await editor.innerHTML();
    await transcribe("new paragraph");
    // Wait for the formatting command to reach the contenteditable before the next recording.
    await page.waitForFunction(before => document.querySelector(".note-editor").innerHTML !== before, beforeBreak);
    await transcribe("Return visit", "eturn visit");
    assert.match(await editor.innerText(), /follow up[^\S\n]*\n\nReturn visit/i);
  });

  test(engine + " keeps a newer recording after an earlier request fails", async t => {
    const { page, state, button, start, speak, stop, clip } = await speechControls(t, engine);
    const earlier = await clip();
    await start();
    await button("Stop dictation").waitFor();
    await speak();
    if (engine === "whisper") await earlier.failNetwork();
    else await earlier.reply({ error: "First request failed" }, 500);
    await page.waitForFunction(() => /failed|lost|could not|repeat/i.test(document.body.innerText));
    assert.equal(await button("Stop dictation").count(), 1);
    await stop();
    await waitUntil(() => state.requests.length);
    await state.requests.shift().reply({ text: "Later phrase survives" });
    await waitForNote(page, "ater phrase survives");
  });
}

test("failed microphone startup releases the acquired track and its audio context", async t => {
  const { page, start } = await speechControls(t, "whisper");
  await page.evaluate(() => { window.testAudio.failStart = true; });
  await start();
  await page.waitForFunction(() => window.testAudio.tracks.length > 0 && window.testAudio.tracks.every(t => t.stopped));
  assert.ok(await page.evaluate(() => window.testAudio.contexts.length > 0 && window.testAudio.contexts.every(ctx => ctx.closed)));
  assert.ok(await page.getByRole("button", { name: "Start dictation", exact: true }).isVisible());
});
