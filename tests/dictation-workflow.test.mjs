import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { act, create } from "react-test-renderer";
import { moduleLoader } from "./load-ts-module.mjs";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

async function workspace(context, engine, options = {}) {
  const originals = Object.fromEntries(["window", "navigator", "fetch", "AudioContext"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const requests = [], inserted = [], messages = [];
  const tracks = [], contexts = [];
  let processor;
  let serviceDown = false;
  const recognitions = [];
  class OfflineRecognition {
    static available = async () => "available";
    static install = async () => true;
    constructor() { recognitions.push(this); }
    start() {}
    stop() {} // The test delivers the later final-result and end events explicitly.
  }
  class LocalAudioContext {
    sampleRate = 16000;
    destination = {};
    state = "suspended";
    constructor() { contexts.push(this); }
    resume = async () => {
      if (options.failResume) throw new Error("Audio context could not resume");
      this.state = "running";
    };
    close = async () => { this.state = "closed"; };
    createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
    createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; }
    createGain = () => ({ connect() {}, disconnect() {}, gain: { value: 0 } });
  }
  const saved = new Map([["scribe-dictation-engine-v1", engine]]);
  const localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) };
  globalThis.window = { confirm: () => false, setTimeout, clearTimeout, setInterval, clearInterval, localStorage, SpeechRecognition: OfflineRecognition, AudioContext: LocalAudioContext };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    mediaDevices: { enumerateDevices: async () => [], getUserMedia: async () => {
      const track = { stopped: false, stop() { this.stopped = true; } };
      tracks.push(track);
      return { getTracks: () => [track] };
    }, addEventListener() {}, removeEventListener() {} },
    permissions: { query: async () => ({ state: "granted" }) },
  } });
  globalThis.AudioContext = LocalAudioContext;
  globalThis.fetch = async url => {
    if (url.endsWith("/inference") || url.endsWith("/gpt/transcribe")) { const request = deferred(); requests.push(request); return request.promise; }
    if (url.endsWith("/gpt/key")) return { ok: true, json: async () => ({ configured: true }) };
    if (serviceDown && /:4311[23]\//.test(url)) throw new TypeError("Failed to fetch");
    return { ok: true, json: async () => ({ status: engine === "whisper" ? "installed" : "missing", installed: engine === "whisper", message: "Test service" }) };
  };
  const load = moduleLoader();
  const { useDictation } = load("app/hooks/use-dictation.ts");
  const { finishAndCopyNote } = load("app/lib/copy-note.ts");
  const editor = { insertEditorText: text => inserted.push(text), shouldCapitalizeDictationStart: () => true };
  const vocabulary = [], copying = { current: false }, toast = message => messages.push(message);
  let api, root;
  function Harness() { api = useDictation(editor, vocabulary, toast, copying); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  context.after(async () => {
    await act(async () => root.unmount());
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  return {
    get api() { return api; }, get recognition() { return recognitions.at(-1); }, requests, inserted, messages, tracks, contexts,
    async fail(index) { serviceDown = true; await act(async () => requests[index].reject(new TypeError("Failed to fetch"))); },
    async start() { await act(async () => { api.toggleRecording(); }); },
    async speak() { await act(async () => processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(32000).fill(0.1) } })); },
    async respond(index, text) { await act(async () => requests[index].resolve({ ok: true, json: async () => ({ text }) })); },
    copy(write) {
      const session = api.whisperSessionRef.current;
      return finishAndCopyNote({ finish: async () => { api.stopRecording(); await api.dictationWork.current.finish(session); }, isCurrent: () => session === api.whisperSessionRef.current,
        read: () => ({ text: inserted.join(""), html: inserted.join("") }), write, markCopied() {} });
    },
  };
}

test("native copy waits for final audio and preserves its decimal dose", async context => {
  const w = await workspace(context, "whisper"); await w.start(); await w.speak();
  let copying, copied = "";
  await act(async () => { copying = w.copy(async value => { copied = value.text; }); });
  assert.equal(w.requests.length, 1); assert.equal(copied, ""); assert.equal(w.api.pendingTranscriptions, 1);
  await w.respond(0, "Take 2.5 mg nightly"); await copying;
  assert.equal(copied.trim(), "Take 2.5 mg nightly"); assert.equal(w.api.pendingTranscriptions, 0);
});

test("GPT Transcribe final audio preserves decimal and pressure formatting before copy", async context => {
  const w = await workspace(context, "gpt-transcribe"); await w.start(); await act(async () => w.api.allowGptRecording(false)); await w.speak(); await w.speak();
  assert.equal(w.requests.length, 0, "Cloud mode must never upload preview audio");
  let copying, copied = "";
  await act(async () => { copying = w.copy(async value => { copied = value.text; }); });
  assert.equal(w.requests.length, 1); assert.equal(copied, "");
  await w.respond(0, "AHI is two point five and pressure five over fifteen"); await copying;
  assert.equal(copied.trim(), "AHI is 2.5 and pressure 5/15");
  assert.equal(w.api.pendingTranscriptions, 0);
});

test("GPT Transcribe connection failure stops recording and blocks copy", async context => {
  const w = await workspace(context, "gpt-transcribe"); await w.start(); await act(async () => w.api.allowGptRecording(false)); await w.speak();
  await act(async () => w.api.stopRecording());
  await w.fail(0);
  assert.match(w.messages.join(" "), /GPT Transcribe/);
  assert.equal(w.api.isRecording, false);
  await act(async () => { await assert.rejects(w.copy(async () => assert.fail("Must not copy failed dictation")), /could not be transcribed/); });
});

test("a previous note's late transcription cannot hold up or enter the next note", async context => {
  const w = await workspace(context, "whisper"); await w.start(); await w.speak();
  await act(async () => { w.api.stopRecording(); w.api.invalidateSession(); });
  await w.start(); await w.speak();
  let copying, copied = "";
  await act(async () => { copying = w.copy(async value => { copied = value.text; }); });
  await w.respond(1, "New patient note"); await copying;
  assert.equal(copied.trim(), "New patient note");
  await w.respond(0, "Old patient note");
  assert.doesNotMatch(w.inserted.join(""), /Old patient/);
});

test("audio setup failure releases the acquired microphone and audio context", async context => {
  const w = await workspace(context, "whisper", { failResume: true });
  await w.start();
  assert.equal(w.tracks.length, 1);
  assert.equal(w.tracks[0].stopped, true);
  assert.equal(w.contexts[0].state, "closed");
  assert.equal(w.api.isRecording, false);
  assert.match(w.messages.join(" "), /could not resume/);
});

for (const engine of ["whisper", "gpt-transcribe"]) {
  test(engine + " keeps the second recording when a previous clip fails on the same note", async context => {
    const w = await workspace(context, engine);
    await w.start();
    if (engine === "gpt-transcribe") await act(async () => w.api.allowGptRecording(false));
    await w.speak();
    await act(async () => w.api.stopRecording());
    await w.start();
    await w.speak();
    if (engine === "whisper") await w.fail(0);
    else await act(async () => w.requests[0].resolve({ ok: false, json: async () => ({ error: "Earlier clip failed" }) }));
    assert.equal(w.api.isRecording, true);
    assert.equal(w.tracks.at(-1).stopped, false);
    await act(async () => w.api.stopRecording());
    assert.equal(w.requests.length, 2);
    await w.respond(1, "Second recording survived");
    assert.equal(w.inserted.join("").trim(), "Second recording survived");
    await assert.rejects(w.api.dictationWork.current.finish(w.api.whisperSessionRef.current), /could not be transcribed/);
  });
}

test("dictated paragraph commands reach the editor across successive clips", async context => {
  const w = await workspace(context, "whisper");
  for (const transcript of ["First point new paragraph", "Second point", "new paragraph", "Third point", "new paragraph Fourth point"]) {
    await w.start();
    await w.speak();
    await act(async () => w.api.stopRecording());
    await w.respond(w.requests.length - 1, transcript);
  }
  assert.deepEqual(w.inserted, ["First point\n\n", "Second point ", "\n\n", "Third point ", "\n\nFourth point "]);
});

test("Chrome copy waits for the final event and does not insert its interim twice", async context => {
  const w = await workspace(context, "chrome"); await w.start();
  await act(async () => w.recognition.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "Take 2" } }] }));
  let copying, copied = "";
  await act(async () => { copying = w.copy(async value => { copied = value.text; }); });
  assert.equal(copied, ""); assert.equal(w.inserted.length, 0);
  await act(async () => {
    w.recognition.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Take 2.5 mg" } }] });
    w.recognition.onend(); await copying;
  });
  assert.equal(copied.trim(), "Take 2.5 mg"); assert.equal(w.inserted.length, 1);
});

test("a crashed Whisper service clears cached readiness and shows recovery instructions", async context => {
  const w = await workspace(context, "whisper");
  await w.start(); await w.speak();
  await act(async () => w.api.stopRecording());
  assert.equal(w.api.whisperReady, true);
  await w.fail(0);
  assert.equal(w.api.whisperReady, false);
  assert.equal(w.api.isRecording, false);
  assert.equal(w.api.pendingTranscriptions, 0);
  assert.match(w.api.status, /Connection to local Whisper was lost/);
  assert.match(w.api.whisperConnectionError, /shortcut to restart Whisper/);
  assert.doesNotMatch(w.messages.join(" "), /Failed to fetch/);
  assert.equal(w.inserted.length, 0);
});

test("GPT cannot record or send audio before the session opts in", async context => {
  const w = await workspace(context, "gpt-transcribe"); await w.start();
  assert.equal(w.api.isRecording, false); assert.equal(w.requests.length, 0);
  assert.equal(w.api.askGptPermission, true);
  await act(async () => w.api.allowGptRecording(true));
  assert.equal(w.api.isRecording, true);
  await act(async () => { w.api.stopRecording(); w.api.resetGptPermission(); });
  await w.start();
  assert.equal(w.api.askGptPermission, false); assert.equal(w.api.isRecording, true);
  await act(async () => { w.api.stopRecording(); w.api.resetGptPermission(true); });
  await w.start();
  assert.equal(w.api.askGptPermission, true); assert.equal(w.api.isRecording, false);
});
