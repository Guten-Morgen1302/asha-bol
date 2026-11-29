import http from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, validateRecord, readbackSpeech, THRESHOLDS_VERSION } from "./shared/rules.js";
import { istToday } from "./shared/parse.js";
import { extract } from "./src/extract.js";
import { ProblemError, sendProblem } from "./src/problem.js";
import { Store } from "./src/store.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
// Audio types Sarvam speech-to-text accepts (read from its own error message on 2026-11-29).
const STT_MIME = new Set(["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/aac", "audio/ogg", "audio/opus", "audio/flac", "audio/mp4", "audio/x-m4a", "audio/amr", "audio/webm", "video/webm", "application/octet-stream"]);
const STT_EXT = { "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "mp4", "audio/x-m4a": "m4a", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/opus": "opus", "audio/aac": "aac", "audio/flac": "flac", "audio/amr": "amr" };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };

/** Build the server. All config comes from env so tests can inject their own. No key is ever required to boot. */
export function createApp(env = process.env, deps = {}) {
  const cfg = {
    port: Number(env.PORT || 3000),
    dataDir: env.DATA_DIR || join(ROOT, "runtime-data"),
    sarvamKey: env.SARVAM_API_KEY || "",
    anthropicKey: env.ANTHROPIC_API_KEY || "",
    geminiKey: env.GEMINI_API_KEY || "",
    geminiModel: env.GEMINI_MODEL || "gemini-2.5-flash",
    sttModel: env.STT_MODEL || "saaras:v3",
    sttLang: env.STT_LANG || "mr-IN",
    voiceEnabled: env.VOICE_ENABLED !== "0",
    ttsVoice: env.SARVAM_VOICE || "ritu",
    ttsLang: env.SARVAM_LANG || "",
    ttsModel: env.SARVAM_TTS_MODEL || "bulbul:v3",
    extractModel: env.EXTRACT_MODEL || "claude-sonnet-5-5",
    passcode: env.DEMO_PASSCODE || "",
    rateLimit: Number(env.RATE_LIMIT_PER_MIN || 120),
    paidCap: Number(env.DAILY_PAID_CALL_CAP || 300),
    bundleSize: Number(env.TRACKER_BUNDLE_SIZE || 4),
    bundleRs: Number(env.TRACKER_BUNDLE_RS || 300),
  };
  const fetchImpl = deps.fetchImpl || fetch;
  const store = new Store(cfg.dataDir);
  const seed = JSON.parse(readFileSync(join(ROOT, "data", "women.json"), "utf8"));
  const hits = new Map();

  const log = (o) => { if (env.LOG_QUIET !== "1") console.log(JSON.stringify({ t: new Date().toISOString(), ...o })); };

  function rateLimited(ip) {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || now > h.reset) { hits.set(ip, { n: 1, reset: now + 60000 }); return 0; }
    h.n += 1;
    return h.n > cfg.rateLimit ? Math.ceil((h.reset - now) / 1000) : 0;
  }

  function paidCallsToday() { return store.counter(`paid_${istToday()}`); }
  function bumpPaid() { return store.bump(`paid_${istToday()}`); }

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) { reject(new ProblemError("TOO_LARGE", `Body larger than ${limit} bytes.`)); req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  async function readJson(req, limit = 65536) {
    const buf = await readBody(req, limit);
    try { return JSON.parse(buf.toString("utf8") || "{}"); } catch { throw new ProblemError("BAD_REQUEST", "Body is not valid JSON."); }
  }

  function requirePasscode(req) {
    if (cfg.passcode && req.headers["x-demo-passcode"] !== cfg.passcode) throw new ProblemError("UNAUTHORIZED", "Send the demo passcode in the x-demo-passcode header.");
  }

  const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); };

  function tracker(name) {
    const base = (seed.women.find((w) => w.name === name) || {}).anc_logged || 0;
    const logged = base + store.countForWoman(name);
    return { logged, bundle_size: cfg.bundleSize, bundle_rs: cfg.bundleRs, label: "illustrative, pending confirmation; nothing is submitted" };
  }

  async function handleStt(req, res) {
    requirePasscode(req);
    if (!cfg.sarvamKey) throw new ProblemError("STT_KEY_NOT_SET", "SARVAM_API_KEY is not set. Use browser speech recognition, a sample chip or typed input.");
    if (paidCallsToday() >= cfg.paidCap) throw new ProblemError("SPEND_CAP", "Daily paid-call cap reached. Use the sample chips.", { retry_after: 3600 });
    const audio = await readBody(req, 6 * 1024 * 1024);
    if (audio.length < 200) throw new ProblemError("BAD_REQUEST", "Audio is empty or too short.");
    bumpPaid();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      // Browsers label recordings "audio/webm;codecs=opus"; Sarvam rejects the codec suffix with a 400 but accepts the plain type.
      let mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (!STT_MIME.has(mime)) mime = "application/octet-stream";
      const form = new FormData();
      form.append("file", new Blob([audio], { type: mime }), `audio.${STT_EXT[mime] || "bin"}`);
      form.append("model", cfg.sttModel);
      form.append("language_code", cfg.sttLang);
      const r = await fetchImpl("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": cfg.sarvamKey }, body: form, signal: ctl.signal });
      if (!r.ok) throw new ProblemError("STT_UPSTREAM", `Speech service returned status ${r.status}.`);
      const j = await r.json();
      const transcript = typeof j.transcript === "string" ? j.transcript : "";
      json(res, 200, { transcript, provider: "sarvam" });
    } catch (e) {
      if (e instanceof ProblemError) throw e;
      throw new ProblemError("STT_UPSTREAM", e.name === "AbortError" ? "Speech service timed out after 6 s." : "Speech service unreachable.");
    } finally { clearTimeout(timer); }
  }

  // Spoken read-back. The route takes NUMBERS only and builds the sentence itself, so it can never speak a danger sign.
  const ttsCache = new Map();
  async function handleTts(req, res) {
    requirePasscode(req);
    if (!cfg.sarvamKey || !cfg.voiceEnabled) throw new ProblemError("TTS_KEY_NOT_SET", "Sarvam text-to-speech is off (SARVAM_API_KEY not set or VOICE_ENABLED=0). The browser voice is used instead.");
    const body = await readJson(req);
    const num = (v, lo, hi) => (v === null || v === undefined ? null : typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
    const rec = { bp_systolic: num(body.bp_systolic, 0, 400), bp_diastolic: num(body.bp_diastolic, 0, 400), haemoglobin: num(body.haemoglobin, 0, 30) };
    if (Object.values(rec).some((v) => v === undefined)) throw new ProblemError("BAD_REQUEST", "bp_systolic, bp_diastolic and haemoglobin must be numbers or null.");
    const lang = body.lang === "mr" || body.lang === "en" ? body.lang : cfg.ttsLang.startsWith("mr") ? "mr" : "en";
    const text = readbackSpeech(rec, lang);
    if (!text) throw new ProblemError("BAD_REQUEST", "Nothing to read back: send a BP pair or a haemoglobin value.");
    const code = lang === "mr" ? "mr-IN" : "en-IN";
    const cacheKey = `${code}|${cfg.ttsVoice}|${cfg.ttsModel}|${text}`;
    if (ttsCache.has(cacheKey)) return json(res, 200, { ...ttsCache.get(cacheKey), cached: true });
    if (paidCallsToday() >= cfg.paidCap) throw new ProblemError("SPEND_CAP", "Daily paid-call cap reached. The browser voice is used instead.", { retry_after: 3600 });
    bumpPaid();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetchImpl("https://api.sarvam.ai/text-to-speech", {
        method: "POST",
        signal: ctl.signal,
        headers: { "api-subscription-key": cfg.sarvamKey, "content-type": "application/json" },
        body: JSON.stringify({ text, target_language_code: code, speaker: cfg.ttsVoice, model: cfg.ttsModel }),
      });
      if (!r.ok) throw new ProblemError("TTS_UPSTREAM", `Text-to-speech service returned status ${r.status}.`);
      const j = await r.json().catch(() => null);
      const audio = j && Array.isArray(j.audios) && typeof j.audios[0] === "string" ? j.audios[0] : "";
      if (!audio) throw new ProblemError("TTS_UPSTREAM", "Text-to-speech returned no audio.");
      const out = { audio, mime: "audio/wav", provider: "sarvam", text };
      if (ttsCache.size >= 100) ttsCache.delete(ttsCache.keys().next().value);
      ttsCache.set(cacheKey, out);
      json(res, 200, out);
    } catch (e) {
      if (e instanceof ProblemError) throw e;
      throw new ProblemError("TTS_UPSTREAM", e.name === "AbortError" ? "Text-to-speech timed out after 6 s." : "Text-to-speech service unreachable.");
    } finally { clearTimeout(timer); }
  }

  async function handleExtract(req, res) {
    const body = await readJson(req);
    const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 2000) : "";
    if (!transcript.trim()) throw new ProblemError("BAD_REQUEST", "transcript is required.");
    const useModel = Boolean(cfg.geminiKey || cfg.anthropicKey) && paidCallsToday() < cfg.paidCap;
    if (useModel) { requirePasscode(req); bumpPaid(); }
    const out = await extract(transcript, { women: seed.women, today: istToday(), geminiKey: useModel ? cfg.geminiKey : "", geminiModel: cfg.geminiModel, apiKey: useModel ? cfg.anthropicKey : "", model: cfg.extractModel, fetchImpl, timeoutMs: 4000 });
    json(res, 200, out);
  }

  async function handleSave(req, res) {
    requirePasscode(req);
    const body = await readJson(req);
    const clientId = body.client_id;
    if (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) throw new ProblemError("BAD_REQUEST", "client_id must be 8 to 64 characters of letters, digits, - or _.");
    const rec = body.record;
    if (!rec || typeof rec !== "object") throw new ProblemError("BAD_REQUEST", "record is required.");
    const errors = validateRecord(rec);
    if (errors.length) throw new ProblemError("SAVE_INVALID", errors.map((e) => e.message).join("; "), { errors });
    const ev = evaluate(rec); // flags are always recomputed here; any client-sent flags are ignored
    if (ev.invalid.length) throw new ProblemError("SAVE_INVALID", ev.invalid.map((i) => `${i.field} ${i.value} outside ${i.range}`).join("; "), { invalid: ev.invalid });
    const unanswered = ["bleeding", "baby_movement", "headache"].filter((f) => ev.missing.includes(f));
    if (unanswered.length) throw new ProblemError("SAVE_INVALID", `Answer none or normal explicitly for: ${unanswered.join(", ")}.`, { missing: unanswered });
    if ((ev.readback.bp || ev.readback.hb) && body.readback_confirmed !== true) throw new ProblemError("READBACK_REQUIRED", "Read back BP and haemoglobin digit by digit and confirm before saving.");
    const normalized = JSON.stringify(rec, Object.keys(rec).sort());
    const hash = createHash("sha256").update(normalized).digest("hex");
    const existing = store.get(clientId);
    if (existing) {
      if (existing.hash !== hash) throw new ProblemError("SAVE_CONFLICT", "This client_id was already saved with different contents.");
      return json(res, 200, { record: existing, flags: ev, tracker: tracker(rec.woman_name), duplicate: true });
    }
    const saved = { client_id: clientId, hash, record: rec, flags: ev.flags, saved_at: new Date().toISOString(), schema_version: 1, thresholds_version: THRESHOLDS_VERSION, is_demo: true };
    try { store.add(saved); } catch { throw new ProblemError("SAVE_FAILED", "The store could not write the record."); }
    json(res, 201, { record: saved, flags: ev, tracker: tracker(rec.woman_name), duplicate: false });
  }

  async function handleStatic(req, res, pathname) {
    let rel = pathname === "/" ? "/index.html" : pathname === "/anm" ? "/anm.html" : pathname;
    let base = join(ROOT, "public");
    if (rel.startsWith("/shared/")) { base = join(ROOT, "shared"); rel = rel.slice("/shared".length); }
    const file = normalize(join(base, rel));
    if (!file.startsWith(base + sep)) throw new ProblemError("NOT_FOUND", "Not found.");
    try {
      const buf = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
      res.end(buf);
    } catch { throw new ProblemError("NOT_FOUND", "Not found."); }
  }

  const server = http.createServer(async (req, res) => {
    const cid = randomUUID();
    const url = new URL(req.url, "http://x");
    const started = Date.now();
    try {
      res.setHeader("x-correlation-id", cid);
      res.setHeader("x-content-type-options", "nosniff");
      if (url.pathname.startsWith("/api/")) {
        const wait = rateLimited(req.socket.remoteAddress || "?");
        if (wait) throw new ProblemError("RATE_LIMITED", `Rate limit is ${cfg.rateLimit} requests per minute.`, { retry_after: wait });
        if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, thresholds_version: THRESHOLDS_VERSION, keys: { sarvam: Boolean(cfg.sarvamKey), gemini: Boolean(cfg.geminiKey), anthropic: Boolean(cfg.anthropicKey) }, tts: Boolean(cfg.sarvamKey && cfg.voiceEnabled), passcode_required: Boolean(cfg.passcode), paid_calls_today: paidCallsToday(), paid_call_cap: cfg.paidCap, records: store.data.records.length });
        if (req.method === "GET" && url.pathname === "/api/women") return json(res, 200, { asha: seed.asha, women: seed.women, samples: seed.samples, bundle: { size: cfg.bundleSize, rs: cfg.bundleRs } });
        if (req.method === "GET" && url.pathname === "/api/records") return json(res, 200, { records: store.list(100) });
        if (req.method === "POST" && url.pathname === "/api/stt") return await handleStt(req, res);
        if (req.method === "POST" && url.pathname === "/api/tts") return await handleTts(req, res);
        if (req.method === "POST" && url.pathname === "/api/extract") return await handleExtract(req, res);
        if (req.method === "POST" && url.pathname === "/api/records") return await handleSave(req, res);
        throw new ProblemError("NOT_FOUND", `No route for ${req.method} ${url.pathname}.`);
      }
      if (req.method !== "GET") throw new ProblemError("NOT_FOUND", "Not found.");
      await handleStatic(req, res, url.pathname);
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof ProblemError) { sendProblem(res, e.code, e.detail, e.extra, cid); log({ cid, path: url.pathname, code: e.code }); return; }
      log({ cid, path: url.pathname, code: "INTERNAL", error: String(e && e.message) });
      sendProblem(res, "INTERNAL", "Unexpected server error. Quote the correlation_id.", {}, cid);
    } finally {
      if (url.pathname.startsWith("/api/")) log({ cid, method: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - started });
    }
  });

  return { server, store, cfg };
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server, cfg } = createApp();
  server.listen(cfg.port, "0.0.0.0", () => console.log(`ASHA Bol listening on http://0.0.0.0:${cfg.port} (sarvam key: ${cfg.sarvamKey ? "set" : "not set"}, gemini key: ${cfg.geminiKey ? "set" : "not set"})`));
}
