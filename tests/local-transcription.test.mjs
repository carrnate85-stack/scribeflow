import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "./load-ts-module.mjs";
const { configureLocalTranscription, cleanLocalTranscript } = loadTsModule("app/lib/local-transcription.ts");
const { applySpokenPunctuation } = loadTsModule("app/lib/dictation.ts");

test("GPT punctuation survives cleanup as symbols, commands, or both", () => {
  const format = text => applySpokenPunctuation(cleanLocalTranscript(text, "gpt-transcribe"));
  assert.equal(format("AHI is 2.5. Continue therapy,"), "AHI is 2.5. Continue therapy,");
  assert.equal(format("stable, comma. continue CPAP period."), "Stable, continue CPAP.");
  assert.equal(format("Stable. [comma] follow up full stop"), "Stable, follow up.");
  assert.equal(format("period."), ".");
  assert.equal(format(","), ",");
  assert.equal(format("Take 1,000 mg."), "Take 1,000 mg.");
  assert.equal(cleanLocalTranscript("stable. continue,", "whisper"), "stable continue");
});

test("GPT Transcribe formats spoken decimals without guessing unrelated numbers", () => {
  assert.equal(cleanLocalTranscript("AHI is two point five", "gpt-transcribe"), "AHI is 2.5");
  assert.equal(cleanLocalTranscript("Take zero point zero five mg", "gpt-transcribe"), "Take 0.05 mg");
  assert.equal(cleanLocalTranscript("Pressure five point five over fifteen", "gpt-transcribe"), "Pressure 5.5 over fifteen");
  assert.equal(cleanLocalTranscript("AHI is 2.5 and 5 over 15", "gpt-transcribe"), "AHI is 2.5 and 5 over 15");
  assert.equal(cleanLocalTranscript("2 5 and twenty five", "gpt-transcribe"), "2 5 and twenty five");
});

test("clinical nouns survive alongside spoken commands, and dosage separators stay intact", () => {
  for (const engine of ["whisper", "gpt-transcribe"]) {
    const format = text => applySpokenPunctuation(cleanLocalTranscript(text, engine));
    assert.equal(format("family history of colon cancer period"), "Family history of colon cancer.");
    assert.equal(format("over a period of six months period"), "Over a period of six months.");
    assert.equal(format("last menstrual period"), "Last menstrual period");
    assert.equal(format("assessment colon stable period"), "Assessment: stable.");
    assert.equal(format("colon"), ":");
    assert.equal(format("period"), ".");
    assert.equal(format("take 1,250 mg and 1,000,000 units"), "Take 1,250 mg and 1,000,000 units");
  }
  assert.equal(applySpokenPunctuation(cleanLocalTranscript("last menstrual period.", "gpt-transcribe")), "Last menstrual period.");
});

test("GPT Transcribe repairs split BiPAP only in device contexts and never guesses medication spelling", () => {
  assert.equal(cleanLocalTranscript("change by pap to sixteen over eight", "gpt-transcribe"), "change BiPAP to sixteen over eight");
  assert.equal(cleanLocalTranscript("using bi pap with cpap and ahi", "gpt-transcribe"), "using BiPAP with CPAP and AHI");
  assert.equal(cleanLocalTranscript("treated by PAP therapy", "gpt-transcribe"), "treated by PAP therapy");
  assert.equal(cleanLocalTranscript("go by Pat and review modaphinal", "gpt-transcribe"), "go by Pat and review modaphinal");
  assert.equal(cleanLocalTranscript("change by pap to sixteen over eight", "whisper"), "change by pap to sixteen over eight");
});

test("GPT Transcribe uses its own API and phrase contexts instead of Whisper instruction prompts", () => {
  const form = new FormData();
  form.set("file", new Blob(["test audio"]), "dictation.wav");
  form.set("prompt", "Do not repeat. Medical dictation.");
  form.set("beam_size", "5");
  form.set("language", "en");
  assert.match(configureLocalTranscription(form, "gpt-transcribe", [{ replacement: "BiPAP" }, { replacement: "BiPAP" }]), /43111\/gpt\/transcribe$/);
  assert.equal(form.has("prompt"), false);
  assert.equal(form.has("beam_size"), false);
  const phrases = form.getAll("keywords[]");
  assert.equal(phrases.filter(value => value === "bipap").length, 1);
  assert.ok(phrases.includes("modafinil"));
  assert.equal(form.get("file").name, "dictation.wav");
});

test("personal medication vocabulary takes priority over built-in acoustic hints", () => {
  const form = new FormData();
  configureLocalTranscription(form, "gpt-transcribe", [{ replacement: "Gabapentin" }]);
  assert.equal(form.get("keywords[]"), "gabapentin");
});

test("Whisper keeps its existing parameters", () => {
  const form = new FormData(); form.set("prompt", "Medical dictation");
  assert.match(configureLocalTranscription(form, "whisper", []), /43112\/inference$/);
  assert.equal(form.get("prompt"), "Medical dictation");
});
