import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { act, create } from "react-test-renderer";
import { loadTsModule } from "./load-ts-module.mjs";
import { reconcileTemplatePayload, reconcileWritingToolsPayload } from "../scripts/library-sync-utils.mjs";

const { useSharedLibrary } = loadTsModule("app/hooks/use-shared-library.ts");
const { storageKeys } = loadTsModule("app/lib/library.ts");
const template = (id, content = id) => ({ id, content, name: id, type: "Test", description: "Fictional" });
const snippet = (id, content = id) => ({ id, content, shortcut: "." + id, title: id, category: "Test" });
const term = (id, replacement) => ({ id, replacement, heard: id });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function workspace(t) {
  const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  const items = new Map();
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  };
  const events = { addEventListener() {}, removeEventListener() {} };
  globalThis.window = { ...events, localStorage: storage, setInterval: () => 0, clearInterval() {} };
  globalThis.document = { ...events, visibilityState: "visible" };
  const server = {
    templates: { version: 1, updatedAt: 100, templates: [template("one")] },
    "writing-tools": { version: 1, updatedAt: 100, quicktexts: [snippet("a")], vocabulary: [term("b", "original")] },
  };
  let beforeReply = null, failPuts = false, offline = false;
  const puts = [];
  globalThis.fetch = async (url, options) => {
    if (offline) throw Error("Offline");
    const name = url.split("/").pop();
    if (name === "status") return Response.json({});
    assert.ok(name in server);
    if (options?.method !== "PUT") return Response.json(server[name]);
    const request = JSON.parse(options.body);
    puts.push({ name, ...request });
    if (failPuts) return new Response(null, { status: 503 });
    const reconcile = name === "templates" ? reconcileTemplatePayload : reconcileWritingToolsPayload;
    const result = reconcile({ current: server[name], incoming: request.payload, base: request.base, deviceName: "Test" });
    server[name] = result.payload;
    if (beforeReply) {
      const callback = beforeReply; beforeReply = null;
      await callback();
    }
    return Response.json({ ...result, conflictCount: result.conflicts.length, message: "Conflict preserved" });
  };
  let api, root;
  const toast = () => {};
  function Host() { api = useSharedLibrary(toast); return null; }
  async function open() { await act(async () => { root = create(React.createElement(Host)); }); }
  async function close() { if (root) await act(async () => root.unmount()); root = null; }
  t.after(async () => { await close(); Object.assign(globalThis, original); });
  return {
    get api() { return api; }, server, storage, puts, open, close,
    set failPuts(value) { failPuts = value; }, set offline(value) { offline = value; },
    set beforeReply(value) { beforeReply = value; },
    refresh() { return act(async () => { await api.refreshSharedLibraryRef.current(); }); },
  };
}

test("failed shared saves retain the original merge base and recover after re-opening", async t => {
  const w = await workspace(t);
  await w.open();
  w.failPuts = true;
  await act(async () => {
    w.api.saveTemplates([template("one", "local revision")]);
    w.api.saveWritingTools([snippet("a", "local wording")], [term("b", "local correction")]);
  });
  w.server.templates = { version: 1, updatedAt: Date.now() + 500, templates: [template("one"), template("remote")] };
  w.server["writing-tools"] = { ...w.server["writing-tools"], updatedAt: Date.now() + 500,
    vocabulary: [term("b", "original"), term("remote", "remote correction")] };
  await w.refresh();
  assert.equal(w.api.templateStorageStatus, "Browser backup only");
  assert.equal(JSON.parse(w.storage.getItem(storageKeys.templatesBackup))[0].content, "local revision");
  await w.close();
  await w.open();
  assert.equal(w.api.templates[0].content, "local revision");
  assert.equal(w.api.quicktexts[0].content, "local wording");
  assert.equal(w.api.vocabulary[0].replacement, "local correction");
  w.failPuts = false;
  await w.refresh();
  assert.deepEqual(w.api.templates.map(i => i.content), ["local revision", "remote"]);
  assert.deepEqual(w.api.vocabulary.map(i => i.replacement), ["local correction", "remote correction"]);
  assert.equal(w.api.quicktexts[0].content, "local wording");
  assert.deepEqual(w.server.templates.templates, w.api.templates);
  assert.deepEqual(JSON.parse(w.storage.getItem(storageKeys.templatesBackup)), w.api.templates);
  assert.equal(w.storage.getItem("scribe-pending-templates-v1"), null);
  assert.equal(w.storage.getItem("scribe-pending-writing-tools-v1"), null);
  assert.deepEqual(w.puts.filter(p => p.name === "templates").map(p => p.base.updatedAt),
    Array(w.puts.filter(p => p.name === "templates").length).fill(100));
});

test("overlapping saves preserve the newest draft and an unrelated remote addition", async t => {
  const w = await workspace(t);
  await w.open();
  w.server.templates.templates.push(template("remote"));
  let release;
  w.beforeReply = () => new Promise(resolve => { release = resolve; });
  await act(async () => { w.api.saveTemplates([template("one", "first edit")]); });
  await act(async () => { w.api.saveTemplates([template("one", "second edit")]); });
  assert.equal(w.puts.length, 1);
  assert.equal(w.api.templates[0].content, "second edit");
  await act(async () => { release(); });
  assert.equal(w.puts.length, 2);
  assert.deepEqual(w.puts[1].base.templates.map(t => t.content), ["first edit"]);
  assert.deepEqual(w.api.templates.map(t => t.content), ["second edit", "remote"]);
  assert.deepEqual(w.server.templates.templates, w.api.templates);
});

test("opening offline with empty storage cannot overwrite a pre-existing shared library", async t => {
  const w = await workspace(t);
  w.offline = true;
  await w.open();
  assert.ok(w.api.templatesReady);
  assert.equal(w.storage.getItem(storageKeys.templates), null);
  await w.close();
  w.offline = false;
  await w.open();
  assert.deepEqual(w.api.templates, [template("one")]);
  assert.deepEqual(w.puts, []);
});
