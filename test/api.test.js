import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.js";

async function boot(env = {}, deps = {}) {
  const dir = mkdtempSync(join(tmpdir(), "asha-"));
  const { server } = createApp({ DATA_DIR: dir, LOG_QUIET: "1", ...env }, deps);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, opts = {}) => {
    const res = await fetch(base + path, { ...opts, headers: { "content-type": "application/json", ...(opts.headers || {}) } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, headers: res.headers };
  };
  return { call, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

const good = { woman_name: "Meena Shinde", months_pregnant: 8, bp_systolic: 150, bp_diastolic: 100, haemoglobin: 7.1, weight_kg: null, iron_tablets_given: true, swelling: null, bleeding: false, headache_or_blurred_vision: true, baby_movement: "normal", next_visit_date: "2026-12-06" };
const save = (call, over = {}, id = "client-id-0001") => call("/api/records", { method: "POST", body: JSON.stringify({ client_id: id, record: good, readback_confirmed: true, ...over }) });

test("boots with no keys: health shows keys not set; main page and /anm load", async () => {
  const s = await boot();
  try {
    const h = await s.call("/api/health");
    assert.equal(h.status, 200);
    assert.deepEqual(h.body.keys, { sarvam: false, gemini: false, anthropic: false });
    const page = await s.call("/");
    assert.equal(page.status, 200);
    assert.match(String(page.body), /ASHA Bol/);
    assert.equal((await s.call("/anm")).status, 200);
    assert.equal((await s.call("/shared/rules.js")).status, 200);
    assert.equal((await s.call("/app.js")).status, 200);
  } finally {
    await s.close();
  }
});

test("women, samples and bundle config are served", async () => {
  const s = await boot();
  const r = await s.call("/api/women");
  assert.equal(r.body.women.length, 6);
  assert.equal(r.body.samples.length, 5);
  assert.equal(r.body.asha.name, "Sangita Pawar");
  await s.close();
});

test("extract works with no key (offline parser)", async () => {
  const s = await boot();
  const r = await s.call("/api/extract", { method: "POST", body: JSON.stringify({ transcript: "Meena Shinde, aathva mahina, BP one fifty by hundred, Hb saat point ek" }) });
  assert.equal(r.status, 200);
  assert.equal(r.body.mode, "offline-parser");
  assert.equal(r.body.fields.bp_systolic, 150);
  assert.equal((await s.call("/api/extract", { method: "POST", body: JSON.stringify({}) })).status, 400);
  await s.close();
});

test("stt with no key returns problem+json STT_KEY_NOT_SET with a correlation id", async () => {
  const s = await boot();
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(r.status, 503);
  assert.match(r.headers.get("content-type"), /application\/problem\+json/);
  assert.equal(r.body.code, "STT_KEY_NOT_SET");
  assert.ok(r.body.correlation_id);
  assert.ok(r.body.type && r.body.title && r.body.detail);
  await s.close();
});

test("stt with a key forwards audio to the provider and returns the transcript (mocked)", async () => {
  let seen;
  const fetchImpl = async (url, opts) => { seen = { url, key: opts.headers["api-subscription-key"] }; return { ok: true, status: 200, json: async () => ({ transcript: "namaskar" }) }; };
  const s = await boot({ SARVAM_API_KEY: "k" }, { fetchImpl });
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(r.body.transcript, "namaskar");
  assert.match(seen.url, /sarvam/);
  assert.equal(seen.key, "k");
  await s.close();
});

test("stt strips the codec suffix browsers add (Sarvam rejects audio/webm;codecs=opus) and names the file by type", async () => {
  const seen = [];
  const fetchImpl = async (_u, opts) => { const f = opts.body.get("file"); seen.push({ type: f.type, name: f.name, lang: opts.body.get("language_code") }); return { ok: true, status: 200, json: async () => ({ transcript: "x" }) }; };
  const s = await boot({ SARVAM_API_KEY: "k" }, { fetchImpl });
  for (const ct of ["audio/webm;codecs=opus", "audio/webm; codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/wav", "application/x-weird", ""]) {
    await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": ct || "application/octet-stream" } });
  }
  assert.deepEqual(seen.map((x) => [x.type, x.name]), [["audio/webm", "audio.webm"], ["audio/webm", "audio.webm"], ["audio/mp4", "audio.mp4"], ["audio/wav", "audio.wav"], ["application/octet-stream", "audio.bin"], ["application/octet-stream", "audio.bin"]]);
  assert.ok(seen.every((x) => !x.type.includes(";")));
  assert.equal(seen[0].lang, "mr-IN");
  await s.close();
  const auto = await boot({ SARVAM_API_KEY: "k", STT_LANG: "unknown" }, { fetchImpl });
  await auto.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(seen[seen.length - 1].lang, "unknown");
  await auto.close();
});

test("stt upstream failure is a problem+json that never echoes the key", async () => {
  const s = await boot({ SARVAM_API_KEY: "secret-key-123" }, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(r.body.code, "STT_UPSTREAM");
  assert.doesNotMatch(JSON.stringify(r.body), /secret-key-123/);
  await s.close();
});

test("save: valid record is stored, flags recomputed server-side, client flags ignored", async () => {
  const s = await boot();
  const r = await save(s.call, { flags: [] });
  assert.equal(r.status, 201);
  const codes = r.body.flags.flags.map((f) => f.code);
  assert.ok(codes.includes("HIGH_BP") && codes.includes("POSSIBLE_PRE_ECLAMPSIA"));
  assert.equal(r.body.tracker.logged, 2); // 1 seeded + this one
  assert.equal(r.body.tracker.bundle_size, 4);
  const list = await s.call("/api/records");
  assert.equal(list.body.records.length, 1);
  assert.equal(list.body.records[0].client_id, "client-id-0001");
  await s.close();
});

test("save: same client_id and same body is idempotent; different body is 409", async () => {
  const s = await boot();
  assert.equal((await save(s.call)).status, 201);
  const again = await save(s.call);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  const bad = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "client-id-0001", record: { ...good, bp_systolic: 110, bp_diastolic: 70 }, readback_confirmed: true }) });
  assert.equal(bad.status, 409);
  assert.equal(bad.body.code, "SAVE_CONFLICT");
  assert.equal((await s.call("/api/records")).body.records.length, 1);
  await s.close();
});

test("save: concurrent double POST stores one row", async () => {
  const s = await boot();
  const [a, b] = await Promise.all([save(s.call, {}, "client-id-race"), save(s.call, {}, "client-id-race")]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal((await s.call("/api/records")).body.records.length, 1);
  await s.close();
});

test("save: read-back must be confirmed when BP or Hb is present", async () => {
  const s = await boot();
  const r = await save(s.call, { readback_confirmed: false });
  assert.equal(r.status, 422);
  assert.equal(r.body.code, "READBACK_REQUIRED");
  await s.close();
});

test("save: bleeding, baby movement and headache must be answered explicitly", async () => {
  const s = await boot();
  const r = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "client-id-0002", record: { ...good, bleeding: null, baby_movement: null, headache_or_blurred_vision: null }, readback_confirmed: true }) });
  assert.equal(r.status, 422);
  assert.equal(r.body.code, "SAVE_INVALID");
  assert.deepEqual(r.body.missing.sort(), ["baby_movement", "bleeding", "headache"]);
  await s.close();
});

test("save: implausible BP is rejected; schema and length caps are enforced", async () => {
  const s = await boot();
  const swapped = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "client-id-0003", record: { ...good, bp_systolic: 70, bp_diastolic: 110 }, readback_confirmed: true }) });
  assert.equal(swapped.status, 422);
  const long = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "client-id-0004", record: { ...good, woman_name: "x".repeat(200) }, readback_confirmed: true }) });
  assert.equal(long.status, 422);
  const badId = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "short", record: good, readback_confirmed: true }) });
  assert.equal(badId.status, 400);
  await s.close();
});

test("a script-tag name is stored as text and returned as JSON (the UI renders with textContent)", async () => {
  const s = await boot();
  const r = await s.call("/api/records", { method: "POST", body: JSON.stringify({ client_id: "client-id-0005", record: { ...good, woman_name: "<script>alert(1)</script>" }, readback_confirmed: true }) });
  assert.equal(r.status, 201);
  const list = await s.call("/api/records");
  assert.equal(list.body.records[0].record.woman_name, "<script>alert(1)</script>");
  assert.match(list.headers.get("content-type"), /application\/json/);
  await s.close();
});

test("rate limit returns 429 problem+json with retry_after", async () => {
  const s = await boot({ RATE_LIMIT_PER_MIN: "3" });
  for (let i = 0; i < 3; i += 1) assert.equal((await s.call("/api/health")).status, 200);
  const r = await s.call("/api/health");
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "RATE_LIMITED");
  assert.ok(r.body.retry_after > 0);
  await s.close();
});

test("passcode: required on writes when DEMO_PASSCODE is set, reads stay open", async () => {
  const s = await boot({ DEMO_PASSCODE: "letmein" });
  assert.equal((await save(s.call)).status, 401);
  const ok = await s.call("/api/records", { method: "POST", headers: { "x-demo-passcode": "letmein" }, body: JSON.stringify({ client_id: "client-id-0006", record: good, readback_confirmed: true }) });
  assert.equal(ok.status, 201);
  assert.equal((await s.call("/api/records")).status, 200);
  await s.close();
});

test("paid-call cap returns SPEND_CAP and samples still work", async () => {
  const s = await boot({ SARVAM_API_KEY: "k", DAILY_PAID_CALL_CAP: "0" });
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(r.body.code, "SPEND_CAP");
  const ex = await s.call("/api/extract", { method: "POST", body: JSON.stringify({ transcript: "Lata Kale, BP 120/80" }) });
  assert.equal(ex.status, 200);
  await s.close();
});

// ---- spoken read-back (Sarvam text-to-speech) ----
const ttsOk = (calls) => async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body), key: opts.headers["api-subscription-key"] }); return { ok: true, status: 200, json: async () => ({ audios: ["QVVESU8="] }) }; };
const tts = (call, body) => call("/api/tts", { method: "POST", body: JSON.stringify(body) });

test("tts with no key: problem+json TTS_KEY_NOT_SET, health says tts false, no outbound call", async () => {
  const calls = [];
  const s = await boot({}, { fetchImpl: ttsOk(calls) });
  assert.equal((await s.call("/api/health")).body.tts, false);
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "TTS_KEY_NOT_SET");
  assert.deepEqual(calls, []);
  await s.close();
});

test("tts with VOICE_ENABLED=0 behaves like no key even when a key is set", async () => {
  const calls = [];
  const s = await boot({ SARVAM_API_KEY: "k", VOICE_ENABLED: "0" }, { fetchImpl: ttsOk(calls) });
  assert.equal((await s.call("/api/health")).body.tts, false);
  assert.equal((await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "TTS_KEY_NOT_SET");
  assert.deepEqual(calls, []);
  await s.close();
});

test("tts with a key: sends digit-by-digit text only, key in header, returns audio", async () => {
  const calls = [];
  const s = await boot({ SARVAM_API_KEY: "k", SARVAM_VOICE: "ritu", SARVAM_TTS_MODEL: "bulbul:v3" }, { fetchImpl: ttsOk(calls) });
  assert.equal((await s.call("/api/health")).body.tts, true);
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100, haemoglobin: 9.2, lang: "en" });
  assert.equal(r.status, 200);
  assert.equal(r.body.audio, "QVVESU8=");
  assert.equal(r.body.provider, "sarvam");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /api\.sarvam\.ai\/text-to-speech$/);
  assert.equal(calls[0].key, "k");
  assert.equal(calls[0].body.speaker, "ritu");
  assert.equal(calls[0].body.model, "bulbul:v3");
  assert.equal(calls[0].body.target_language_code, "en-IN");
  assert.equal(calls[0].body.text, "B P one five zero over one zero zero. H B nine point two. Correct?");
  await s.close();
});

test("tts speaks only numbers: free text and danger signs sent by a client are never spoken", async () => {
  const calls = [];
  const s = await boot({ SARVAM_API_KEY: "k" }, { fetchImpl: ttsOk(calls) });
  const bad = await tts(s.call, { bp_systolic: "bleeding", bp_diastolic: 100 });
  assert.equal(bad.status, 400);
  const nothing = await tts(s.call, { text: "bleeding, refer today", bleeding: true });
  assert.equal(nothing.status, 400);
  const sneaky = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100, text: "bleeding, refer today", bleeding: true, lang: "en" });
  assert.equal(sneaky.status, 200);
  assert.ok(calls.every((c) => !/bleed|refer|danger/i.test(c.body.text)));
  assert.equal(calls.length, 1);
  await s.close();
});

test("tts follows the UI language: Marathi digits for mr, and repeated requests are served from cache", async () => {
  const calls = [];
  const s = await boot({ SARVAM_API_KEY: "k" }, { fetchImpl: ttsOk(calls) });
  const a = await tts(s.call, { bp_systolic: 110, bp_diastolic: 70, lang: "mr" });
  assert.equal(calls[0].body.target_language_code, "mr-IN");
  assert.match(calls[0].body.text, /एक एक शून्य/);
  assert.match(calls[0].body.text, /बरोबर आहे का/);
  assert.equal(a.body.cached, undefined);
  const b = await tts(s.call, { bp_systolic: 110, bp_diastolic: 70, lang: "mr" });
  assert.equal(b.body.cached, true);
  assert.equal(calls.length, 1);
  await s.close();
});

test("tts upstream failures are problem+json and never echo the key; the client then uses the browser voice", async () => {
  const s = await boot({ SARVAM_API_KEY: "secret-key-xyz" }, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "TTS_UPSTREAM");
  assert.doesNotMatch(JSON.stringify(r.body), /secret-key-xyz/);
  const empty = await boot({ SARVAM_API_KEY: "k" }, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ audios: [] }) }) });
  assert.equal((await tts(empty.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "TTS_UPSTREAM");
  await s.close();
  await empty.close();
});

test("tts counts against the paid-call cap", async () => {
  const calls = [];
  const s = await boot({ SARVAM_API_KEY: "k", DAILY_PAID_CALL_CAP: "0" }, { fetchImpl: ttsOk(calls) });
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(r.body.code, "SPEND_CAP");
  assert.deepEqual(calls, []);
  await s.close();
});

test("static path traversal is refused and unknown routes are problem+json 404", async () => {
  const s = await boot();
  const t = await s.call("/shared/..%2Fserver.js");
  assert.equal(t.status, 404);
  const n = await s.call("/api/nope");
  assert.equal(n.status, 404);
  assert.equal(n.body.code, "NOT_FOUND");
  await s.close();
});
