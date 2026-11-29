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
// Audio types passed to speech-to-text. Browsers label recordings "audio/webm;codecs=opus"; the codec suffix is stripped before sending.
const STT_MIME = new Set(["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/aac", "audio/ogg", "audio/opus", "audio/flac", "audio/mp4", "audio/x-m4a", "audio/amr", "audio/webm", "video/webm", "application/octet-stream"]);
const STT_EXT = { "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "mp4", "audio/x-m4a": "m4a", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/opus": "opus", "audio/aac": "aac", "audio/flac": "flac", "audio/amr": "amr" };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };

/** Build the server. All config comes from env so tests can inject their own. No key is ever required to boot. */
export function createApp(env = process.env, deps = {}) {
  const cfg = {
    port: Number(env.PORT || 3000),
    dataDir: env.DATA_DIR || join(ROOT, "runtime-data"),
    anthropicKey: env.ANTHROPIC_API_KEY || "",
    geminiKey: env.GEMINI_API_KEY || "",
    geminiModel: env.GEMINI_MODEL || "gemini-2.5-flash",
    voiceEnabled: env.VOICE_ENABLED !== "0",
    elevenKey: env.ELEVENLABS_API_KEY || "",
    elevenVoice: env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM",
    elevenTtsModel: env.ELEVENLABS_TTS_MODEL || "eleven_v3",
    elevenSttModel: env.ELEVENLABS_STT_MODEL || "scribe_v1",
    elevenSttLang: env.ELEVENLABS_STT_LANG || "",
    sarvamKey: env.SARVAM_API_KEY || "",
    sarvamVoice: env.SARVAM_VOICE || "ritu",
    sarvamTtsModel: env.SARVAM_TTS_MODEL || "bulbul:v3",
    sarvamSttModel: env.SARVAM_STT_MODEL || "saaras:v3",
    sarvamSttLang: env.SARVAM_STT_LANG || "mr-IN",
    extractModel: env.EXTRACT_MODEL || "claude-sonnet-5-5",
    passcode: env.DEMO_PASSCODE || "",
    rateLimit: Number(env.RATE_LIMIT_PER_MIN || 120),
    paidCap: Number(env.DAILY_PAID_CALL_CAP || 300),
    bundleSize: Number(env.TRACKER_BUNDLE_SIZE || 4),
    bundleRs: Number(env.TRACKER_BUNDLE_RS || 300),
  };
  // Voice (speech-to-text and the spoken read-back) uses ElevenLabs when its key is set; otherwise the browser voice and recognition.
  // If ElevenLabs rejects the key (401/402/403: bad key, no credits, account blocked) the voice is paused for 10 minutes so the app stops
  // making failing calls, /api/health says so, and the browser path takes over without a failed tap.
  // Sarvam (built for Indian languages) is preferred when its key is set; VOICE_PROVIDER=elevenlabs|sarvam forces one.
  const want = env.VOICE_PROVIDER;
  cfg.voiceProvider = want === "elevenlabs" && cfg.elevenKey ? "elevenlabs" : want === "sarvam" && cfg.sarvamKey ? "sarvam" : cfg.sarvamKey ? "sarvam" : cfg.elevenKey ? "elevenlabs" : "";
  const voice = { downUntil: 0, status: 0, why: "" };
  const voiceDown = () => voice.downUntil > Date.now();
  // Free fallback for speech-to-text: Gemini reads the audio directly. Used when no paid voice key is set or the paid one is paused.
  const sttProvider = () => (cfg.voiceProvider && !voiceDown() ? cfg.voiceProvider : cfg.geminiKey ? "gemini" : "");
  async function upstreamFailure(r, kind) {
    const body = await r.json().catch(() => null);
    const why = body && body.detail && typeof body.detail.status === "string" ? body.detail.status : "";
    if ([401, 402, 403].includes(r.status)) { voice.downUntil = Date.now() + 10 * 60 * 1000; voice.status = r.status; voice.why = why; }
    return new ProblemError(kind, `${kind === "STT_UPSTREAM" ? "Speech" : "Text-to-speech"} service returned status ${r.status}${why ? ` (${why})` : ""}.`);
  }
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
    const sttBy = sttProvider();
    if (!sttBy && cfg.voiceProvider) throw new ProblemError("STT_UPSTREAM", `Voice service rejected the key (status ${voice.status}) and is paused for 10 minutes. Use browser speech recognition, a sample chip or typed input.`, { retry_after: Math.ceil((voice.downUntil - Date.now()) / 1000) });
    if (!sttBy) throw new ProblemError("STT_KEY_NOT_SET", "No voice key is set (SARVAM_API_KEY, ELEVENLABS_API_KEY or GEMINI_API_KEY). Use browser speech recognition, a sample chip or typed input.");
    if (paidCallsToday() >= cfg.paidCap) throw new ProblemError("SPEND_CAP", "Daily paid-call cap reached. Use the sample chips.", { retry_after: 3600 });
    const audio = await readBody(req, 6 * 1024 * 1024);
    if (audio.length < 200) throw new ProblemError("BAD_REQUEST", "Audio is empty or too short.");
    bumpPaid();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      // Browsers label recordings "audio/webm;codecs=opus"; send the plain type without the codec suffix.
      let mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (!STT_MIME.has(mime)) mime = "application/octet-stream";
      const form = new FormData();
      form.append("file", new Blob([audio], { type: mime }), `audio.${STT_EXT[mime] || "bin"}`);
      const viaGemini = async () => {
        const gr = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.geminiModel)}:generateContent`, {
          method: "POST",
          signal: ctl.signal,
          headers: { "content-type": "application/json", "x-goog-api-key": cfg.geminiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime === "application/octet-stream" ? "audio/webm" : mime, data: audio.toString("base64") } }, { text: "Transcribe this audio exactly as spoken. It is an Indian health worker speaking Marathi, Hindi and English mixed. Write Marathi and Hindi words in Roman letters and write every number as digits. Output only the transcript, nothing else. If there is no speech, output nothing." }] }],
            generationConfig: { temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
          }),
        });
        if (!gr.ok) throw new ProblemError("STT_UPSTREAM", `Speech service returned status ${gr.status}.`);
        const gj = await gr.json();
        const parts = gj.candidates && gj.candidates[0] && gj.candidates[0].content && gj.candidates[0].content.parts;
        const gt = Array.isArray(parts) ? parts.map((x) => x.text || "").join(" ").trim() : "";
        return json(res, 200, { transcript: gt, provider: "gemini", language: null });
      };
      if (sttBy === "gemini") return await viaGemini();
      if (sttBy === "sarvam") {
        form.append("model", cfg.sarvamSttModel);
        form.append("language_code", cfg.sarvamSttLang);
        const sr = await fetchImpl("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": cfg.sarvamKey }, body: form, signal: ctl.signal });
        if (!sr.ok) { const pe = await upstreamFailure(sr, "STT_UPSTREAM"); if (voiceDown() && cfg.geminiKey) return await viaGemini(); throw pe; }
        const sj = await sr.json();
        return json(res, 200, { transcript: typeof sj.transcript === "string" ? sj.transcript : "", provider: "sarvam", language: sj.language_code || null });
      }
      form.append("model_id", cfg.elevenSttModel);
      form.append("tag_audio_events", "false");
      if (cfg.elevenSttLang) form.append("language_code", cfg.elevenSttLang);
      const r = await fetchImpl("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": cfg.elevenKey }, body: form, signal: ctl.signal });
      if (!r.ok) { const pe = await upstreamFailure(r, "STT_UPSTREAM"); if (voiceDown() && cfg.geminiKey) return await viaGemini(); throw pe; }
      const j = await r.json();
      const transcript = typeof j.text === "string" ? j.text : "";
      json(res, 200, { transcript, provider: "elevenlabs", language: j.language_code || null });
    } catch (e) {
      if (e instanceof ProblemError) throw e;
      throw new ProblemError("STT_UPSTREAM", e.name === "AbortError" ? "Speech service timed out after 6 s." : "Speech service unreachable.");
    } finally { clearTimeout(timer); }
  }

  // Spoken read-back. The route takes NUMBERS only and builds the sentence itself, so it can never speak a danger sign.
  const ttsCache = new Map();
  async function handleTts(req, res) {
    requirePasscode(req);
    if (!cfg.voiceProvider || !cfg.voiceEnabled) throw new ProblemError("TTS_KEY_NOT_SET", "Text-to-speech is off (no SARVAM_API_KEY or ELEVENLABS_API_KEY set, or VOICE_ENABLED=0). The browser voice is used instead.");
    if (voiceDown()) throw new ProblemError("TTS_UPSTREAM", `Voice service rejected the key (status ${voice.status}) and is paused for 10 minutes. The browser voice is used instead.`, { retry_after: Math.ceil((voice.downUntil - Date.now()) / 1000) });
    const body = await readJson(req);
    const num = (v, lo, hi) => (v === null || v === undefined ? null : typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
    const rec = { bp_systolic: num(body.bp_systolic, 0, 400), bp_diastolic: num(body.bp_diastolic, 0, 400), haemoglobin: num(body.haemoglobin, 0, 30) };
    if (Object.values(rec).some((v) => v === undefined)) throw new ProblemError("BAD_REQUEST", "bp_systolic, bp_diastolic and haemoglobin must be numbers or null.");
    const lang = body.lang === "mr" || body.lang === "en" ? body.lang : "en";
    const text = readbackSpeech(rec, lang);
    if (!text) throw new ProblemError("BAD_REQUEST", "Nothing to read back: send a BP pair or a haemoglobin value.");
    const code = lang === "mr" ? "mr-IN" : "en-IN";
    const cacheKey = `${cfg.voiceProvider}|${code}|${cfg.voiceProvider === "sarvam" ? cfg.sarvamVoice + cfg.sarvamTtsModel : cfg.elevenVoice + cfg.elevenTtsModel}|${text}`;
    if (ttsCache.has(cacheKey)) return json(res, 200, { ...ttsCache.get(cacheKey), cached: true });
    if (paidCallsToday() >= cfg.paidCap) throw new ProblemError("SPEND_CAP", "Daily paid-call cap reached. The browser voice is used instead.", { retry_after: 3600 });
    bumpPaid();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      if (cfg.voiceProvider === "sarvam") {
        const sr = await fetchImpl("https://api.sarvam.ai/text-to-speech", {
          method: "POST",
          signal: ctl.signal,
          headers: { "api-subscription-key": cfg.sarvamKey, "content-type": "application/json" },
          body: JSON.stringify({ text, target_language_code: code, speaker: cfg.sarvamVoice, model: cfg.sarvamTtsModel }),
        });
        if (!sr.ok) throw await upstreamFailure(sr, "TTS_UPSTREAM");
        const sj = await sr.json().catch(() => null);
        const a = sj && Array.isArray(sj.audios) && typeof sj.audios[0] === "string" ? sj.audios[0] : "";
        if (!a) throw new ProblemError("TTS_UPSTREAM", "Text-to-speech returned no audio.");
        const sout = { audio: a, mime: "audio/wav", provider: "sarvam", text };
        if (ttsCache.size >= 100) ttsCache.delete(ttsCache.keys().next().value);
        ttsCache.set(cacheKey, sout);
        return json(res, 200, sout);
      }
      const r = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.elevenVoice)}?output_format=mp3_44100_128`, {
        method: "POST",
        signal: ctl.signal,
        headers: { "xi-api-key": cfg.elevenKey, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({ text, model_id: cfg.elevenTtsModel }),
      });
      if (!r.ok) throw await upstreamFailure(r, "TTS_UPSTREAM");
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 100) throw new ProblemError("TTS_UPSTREAM", "Text-to-speech returned no audio.");
      const audio = buf.toString("base64");
      const mime = "audio/mpeg";
      const out = { audio, mime, provider: "elevenlabs", text };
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
        if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, thresholds_version: THRESHOLDS_VERSION, keys: { elevenlabs: Boolean(cfg.elevenKey), gemini: Boolean(cfg.geminiKey), anthropic: Boolean(cfg.anthropicKey), sarvam: Boolean(cfg.sarvamKey) }, voice_provider: cfg.voiceProvider || null, voice_error: voiceDown() ? { status: voice.status, reason: voice.why || null, retry_after: Math.ceil((voice.downUntil - Date.now()) / 1000) } : null, stt: Boolean(sttProvider()), stt_provider: sttProvider() || null, tts: Boolean(cfg.voiceProvider && cfg.voiceEnabled) && !voiceDown(), passcode_required: Boolean(cfg.passcode), paid_calls_today: paidCallsToday(), paid_call_cap: cfg.paidCap, records: store.data.records.length });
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
  server.listen(cfg.port, "0.0.0.0", () => console.log(`ASHA Bol listening on http://0.0.0.0:${cfg.port} (voice provider: ${cfg.voiceProvider || "none"}, gemini key: ${cfg.geminiKey ? "set" : "not set"})`));
}
