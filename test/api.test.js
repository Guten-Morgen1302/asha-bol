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
    assert.deepEqual(h.body.keys, { elevenlabs: false, gemini: false, anthropic: false, sarvam: false });
    assert.equal(h.body.voice_provider, null);
    assert.equal(h.body.stt, false);
    assert.equal(h.body.tts, false);
    assert.equal(h.body.voice_error, null);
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
  const s = await boot({ ELEVENLABS_API_KEY: "k", DAILY_PAID_CALL_CAP: "0" });
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm" } });
  assert.equal(r.body.code, "SPEND_CAP");
  const ex = await s.call("/api/extract", { method: "POST", body: JSON.stringify({ transcript: "Lata Kale, BP 120/80" }) });
  assert.equal(ex.status, 200);
  await s.close();
});

// ---- ElevenLabs as the voice provider ----
const mp3 = () => new Uint8Array(400).fill(7).buffer;

test("elevenlabs stt: key in xi-api-key header, scribe model, codec suffix stripped, transcript from .text", async () => {
  let seen;
  const fetchImpl = async (url, opts) => { const f = opts.body.get("file"); seen = { url, key: opts.headers["xi-api-key"], model: opts.body.get("model_id"), lang: opts.body.get("language_code"), type: f.type, name: f.name, events: opts.body.get("tag_audio_events") }; return { ok: true, status: 200, json: async () => ({ text: "बीपी १५० बाय १००", language_code: "mar" }) }; };
  const s = await boot({ ELEVENLABS_API_KEY: "ek" }, { fetchImpl });
  const r = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/webm;codecs=opus" } });
  assert.equal(r.status, 200);
  assert.equal(r.body.transcript, "बीपी १५० बाय १००");
  assert.equal(r.body.provider, "elevenlabs");
  assert.equal(seen.url, "https://api.elevenlabs.io/v1/speech-to-text");
  assert.equal(seen.key, "ek");
  assert.equal(seen.model, "scribe_v1");
  assert.equal(seen.lang, null);
  assert.equal(seen.type, "audio/webm");
  assert.equal(seen.name, "audio.webm");
  assert.equal(seen.events, "false");
  await s.close();
  const withLang = await boot({ ELEVENLABS_API_KEY: "ek", ELEVENLABS_STT_LANG: "mar" }, { fetchImpl });
  await withLang.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/wav" } });
  assert.equal(seen.lang, "mar");
  await withLang.close();
});

test("elevenlabs tts: voice id in the path, model in the body, mp3 returned as base64 with audio/mpeg, digits only", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, key: opts.headers["xi-api-key"], body: JSON.parse(opts.body) }); return { ok: true, status: 200, arrayBuffer: async () => mp3() }; };
  const s = await boot({ ELEVENLABS_API_KEY: "ek", ELEVENLABS_VOICE_ID: "voice123", ELEVENLABS_TTS_MODEL: "eleven_test" }, { fetchImpl });
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100, haemoglobin: 7.1, lang: "en" });
  assert.equal(r.status, 200);
  assert.equal(r.body.provider, "elevenlabs");
  assert.equal(r.body.mime, "audio/mpeg");
  assert.equal(Buffer.from(r.body.audio, "base64").length, 400);
  assert.match(calls[0].url, /^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/voice123\?output_format=mp3_44100_128$/);
  assert.equal(calls[0].key, "ek");
  assert.equal(calls[0].body.model_id, "eleven_test");
  assert.equal(calls[0].body.text, "B P one five zero over one zero zero. H B seven point one. Correct?");
  const free = await tts(s.call, { bleeding: true, text: "refer today" });
  assert.equal(free.status, 400);
  const again = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100, haemoglobin: 7.1, lang: "en" });
  assert.equal(again.body.cached, true);
  assert.equal(calls.length, 1);
  await s.close();
});

test("elevenlabs failures are problem+json and never echo the key; empty audio is an error", async () => {
  const s = await boot({ ELEVENLABS_API_KEY: "secret-eleven-key" }, { fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }) });
  const t1 = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(t1.body.code, "TTS_UPSTREAM");
  const st = await s.call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": "audio/wav" } });
  assert.equal(st.body.code, "STT_UPSTREAM");
  assert.doesNotMatch(JSON.stringify([t1.body, st.body]), /secret-eleven-key/);
  await s.close();
  const empty = await boot({ ELEVENLABS_API_KEY: "e" }, { fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(10) }) });
  assert.equal((await tts(empty.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "TTS_UPSTREAM");
  await empty.close();
});

// ---- shared helpers for the voice tests ----
const eleven401 = { ok: false, status: 401, json: async () => ({ detail: { status: "detected_unusual_activity", message: "Free Tier access has been disabled" } }), arrayBuffer: async () => new ArrayBuffer(0) };
const ttsOk = (calls) => async (url, opts) => { calls.push({ url, key: opts.headers["xi-api-key"], body: JSON.parse(opts.body) }); return { ok: true, status: 200, arrayBuffer: async () => mp3() }; };
const tts = (call, body) => call("/api/tts", { method: "POST", body: JSON.stringify(body) });
const stt = (call, type = "audio/webm") => call("/api/stt", { method: "POST", body: Buffer.alloc(500), headers: { "content-type": type } });

test("no voice key: tts and stt say key not set, health says off, and nothing is sent anywhere", async () => {
  const calls = [];
  const s = await boot({}, { fetchImpl: ttsOk(calls) });
  const h = (await s.call("/api/health")).body;
  assert.equal(h.tts, false);
  assert.equal(h.stt, false);
  assert.equal(h.voice_provider, null);
  const r = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "TTS_KEY_NOT_SET");
  assert.equal((await stt(s.call)).body.code, "STT_KEY_NOT_SET");
  assert.deepEqual(calls, []);
  await s.close();
});

test("VOICE_ENABLED=0 turns the spoken read-back off but leaves speech-to-text on", async () => {
  const calls = [];
  const s = await boot({ ELEVENLABS_API_KEY: "k", VOICE_ENABLED: "0" }, { fetchImpl: ttsOk(calls) });
  const h = (await s.call("/api/health")).body;
  assert.equal(h.tts, false);
  assert.equal(h.stt, true);
  assert.equal((await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "TTS_KEY_NOT_SET");
  assert.deepEqual(calls, []);
  await s.close();
});

test("tts speaks only numbers: free text and danger signs sent by a client are never spoken", async () => {
  const calls = [];
  const s = await boot({ ELEVENLABS_API_KEY: "k" }, { fetchImpl: ttsOk(calls) });
  assert.equal((await tts(s.call, { bp_systolic: "bleeding", bp_diastolic: 100 })).status, 400);
  assert.equal((await tts(s.call, { text: "bleeding, refer today", bleeding: true })).status, 400);
  const sneaky = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100, text: "bleeding, refer today", bleeding: true, lang: "en" });
  assert.equal(sneaky.status, 200);
  assert.equal(calls.length, 1);
  assert.ok(calls.every((c) => !/bleed|refer|danger/i.test(c.body.text)));
  await s.close();
});

test("tts follows the UI language (Marathi digits for mr) and repeated requests come from cache", async () => {
  const calls = [];
  const s = await boot({ ELEVENLABS_API_KEY: "k" }, { fetchImpl: ttsOk(calls) });
  const a = await tts(s.call, { bp_systolic: 110, bp_diastolic: 70, lang: "mr" });
  assert.match(calls[0].body.text, /एक एक शून्य/);
  assert.match(calls[0].body.text, /बरोबर आहे का/);
  assert.equal(a.body.cached, undefined);
  const b = await tts(s.call, { bp_systolic: 110, bp_diastolic: 70, lang: "mr" });
  assert.equal(b.body.cached, true);
  assert.equal(calls.length, 1);
  await s.close();
});

test("tts and stt count against the paid-call cap", async () => {
  const calls = [];
  const s = await boot({ ELEVENLABS_API_KEY: "k", DAILY_PAID_CALL_CAP: "0" }, { fetchImpl: ttsOk(calls) });
  assert.equal((await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "SPEND_CAP");
  assert.equal((await stt(s.call)).body.code, "SPEND_CAP");
  assert.deepEqual(calls, []);
  await s.close();
});

test("stt strips the codec suffix browsers add and names the file by type", async () => {
  const seen = [];
  const fetchImpl = async (_u, opts) => { const f = opts.body.get("file"); seen.push([f.type, f.name]); return { ok: true, status: 200, json: async () => ({ text: "x" }) }; };
  const s = await boot({ ELEVENLABS_API_KEY: "k" }, { fetchImpl });
  for (const ct of ["audio/webm;codecs=opus", "audio/webm; codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/wav", "application/x-weird"]) await stt(s.call, ct);
  assert.deepEqual(seen, [["audio/webm", "audio.webm"], ["audio/webm", "audio.webm"], ["audio/mp4", "audio.mp4"], ["audio/wav", "audio.wav"], ["application/octet-stream", "audio.bin"]]);
  assert.ok(seen.every(([type]) => !type.includes(";")));
  await s.close();
});

test("a rejected key (401) pauses the voice: health says why, later calls skip the provider, and the key is never echoed", async () => {
  let upstream = 0;
  const s = await boot({ ELEVENLABS_API_KEY: "secret-eleven-key" }, { fetchImpl: async () => { upstream += 1; return eleven401; } });
  assert.equal((await s.call("/api/health")).body.tts, true);
  const first = await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal(first.status, 503);
  assert.equal(first.body.code, "TTS_UPSTREAM");
  assert.match(first.body.detail, /401/);
  assert.match(first.body.detail, /detected_unusual_activity/);
  assert.equal(upstream, 1);
  const h = (await s.call("/api/health")).body;
  assert.equal(h.tts, false);
  assert.equal(h.stt, false);
  assert.equal(h.voice_error.status, 401);
  assert.equal(h.voice_error.reason, "detected_unusual_activity");
  assert.ok(h.voice_error.retry_after > 0 && h.voice_error.retry_after <= 600);
  const second = await tts(s.call, { bp_systolic: 140, bp_diastolic: 90 });
  const third = await stt(s.call);
  assert.equal(second.body.code, "TTS_UPSTREAM");
  assert.equal(third.body.code, "STT_UPSTREAM");
  assert.match(third.body.detail, /paused/);
  assert.equal(upstream, 1, "no further calls reach the provider while paused");
  assert.doesNotMatch(JSON.stringify([first.body, second.body, third.body, h]), /secret-eleven-key/);
  await s.close();
});

test("other failures (500, timeout-style, empty audio) do not pause the voice", async () => {
  const s = await boot({ ELEVENLABS_API_KEY: "k" }, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }) });
  assert.equal((await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 })).body.code, "TTS_UPSTREAM");
  assert.equal((await stt(s.call)).body.code, "STT_UPSTREAM");
  const h = (await s.call("/api/health")).body;
  assert.equal(h.tts, true);
  assert.equal(h.stt, true);
  assert.equal(h.voice_error, null);
  await s.close();
});

test("a paused voice does not stop extraction, saving or the sample flow", async () => {
  const s = await boot({ ELEVENLABS_API_KEY: "k" }, { fetchImpl: async () => eleven401 });
  await tts(s.call, { bp_systolic: 150, bp_diastolic: 100 });
  assert.equal((await s.call("/api/health")).body.stt, false);
  const ex = await s.call("/api/extract", { method: "POST", body: JSON.stringify({ transcript: "Meena Shinde, BP one fifty by hundred, Hb saat point ek" }) });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.fields.bp_systolic, 150);
  assert.equal((await save(s.call)).status, 201);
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

test("sarvam key: preferred voice provider; stt and tts use the sarvam api", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("speech-to-text")) return { ok: true, status: 200, json: async () => ({ transcript: "नमस्कार" }) };
    return { ok: true, status: 200, json: async () => ({ audios: ["QUJD"] }) };
  };
  const s = await boot({ SARVAM_API_KEY: "sk", ELEVENLABS_API_KEY: "ek" }, { fetchImpl });
  try {
    assert.equal((await s.call("/api/health")).body.voice_provider, "sarvam");
    const stt = await s.call("/api/stt", { method: "POST", headers: { "content-type": "audio/webm;codecs=opus" }, body: Buffer.alloc(400, 1) });
    assert.equal(stt.body.provider, "sarvam");
    const t = await tts(s.call, { bp_systolic: 110, bp_diastolic: 70, haemoglobin: 9.2, lang: "mr" });
    assert.equal(t.body.provider, "sarvam");
    assert.equal(t.body.mime, "audio/wav");
    assert.ok(calls.every((u) => u.includes("api.sarvam.ai")));
  } finally { await s.close(); }
});

test("stt falls back to gemini: when the paid voice key is rejected (402) and when no voice key is set", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("api.sarvam.ai")) return { ok: false, status: 402, json: async () => ({ error: { code: "insufficient_quota_error" } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Sunita Jadhav 7 months BP 110 by 70" }] } }] }) };
  };
  const a = await boot({ SARVAM_API_KEY: "sk", GEMINI_API_KEY: "gk" }, { fetchImpl });
  try {
    const r = await a.call("/api/stt", { method: "POST", headers: { "content-type": "audio/webm;codecs=opus" }, body: Buffer.alloc(400, 1) });
    assert.equal(r.status, 200);
    assert.equal(r.body.provider, "gemini");
    assert.match(r.body.transcript, /Sunita/);
    const h = (await a.call("/api/health")).body;
    assert.equal(h.stt_provider, "gemini");
    assert.equal(h.tts, false);
  } finally { await a.close(); }
  const b = await boot({ GEMINI_API_KEY: "gk" }, { fetchImpl });
  try {
    const r = await b.call("/api/stt", { method: "POST", headers: { "content-type": "audio/webm" }, body: Buffer.alloc(400, 1) });
    assert.equal(r.body.provider, "gemini");
  } finally { await b.close(); }
});
