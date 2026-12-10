import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { createKeyStore, handleGptRequest } from "../scripts/gpt-transcribe.mjs";

test("Windows protects the key across restarts and supports removal", { skip: process.platform !== "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "scribeflow-key-test-"));
  const store = createKeyStore(dir);
  const dummy = "sk-synthetic-unusable-test-key";
  try {
    store.save(dummy);
    assert.ok(!readFileSync(join(dir, "openai-key.dpapi"), "utf8").includes(dummy));
    assert.equal(createKeyStore(dir).read(), dummy);
    store.blockBilling(dummy);
    assert.equal(createKeyStore(dir).billingBlocked(), true);
    store.resumeBilling();
    assert.equal(createKeyStore(dir).billingBlocked(), false);
  } finally {
    store.save("");
    rmdirSync(dir);
  }
  assert.equal(store.read(), "");
});

test("cloud service forwards only clip and transcription context", async () => {
  const form = new FormData();
  form.set("file", new Blob(["synthetic"], { type: "audio/wav" }), "original.wav");
  form.append("keywords[]", "BiPAP");
  form.append("keywords[]", "<invalid>");
  form.set("note", "Excluded field");
  const encoded = new Response(form);
  const request = Readable.from([Buffer.from(await encoded.arrayBuffer())]);
  request.method = "POST";
  request.headers = { "content-type": encoded.headers.get("content-type") };
  const result = await handleGptRequest(request, "/gpt/transcribe", { configured: () => true, billingBlocked: () => false, read: () => "synthetic" },
    (status, payload) => ({ status, payload }), async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
      assert.equal(options.headers.Authorization, "Bearer synthetic");
      assert.deepEqual([...options.body.keys()], ["file", "model", "languages[]", "prompt", "keywords[]"]);
      assert.equal(options.body.get("model"), "gpt-transcribe");
      assert.deepEqual(options.body.getAll("keywords[]"), ["BiPAP"]);
      return Response.json({ text: "AHI 2.5" });
    });
  assert.deepEqual(result, { status: 200, payload: { text: "AHI 2.5" } });
});

test("missing key and billing holds block outbound calls until explicitly resumed", async () => {
  let key = "", paused = false, calls = 0;
  const store = { configured: () => Boolean(key), read: () => key, billingBlocked: () => paused,
    blockBilling: () => { paused = true; }, resumeBilling: () => { paused = false; } };
  async function submit(code) {
    const form = new FormData();
    form.set("file", new Blob(["test"], { type: "audio/wav" }), "test.wav");
    const encoded = new Response(form);
    const request = Readable.from([Buffer.from(await encoded.arrayBuffer())]);
    request.method = "POST";
    request.headers = { "content-type": encoded.headers.get("content-type") };
    return handleGptRequest(request, "/gpt/transcribe", store, (status, payload) => ({ status, payload }), async () => {
      calls++;
      return code ? Response.json({ error: { code } }, { status: 429 }) : Response.json({ text: "test" });
    });
  }
  assert.equal((await submit()).status, 401);
  assert.equal(calls, 0);
  key = "dummy";
  assert.equal((await submit("rate_limit_exceeded")).status, 429);
  assert.equal(paused, false);
  assert.equal((await submit("credit_balance_exhausted")).payload.billingBlocked, true);
  assert.equal((await submit()).payload.billingBlocked, true);
  assert.equal(calls, 2);
  await handleGptRequest({ method: "POST" }, "/gpt/resume", store, () => {});
  assert.equal((await submit()).status, 200);
  assert.equal(calls, 3);
});

function referralRequest(text) {
  const request = Readable.from([Buffer.from(JSON.stringify({ text, note: "Excluded field" }))]);
  request.method = "POST";
  request.headers = { "content-type": "application/json" };
  return request;
}
const reply = (status, payload) => ({ status, payload });
const reading = fields => Response.json({ status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(fields) }] }] });

test("a referral is sent as text only, unstored, and comes back as the known dot-phrase fields", async () => {
  const store = { configured: () => true, billingBlocked: () => false, read: () => "synthetic" };
  const models = [];
  const result = await handleGptRequest(referralRequest("PMH: Asthma"), "/gpt/referral", store, reply, async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.headers.Authorization, "Bearer synthetic");
    const body = JSON.parse(options.body);
    models.push(body.model);
    // A project without the first model moves on to the next one.
    if (models.length === 1) return Response.json({ error: { code: "model_not_found" } }, { status: 400 });
    assert.deepEqual(Object.keys(body).sort(), ["input", "instructions", "max_output_tokens", "model", "reasoning", "store", "text"]);
    assert.equal(body.store, false);
    assert.deepEqual(body.input, [{ role: "user", content: "PMH: Asthma" }]);
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.text.format.strict, true);
    const { properties, required, additionalProperties } = body.text.format.schema;
    assert.equal(additionalProperties, false);
    assert.deepEqual(required, Object.keys(properties));
    for (const field of ["meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "diagnoses", "visitGoals", "symptoms", "orders", "additional", "hst", "cpap", "ess", "sleepQuestionnaire"]) {
      assert.equal(properties[field].type, "array", field);
    }
    return reading({ name: " Robin Example ", pastMedicalHistory: ["Asthma", "", 7], meds: [], unknown: ["x"], gender: 3 });
  });
  assert.deepEqual(models, ["gpt-6.1-terra", "gpt-6-luna"]);
  assert.deepEqual(result, { status: 200, payload: { fields: { name: "Robin Example", pastMedicalHistory: ["Asthma"] } } });
});

test("referral reading stops for a missing key, a billing hold, a refusal and a cut-off answer", async () => {
  let key = "", paused = false, calls = 0;
  const store = { configured: () => Boolean(key), read: () => key, billingBlocked: () => paused, blockBilling: () => { paused = true; } };
  const submit = respond => handleGptRequest(referralRequest("PMH: Asthma"), "/gpt/referral", store, reply, async () => { calls++; return respond(); });
  assert.equal((await submit(() => reading({}))).status, 401);
  assert.equal((await handleGptRequest(referralRequest("   "), "/gpt/referral", store, reply)).status, 400);
  assert.equal(calls, 0);
  key = "dummy";
  assert.match((await submit(() => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }))).payload.error, /declined/);
  assert.match((await submit(() => Response.json({ status: "incomplete", output: [] }))).payload.error, /incomplete/);
  assert.equal((await submit(() => Response.json({ error: { code: "invalid_api_key" } }, { status: 401 }))).status, 401);
  assert.equal((await submit(() => Response.json({ error: { code: "insufficient_quota" } }, { status: 429 }))).payload.billingBlocked, true);
  const before = calls;
  assert.equal((await submit(() => reading({}))).payload.billingBlocked, true);
  assert.equal(calls, before);
});
