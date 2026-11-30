import { evaluate, readbackText, THRESHOLDS_VERSION } from "/shared/rules.js";
import { parseTranscript, istToday } from "/shared/parse.js";

// ---------- tiny helpers ----------
const $ = (id) => document.getElementById(id);
function el(tag, props = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(kids)) n.append(c);
  return n;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- language (Marathi default, English toggle) ----------
const I18N = {
  mr: {
    banner: "डेमो: फक्त काल्पनिक माहिती. वैद्यकीय सल्ला नाही.",
    women: "महिला निवडा", speak: "बोला", samples: "नमुना वापरून पहा", typeInstead: "टाइप करा", typedGo: "पुढे",
    mic: "बोलायला सुरू करा", micStop: "थांबवा", anm: "नर्स यादी", lang: "English",
    confirmTitle: "तपासा आणि जतन करा", safetyTitle: "सुरक्षा तपासणी: प्रत्येकासाठी निवडा",
    speakBtn: "वाचून दाखवा", confirmRB: "बरोबर आहे", back: "मागे", save: "जतन करा", again: "नवीन भेट", copy: "JSON कॉपी करा",
    notRecorded: "नोंद नाही", bleeding: "रक्तस्राव", baby_movement: "बाळाची हालचाल", headache: "डोकेदुखी किंवा धूसर दिसणे",
    none: "नाही", yes: "होय", normal: "सामान्य", reduced: "कमी", nomove: "जाणवत नाही",
    askbp: "बीपी किती?", noBp: "बीपी घेतला नाही", saved: "जतन झाले", refer: "आज आरोग्य केंद्रात पाठवा", clear: "धोक्याचे चिन्ह आढळले नाही",
    pickWoman: "आधी महिला निवडा", listening: "ऐकत आहे…", working: "तपासत आहे…", again2: "परत बोला",
    tracker: (m, n, rs) => `${n} पैकी ${m} तपासण्या नोंदवल्या. पूर्ण झाल्यावर Rs ${rs} (उदाहरण, काहीही पाठवले जात नाही)`,
    rbHint: "वाचून दाखवा दाबा, नंतर बरोबर आहे", strictHint: "हा आकडा धोकादायक किंवा सीमेजवळ आहे. अंक एक एक करून पुन्हा तपासा.",
    confirmedBtn: "✓ पुष्टी झाली", confirmedMsg: "✓ बीपी आणि एचबी तपासले", needsTitle: "जतन करण्यासाठी बाकी: ",
    needRb: "बीपी/एचबी वाचून पुष्टी करा", needFix: "चुकीचे आकडे दुरुस्त करा", needBp: "बीपी किती ते सांगा किंवा “बीपी घेतला नाही” दाबा", needWoman: "महिला निवडा",
  },
  en: {
    banner: "Demo: fictional data only. Not medical advice.",
    women: "Pick a woman", speak: "Speak", samples: "Try a sample", typeInstead: "Type instead", typedGo: "Go",
    mic: "Tap to speak", micStop: "Stop", anm: "Nurse list", lang: "मराठी",
    confirmTitle: "Check and save", safetyTitle: "Safety check: answer each one",
    speakBtn: "Read back", confirmRB: "Correct", back: "Back", save: "Save", again: "New visit", copy: "Copy as JSON",
    notRecorded: "not recorded", bleeding: "Bleeding", baby_movement: "Baby movement", headache: "Headache or blurred vision",
    none: "None", yes: "Yes", normal: "Normal", reduced: "Reduced", nomove: "None felt",
    askbp: "BP kiti? (what is the BP?)", noBp: "No BP taken", saved: "Saved", refer: "Send to the health centre today", clear: "No danger signs found",
    pickWoman: "Pick a woman first", listening: "Listening…", working: "Working…", again2: "Say it again",
    tracker: (m, n, rs) => `${m} of ${n} antenatal visits logged. Bundle Rs ${rs} pending (illustrative, nothing is submitted)`,
    rbHint: "Press Read back, then Correct", strictHint: "This number is at danger level or near a threshold. Check it digit by digit again.",
    confirmedBtn: "✓ Confirmed", confirmedMsg: "✓ BP and Hb checked", needsTitle: "Still needed to save: ",
    needRb: "confirm the BP/Hb read-back", needFix: "fix the wrong numbers", needBp: "give the BP or tap “No BP taken”", needWoman: "pick a woman",
  },
};
let lang = localStorage.getItem("lang") || "mr";
const t = (k, ...a) => (typeof I18N[lang][k] === "function" ? I18N[lang][k](...a) : I18N[lang][k]);
const ttsLang = () => (voiceFor("mr") ? "mr" : "en");

// ---------- state ----------
const state = { health: null, data: null, woman: null, rec: null, evidence: {}, disagreements: [], transcript: "", note: "", rbConfirmed: false, askedBp: false, answered: new Set(), forceBrowser: false, lastSaved: null };
let recording = null;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

function blankRec() {
  return { woman_name: null, months_pregnant: null, bp_systolic: null, bp_diastolic: null, haemoglobin: null, weight_kg: null, iron_tablets_given: null, bleeding: null, swelling: null, headache_or_blurred_vision: null, baby_movement: null, next_visit_date: null };
}

// ---------- toast + speech (every spoken prompt is also shown) ----------
let toastTimer;
function toast(text) {
  const n = $("toast");
  n.textContent = text;
  n.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => n.classList.remove("show"), 5000);
}
function voiceFor(prefix) {
  if (!("speechSynthesis" in window)) return null;
  return window.speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix)) || null;
}
function say(text, l) {
  toast(text);
  if (!("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = voiceFor(l === "mr" ? "mr" : "en") || voiceFor("hi");
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = l === "mr" ? "mr-IN" : "en-IN";
    window.speechSynthesis.speak(u);
  } catch { /* text is already on screen */ }
}

// Spoken read-back of BP and Hb digits. ElevenLabs voice when the server has a working key, the browser voice otherwise or on any failure.
// Only numbers are sent to /api/tts; the server builds the sentence, so danger signs can never be spoken.
let readbackAudio = null;
async function speakReadback(rb, text, strict) {
  toast(text);
  if (readbackAudio) { readbackAudio.pause(); readbackAudio = null; }
  if (state.health && state.health.tts) {
    try {
      const out = await api("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bp_systolic: rb.bp_systolic, bp_diastolic: rb.bp_diastolic, haemoglobin: rb.haemoglobin, lang }) }, 7000);
      toast(out.text); // show exactly the sentence being spoken, in the spoken language
      const a = new Audio(`data:${out.mime};base64,${out.audio}`);
      readbackAudio = a;
      if (strict) a.addEventListener("ended", () => { if (readbackAudio === a) { a.currentTime = 0; readbackAudio = null; a.play().catch(() => {}); } }, { once: true });
      await a.play();
      return;
    } catch { refreshHealth(); /* fall through to the browser voice */ }
  }
  say(strict ? `${text} ${text}` : text, ttsLang());
}

// Re-read the server's voice status after a failure and show why the browser voice or recognition is being used.
async function refreshHealth() {
  try { state.health = await api("/api/health"); showStatusNotice(); } catch { /* keep the old status */ }
}
function showStatusNotice() {
  const h = state.health;
  if (!h) return;
  const notes = [];
  if (!h.stt) notes.push("No speech key set: using browser speech recognition if available");
  if (!h.keys.gemini && !h.keys.anthropic) notes.push("Gemini key not set: using the offline parser");
  const box = $("notice");
  box.hidden = notes.length === 0;
  if (notes.length) box.textContent = `${notes.join(". ")}. Samples and typed input always work.`;
}

// ---------- network ----------
async function api(path, opts = {}, timeoutMs = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const headers = { ...(opts.headers || {}) };
  const pass = localStorage.getItem("passcode");
  if (pass) headers["x-demo-passcode"] = pass;
  try {
    const res = await fetch(path, { ...opts, headers, signal: ctl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.detail || `HTTP ${res.status}`); e.problem = body; e.status = res.status; throw e; }
    return body;
  } finally { clearTimeout(timer); }
}

// ---------- offline queue (IndexedDB), keyed by client_id ----------
function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("ashabol", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("queue", { keyPath: "client_id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function qOp(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("queue", mode);
    const out = fn(tx.objectStore("queue"));
    tx.oncomplete = () => resolve(out && out.result);
    tx.onerror = () => reject(tx.error);
  });
}
const qAdd = (item) => qOp("readwrite", (s) => s.put(item));
const qAll = () => qOp("readonly", (s) => s.getAll());
const qDel = (id) => qOp("readwrite", (s) => s.delete(id));
async function flushQueue() {
  let items = [];
  try { items = (await qAll()) || []; } catch { return; }
  for (const item of items) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { await api("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(item) }); await qDel(item.client_id); break; }
      catch (e) { if (e.status === 409 || (e.status >= 400 && e.status < 500 && e.status !== 429)) { await qDel(item.client_id); break; } await sleep(500 * 3 ** attempt); }
    }
  }
  showQueueCount();
}
async function showQueueCount() {
  try { const n = ((await qAll()) || []).length; const p = $("notice"); if (n) { p.hidden = false; p.textContent = `Waiting to sync: ${n}`; } else if (!state.health || (state.health.stt && (state.health.keys.gemini || state.health.keys.anthropic))) p.hidden = true; } catch { /* no idb */ }
}

// ---------- static text ----------
function applyLang() {
  document.documentElement.lang = lang;
  $("banner").textContent = t("banner");
  document.querySelectorAll("[data-i]").forEach((n) => { n.textContent = t(n.dataset.i); });
  $("langBtn").textContent = t("lang");
  $("anmLink").textContent = t("anm");
  $("micLabel").textContent = recording ? t("micStop") : t("mic");
  $("typedGo").textContent = t("typedGo");
  $("speak").textContent = t("speakBtn");
  $("confirmRB").textContent = t("confirmRB");
  $("back").textContent = t("back");
  $("backTop").textContent = `← ${t("back")}`;
  $("save").textContent = t("save");
  $("again").textContent = t("again");
  $("copy").textContent = t("copy");
  $("noBp").textContent = t("noBp");
  $("askbpText").textContent = t("askbp");
  if (state.data) { renderWomen(); renderSamples(); }
  if (!$("screen-confirm").hidden) recompute();
}

// Screens are history entries, so the browser's Back button (and the Back / New visit buttons) return to the home screen.
let screen = "home";
function paint(name) {
  screen = name;
  for (const s of ["home", "confirm", "result"]) $(`screen-${s}`).hidden = s !== name;
  window.scrollTo(0, 0);
}
function showScreen(name) {
  if (name === "home") { if (screen !== "home" && history.state && history.state.screen) { history.back(); return; } paint("home"); return; }
  if (screen === "home") history.pushState({ screen: name }, ""); else history.replaceState({ screen: name }, "");
  paint(name);
}
window.addEventListener("popstate", () => paint(history.state && history.state.screen && state.rec ? history.state.screen : "home"));
function setStatus(text) { $("status").textContent = text || ""; }

// ---------- home ----------
function renderWomen() {
  const box = $("women");
  box.replaceChildren();
  for (const w of state.data.women) {
    box.append(el("button", { class: "card", type: "button", "aria-pressed": String(state.woman === w.name), onclick: () => { state.woman = w.name; renderWomen(); } }, [
      w.name, el("small", { text: `${w.months} months, last BP ${w.last_bp}` }),
    ]));
  }
  $("asha").textContent = `ASHA: ${state.data.asha.name} (fictional)`;
}
function renderSamples() {
  const box = $("samples");
  box.replaceChildren();
  for (const s of state.data.samples) {
    box.append(el("button", { class: "small", type: "button", title: s.expect, onclick: () => { state.woman = s.woman; renderWomen(); handleTranscript(s.text); } }, `${s.id}. ${s.woman.split(" ")[0]}`));
  }
}

// ---------- speaking ----------
async function onMic() {
  if (recording) { recording.stop(); return; }
  if (!state.woman) { setStatus(t("pickWoman")); toast(t("pickWoman")); return; }
  const canServer = state.health && state.health.stt && navigator.mediaDevices && window.MediaRecorder && !state.forceBrowser;
  try {
    if (canServer) await startServerRecording();
    else if (SR) startBrowserRecognition();
    else { setStatus("Voice input is not available here. Use a sample chip or type."); toast("Voice not available: use a sample or type."); }
  } catch (e) {
    setStatus(e && e.name === "NotAllowedError" ? "Microphone blocked. Use a sample chip or type instead." : "Could not start the microphone. Use a sample chip or type.");
    recording = null; applyLang();
  }
}
async function startServerRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mr = new MediaRecorder(stream);
  const chunks = [];
  mr.ondataavailable = (e) => chunks.push(e.data);
  const timer = setTimeout(() => mr.state === "recording" && mr.stop(), 30000);
  mr.onstop = async () => {
    clearTimeout(timer);
    stream.getTracks().forEach((tr) => tr.stop());
    recording = null; applyLang();
    const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
    setStatus(t("working"));
    try {
      const out = await api("/api/stt", { method: "POST", headers: { "content-type": blob.type }, body: blob }, 9000);
      if (!out.transcript || out.transcript.trim().split(/\s+/).length < 3) { setStatus(t("again2")); say(t("again2"), lang); return; }
      handleTranscript(out.transcript);
    } catch (e) {
      state.forceBrowser = true;
      await refreshHealth(); // learn whether the server voice is paused, so the next tap goes straight to browser speech
      const why = state.health && state.health.voice_error ? ` Voice service rejected the key (${state.health.voice_error.status}).` : "";
      setStatus(`Could not transcribe (${e.problem ? e.problem.code : "network"}).${why} Tap and speak again: the browser's speech recognition is used now. Or use a sample, or type.`);
      toast("Could not transcribe. Tap and speak again, or use a sample or type.");
    }
  };
  mr.start();
  recording = { stop: () => mr.stop() };
  setStatus(t("listening")); applyLang();
}
function startBrowserRecognition() {
  const r = new SR();
  r.lang = "mr-IN"; r.interimResults = false; r.maxAlternatives = 1;
  r.onresult = (e) => { const text = e.results[0][0].transcript; if (text.trim().split(/\s+/).length < 3) { setStatus(t("again2")); say(t("again2"), lang); } else handleTranscript(text); };
  r.onerror = (e) => { setStatus(e.error === "not-allowed" ? "Microphone blocked. Use a sample chip or type instead." : `Speech recognition failed (${e.error}). Use a sample chip or type.`); };
  r.onend = () => { recording = null; applyLang(); };
  r.start();
  recording = { stop: () => r.stop() };
  setStatus(t("listening")); applyLang();
}

// ---------- transcript to confirm screen ----------
async function handleTranscript(text) {
  setStatus(t("working"));
  state.transcript = text;
  let out;
  try {
    out = await api("/api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transcript: text }) }, 6000);
  } catch {
    out = { ...parseTranscript(text, { women: state.data.women, today: istToday() }), disagreements: [], mode: "offline-parser", note: "Server unreachable: parsed on this phone." };
  }
  const rec = { ...blankRec(), ...out.fields };
  state.note = out.note || "";
  state.mismatch = null;
  if (state.woman && rec.woman_name && rec.woman_name !== state.woman) state.mismatch = `heard ${rec.woman_name}, picked ${state.woman}`;
  if (!state.woman && rec.woman_name) state.woman = rec.woman_name;
  rec.woman_name = state.woman;
  state.rec = rec;
  state.evidence = out.evidence || {};
  state.disagreements = out.disagreements || [];
  state.rbConfirmed = false;
  state.askedBp = false;
  state.lastAutoSpoken = "";
  setStatus("");
  showScreen("confirm");
  fillInputs();
  recompute(true);
}

function fillInputs() {
  const r = state.rec;
  $("f_months").value = r.months_pregnant ?? "";
  $("f_sys").value = r.bp_systolic ?? "";
  $("f_dia").value = r.bp_diastolic ?? "";
  $("f_hb").value = r.haemoglobin ?? "";
  $("f_weight").value = r.weight_kg ?? "";
  $("f_date").value = r.next_visit_date ?? "";
  $("f_iron").value = r.iron_tablets_given === null ? "" : String(r.iron_tablets_given);
  $("f_swelling").value = r.swelling === null ? "" : String(r.swelling);
}
const numOrNull = (v) => (v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const boolOrNull = (v) => (v === "" ? null : v === "true");
function readInputs() {
  const r = state.rec;
  r.months_pregnant = numOrNull($("f_months").value);
  r.bp_systolic = numOrNull($("f_sys").value);
  r.bp_diastolic = numOrNull($("f_dia").value);
  r.haemoglobin = numOrNull($("f_hb").value);
  r.weight_kg = numOrNull($("f_weight").value);
  r.next_visit_date = $("f_date").value || null;
  r.iron_tablets_given = boolOrNull($("f_iron").value);
  r.swelling = boolOrNull($("f_swelling").value);
}
for (const id of ["f_months", "f_sys", "f_dia", "f_hb", "f_weight", "f_date", "f_iron", "f_swelling"]) {
  $(id).addEventListener("change", () => { readInputs(); if (["f_sys", "f_dia", "f_hb"].includes(id)) { state.rbConfirmed = false; state.disagreements = state.disagreements.filter((d) => (id === "f_hb" ? d !== "hb" : d !== "bp")); } recompute(true); });
}

const SAFETY = [
  { key: "bleeding", field: "bleeding", opts: [{ v: false, l: "none" }, { v: true, l: "yes" }] },
  { key: "baby_movement", field: "baby_movement", opts: [{ v: "normal", l: "normal" }, { v: "reduced", l: "reduced" }, { v: "none", l: "nomove" }] },
  { key: "headache", field: "headache_or_blurred_vision", opts: [{ v: false, l: "none" }, { v: true, l: "yes" }] },
];
const isAnswered = (field, v) => (field === "baby_movement" ? ["normal", "reduced", "none"].includes(v) : v === true || v === false);

function recompute(speakIfNew = false) {
  const r = state.rec;
  const ev = evaluate(r);
  $("woman-line").textContent = `${state.woman || ""}${state.mismatch ? `  (${state.mismatch})` : ""}`;
  $("transcript").textContent = state.transcript ? `“${state.transcript}”` : "";
  $("extractNote").textContent = state.note;

  // amber/red field marks
  const mark = (id, cls) => { const lab = $(id).closest("label"); lab.classList.remove("amber", "red"); if (cls) lab.classList.add(cls); };
  const bpInvalid = ev.invalid.some((i) => i.field === "bp");
  const hbInvalid = ev.invalid.some((i) => i.field === "hb");
  mark("f_sys", bpInvalid ? "red" : r.bp_systolic === null ? "amber" : "");
  mark("f_dia", bpInvalid ? "red" : r.bp_diastolic === null ? "amber" : "");
  mark("f_hb", hbInvalid ? "red" : r.haemoglobin === null ? "amber" : "");
  mark("f_months", ev.invalid.some((i) => i.field === "months") ? "red" : "");
  mark("f_weight", ev.invalid.some((i) => i.field === "weight") ? "red" : "");

  const errBox = $("fieldErrors");
  errBox.replaceChildren();
  for (const i of ev.invalid) {
    const line = el("div", { text: `${i.field.toUpperCase()} ${i.value} outside ${i.range}. Say it again or tap to edit.` });
    if (i.suggestion) {
      line.append(" ", el("button", { class: "small", type: "button", onclick: () => { const [s, d] = i.suggestion.split("/").map(Number); r.bp_systolic = s; r.bp_diastolic = d; state.rbConfirmed = false; fillInputs(); recompute(true); } }, `Did you mean ${i.suggestion}? Use it`));
    }
    errBox.append(line);
  }

  // mandatory digit-by-digit read-back (BP and Hb only; never danger signs)
  const rb = { ...r, bp_systolic: bpInvalid ? null : r.bp_systolic, bp_diastolic: bpInvalid ? null : r.bp_diastolic, haemoglobin: hbInvalid ? null : r.haemoglobin };
  const text = readbackText(rb, ttsLang());
  const textEn = readbackText(rb, "en");
  const strict = ev.strict.bp || ev.strict.hb || state.disagreements.length > 0;
  $("readback").hidden = !text;
  $("readback").classList.toggle("strict", Boolean(strict));
  $("readbackText").textContent = lang === "mr" ? readbackText(rb, "mr") : textEn; // same language as the rest of the screen
  // Confirmed state must be unmistakable: a confirmed value shows a tick even when it is danger-level.
  $("rbState").textContent = state.rbConfirmed ? t("confirmedMsg") : strict ? t("strictHint") : t("rbHint");
  $("readback").classList.toggle("done", state.rbConfirmed);
  $("confirmRB").classList.toggle("confirmed", state.rbConfirmed);
  $("confirmRB").textContent = state.rbConfirmed ? t("confirmedBtn") : t("confirmRB");
  $("confirmRB").disabled = !text;
  $("confirmRB").setAttribute("aria-pressed", String(state.rbConfirmed));
  $("speak").onclick = () => speakReadback(rb, text, strict);
  $("confirmRB").onclick = () => {
    state.rbConfirmed = true;
    window.speechSynthesis && window.speechSynthesis.cancel();
    recompute();
    const next = document.querySelector("#safety .safety:not(.ok)"); // take the user to what is still missing
    if (next) next.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  if (speakIfNew && text && state.lastAutoSpoken !== text) { state.lastAutoSpoken = text; speakReadback(rb, text, strict); }

  // headache without BP: ask once
  const needAsk = ev.askBp && !state.askedBp;
  $("askbp").hidden = !needAsk;
  $("noBp").onclick = () => { state.askedBp = true; recompute(); };

  // explicit safety taps
  const box = $("safety");
  box.replaceChildren();
  for (const g of SAFETY) {
    const answered = isAnswered(g.field, r[g.field]);
    const opts = el("div", { class: "opts" });
    for (const o of g.opts) {
      opts.append(el("button", { type: "button", "aria-pressed": String(answered && r[g.field] === o.v), onclick: () => { r[g.field] = o.v; recompute(); } }, t(o.l)));
    }
    box.append(el("div", { class: `safety${answered ? " ok" : ""}` }, [el("div", { class: "label", text: `${t(g.key)}${answered ? "" : `: ${t("notRecorded")}`}` }), opts]));
  }

  // preview of flags (screen only)
  const pv = $("preview");
  pv.replaceChildren();
  for (const f of ev.flags) pv.append(el("div", { class: `pv ${f.level}`, text: `${f.level === "refer" ? "⚠ " : ""}${f.reason}` }));

  const unanswered = SAFETY.some((g) => !isAnswered(g.field, r[g.field]));
  const rbOk = !text || state.rbConfirmed;
  $("save").disabled = !(state.woman && !ev.invalid.length && !unanswered && rbOk && !needAsk);
  // Say exactly why Save is locked, so a greyed button never looks broken.
  const needs = [];
  if (!state.woman) needs.push(t("needWoman"));
  if (ev.invalid.length) needs.push(t("needFix"));
  if (!rbOk) needs.push(t("needRb"));
  if (needAsk) needs.push(t("needBp"));
  for (const g of SAFETY) if (!isAnswered(g.field, r[g.field])) needs.push(t(g.key));
  $("saveNeeds").textContent = needs.length ? `${t("needsTitle")}${needs.join(", ")}` : "";
  $("saveMsg").textContent = "";
  return ev;
}

// ---------- save ----------
function newId() { return (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60).padEnd(8, "0"); }
async function onSave() {
  readInputs();
  const rec = { ...state.rec, woman_name: state.woman };
  const payload = { client_id: newId(), record: rec, readback_confirmed: state.rbConfirmed || !readbackText(rec, "en") };
  $("save").disabled = true;
  try {
    let out;
    try { out = await api("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }); }
    catch (e) {
      if (e.status === 401) { const p = prompt("Demo passcode?"); if (p) { localStorage.setItem("passcode", p); out = await api("/api/records", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }); } else throw e; }
      else throw e;
    }
    showResult(out.flags, out.tracker, payload, out.record.saved_at, false);
  } catch (e) {
    if (!e.problem) { // network failure: keep the record on this phone and retry later
      await qAdd(payload).catch(() => {});
      showResult(evaluate(rec), null, payload, new Date().toISOString(), true);
      showQueueCount();
    } else {
      $("saveMsg").textContent = `${e.problem.title}: ${e.problem.detail} (ref ${String(e.problem.correlation_id || "").slice(0, 8)})`;
      recompute();
    }
  }
}

function showResult(ev, tracker, payload, savedAt, queued) {
  showScreen("result");
  $("resultTitle").textContent = queued ? "Saved on this phone, waiting to sync" : t("saved");
  const box = $("flags");
  box.replaceChildren();
  const refer = ev.flags.filter((f) => f.level === "refer");
  const amber = ev.flags.filter((f) => f.level === "amber");
  if (refer.length) {
    box.append(el("div", { class: "flagcard refer" }, [el("div", { class: "big", text: t("refer") }), el("div", { class: "big", text: lang === "mr" ? "Refer today" : "आज आरोग्य केंद्रात पाठवा" }), ...refer.map((f) => el("div", { class: "why", text: f.reason }))]));
  } else {
    box.append(el("div", { class: "flagcard none" }, [el("div", { class: "big", text: t("clear") })]));
  }
  if (amber.length) box.append(el("div", { class: "flagcard amber" }, amber.map((f) => el("div", { class: "why", text: f.reason }))));
  box.append(el("p", { class: "muted", text: "Thresholds pending clinical review. Not spoken aloud: danger signs stay on this screen." }));
  $("tracker").textContent = tracker ? t("tracker", tracker.logged, tracker.bundle_size, tracker.bundle_rs) : "";
  $("tracker").hidden = !tracker;
  const out = { schema_version: 1, thresholds_version: THRESHOLDS_VERSION, client_id: payload.client_id, saved_at: savedAt, record: payload.record, flags: ev.flags.map((f) => f.code) };
  state.lastSaved = out;
  $("json").textContent = JSON.stringify(out, null, 2);
  $("json").hidden = true;
}

$("copy").addEventListener("click", async () => {
  const text = JSON.stringify(state.lastSaved, null, 2);
  $("json").hidden = false;
  try { await navigator.clipboard.writeText(text); toast("JSON copied"); } catch { toast("Copy blocked: select the JSON below"); }
});
$("again").addEventListener("click", () => { state.rec = null; state.woman = null; showScreen("home"); renderWomen(); setStatus(""); });
$("back").addEventListener("click", () => { showScreen("home"); });
$("backTop").addEventListener("click", () => { showScreen("home"); });
$("mic").addEventListener("click", onMic);
$("typedGo").addEventListener("click", () => { const v = $("typed").value.trim(); if (!v) return; if (!state.woman) { const p = parseTranscript(v, { women: state.data.women }); if (p.fields.woman_name) state.woman = p.fields.woman_name; } if (!state.woman) { setStatus(t("pickWoman")); return; } handleTranscript(v); });
$("save").addEventListener("click", onSave);
$("langBtn").addEventListener("click", () => { lang = lang === "mr" ? "en" : "mr"; localStorage.setItem("lang", lang); applyLang(); });

// ---------- boot ----------
async function boot() {
  applyLang();
  try {
    state.health = await api("/api/health");
    state.data = await api("/api/women");
  } catch {
    $("notice").hidden = false;
    $("notice").textContent = "Cannot reach the server. Check that docker compose is running.";
    return;
  }
  showStatusNotice();
  applyLang();
  window.speechSynthesis && (window.speechSynthesis.onvoiceschanged = () => { if (!$("screen-confirm").hidden) recompute(); });
  flushQueue();
  window.addEventListener("online", flushQueue);
}
boot();
