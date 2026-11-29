import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseTranscript, groupValue, tokenize } from "../shared/parse.js";
import { evaluate } from "../shared/rules.js";
import { extract, clamp, crossCheck, enforceEvidence } from "../src/extract.js";

const seed = JSON.parse(readFileSync(new URL("../data/women.json", import.meta.url), "utf8"));
const TODAY = "2026-11-29";
const parse = (t) => parseTranscript(t, { women: seed.women, today: TODAY });
const sample = (id) => seed.samples.find((s) => s.id === id).text;

test("number words: Marathi, Hindi and English", () => {
  const g = (s) => groupValue(tokenize(s));
  assert.equal(g("ekshe dahaa"), 110);
  assert.equal(g("sattar"), 70);
  assert.equal(g("one fifty"), 150);
  assert.equal(g("one ten"), 110);
  assert.equal(g("one five zero"), 150);
  assert.equal(g("hundred"), 100);
  assert.equal(g("saade nau"), 9.5);
  assert.equal(g("chauvan"), 54);
});

test("sample 1: Marathi, 110/70, Hb 9.2, swelling, negation, next visit +14 days", () => {
  const { fields: f } = parse(sample(1));
  assert.equal(f.woman_name, "Sunita Jadhav");
  assert.equal(f.months_pregnant, 7);
  assert.equal(f.bp_systolic, 110);
  assert.equal(f.bp_diastolic, 70);
  assert.equal(f.haemoglobin, 9.2);
  assert.equal(f.bleeding, false);
  assert.equal(f.swelling, true);
  assert.equal(f.baby_movement, "normal");
  assert.equal(f.iron_tablets_given, true);
  assert.equal(f.next_visit_date, "2026-12-13");
  assert.deepEqual(evaluate({ ...f, headache_or_blurred_vision: false }).flags.map((x) => x.code).sort(), ["ANAEMIA_ADVICE", "SWELLING_NOTED"]);
});

test("sample 2: 150/100, Hb 7.1, headache, next visit +7 days, pre-eclampsia flag", () => {
  const { fields: f, evidence } = parse(sample(2));
  assert.equal(f.bp_systolic, 150);
  assert.equal(f.bp_diastolic, 100);
  assert.equal(f.haemoglobin, 7.1);
  assert.equal(f.headache_or_blurred_vision, true);
  assert.equal(f.next_visit_date, "2026-12-06");
  assert.match(evidence.bp, /one fifty by hundred/);
  const e = evaluate({ ...f, bleeding: false, baby_movement: "normal" });
  assert.ok(e.flags.some((x) => x.code === "POSSIBLE_PRE_ECLAMPSIA"));
  assert.equal(e.strict.hb, true);
});

test("sample 3: Hindi, bleeding true, no baby movement felt, BP not taken", () => {
  const { fields: f, spoken } = parse(sample(3));
  assert.equal(f.woman_name, "Kavita Gawade");
  assert.equal(f.months_pregnant, 5);
  assert.equal(f.weight_kg, 54);
  assert.equal(f.bleeding, true);
  assert.equal(f.baby_movement, "none");
  assert.equal(f.bp_systolic, null);
  assert.ok(spoken.includes("bp_not_taken"));
});

test("sample 4: swapped digits are caught with a suggestion", () => {
  const { fields: f } = parse(sample(4));
  assert.equal(f.months_pregnant, 6);
  assert.equal(f.bp_systolic, 70);
  assert.equal(f.bp_diastolic, 110);
  assert.equal(f.haemoglobin, 10);
  const e = evaluate({ ...f, bleeding: false, baby_movement: "normal", headache_or_blurred_vision: false });
  assert.equal(e.invalid[0].suggestion, "110/70");
});

test("sample 5: headache with BP not taken asks for BP and flags refer", () => {
  const { fields: f } = parse(sample(5));
  assert.equal(f.headache_or_blurred_vision, true);
  assert.equal(f.bp_systolic, null);
  assert.equal(f.haemoglobin, 9);
  const e = evaluate({ ...f, bleeding: false, baby_movement: "normal" });
  assert.equal(e.askBp, true);
  assert.ok(e.flags.some((x) => x.code === "HEADACHE_BP_UNKNOWN"));
});

test("negation: 'bleeding nahi' is false, absent mention is null", () => {
  assert.equal(parse("Lata Kale, bleeding nahi").fields.bleeding, false);
  assert.equal(parse("Lata Kale, saat mahine").fields.bleeding, null);
});

test("digit forms: 150/100 and 138 over 88", () => {
  const a = parse("BP 150/100, Hb 9.5").fields;
  assert.deepEqual([a.bp_systolic, a.bp_diastolic, a.haemoglobin], [150, 100, 9.5]);
  const b = parse("BP one three eight over eight eight").fields;
  assert.deepEqual([b.bp_systolic, b.bp_diastolic], [138, 88]);
});

test("Devanagari transcript from speech-to-text (real output): digits, 'by', Hb heard as एचपी, negation", () => {
  // Captured from a live speech-to-text run on 2026-11-29.
  const { fields: f } = parse("मीना शिंदे बीपी १५० बाय १०० एचपी ७.१ ब्लीडिंग नाही.");
  assert.equal(f.woman_name, "Meena Shinde");
  assert.equal(f.bp_systolic, 150);
  assert.equal(f.bp_diastolic, 100);
  assert.equal(f.haemoglobin, 7.1);
  assert.equal(f.bleeding, false);
});

test("Devanagari: real speech-to-text transcripts for samples 2 and 4 (English numbers in Devanagari, BP heard as डीपी)", () => {
  const a = parse("मीना शिंदे आठवा महिना बीपी वन फिफ्टी बाय हंड्रेड एचबी सात पॉईंट एक डोक दुखताय आणि धुंडी येते गोळी दिली पुढच्या आठवड्यात").fields;
  assert.deepEqual([a.woman_name, a.months_pregnant, a.bp_systolic, a.bp_diastolic, a.haemoglobin, a.headache_or_blurred_vision, a.next_visit_date], ["Meena Shinde", 8, 150, 100, 7.1, true, "2026-12-06"]);
  const b = parse("रेखा गायकवाड सहावा महिना डीपी सत्तर बाय एकशे दहा एचबी दहा गोली दिल्या").fields;
  assert.deepEqual([b.woman_name, b.months_pregnant, b.bp_systolic, b.bp_diastolic, b.haemoglobin], ["Rekha Gaikwad", 6, 70, 110, 10]);
});

test("Devanagari number words and months", () => {
  const { fields: f } = parse("सुनीता जाधव, सात महिने, बीपी एकशे दहा बाय सत्तर, एचबी नऊ पॉइंट दोन, ब्लीडिंग नाही");
  assert.equal(f.woman_name, "Sunita Jadhav");
  assert.equal(f.months_pregnant, 7);
  assert.deepEqual([f.bp_systolic, f.bp_diastolic, f.haemoglobin], [110, 70, 9.2]);
});

test("empty and junk transcripts fill nothing", () => {
  const f = parse("hmm okay").fields;
  assert.ok(Object.values(f).every((v) => v === null));
});

// --- Claude path with a mocked fetch (no network, no key) ---
const toolResponse = (input) => ({ ok: true, status: 200, json: async () => ({ content: [{ type: "tool_use", name: "record_visit", input }] }) });

test("claude path: valid tool output is clamped and cross-checked", async () => {
  const input = { woman_name: "Sunita Jadhav", months_pregnant: 7, bp_systolic: 110, bp_diastolic: 70, haemoglobin: 9.2, weight_kg: null, iron_tablets_given: true, bleeding: false, swelling: true, headache_or_blurred_vision: null, baby_movement: "normal", next_visit_date: "2026-12-13", evidence: { bp: "ekshe dahaa by sattar", hb: "nau point don" } };
  const out = await extract(sample(1), { women: seed.women, today: TODAY, apiKey: "test", model: "m", fetchImpl: async () => toolResponse(input) });
  assert.equal(out.mode, "claude");
  assert.equal(out.fields.bp_systolic, 110);
  assert.deepEqual(out.disagreements, []);
});

test("claude path: a plausible wrong BP is flagged by the cross-check", async () => {
  const input = { woman_name: "Meena Shinde", months_pregnant: 8, bp_systolic: 110, bp_diastolic: 100, haemoglobin: 7.1, weight_kg: null, iron_tablets_given: true, bleeding: null, swelling: null, headache_or_blurred_vision: true, baby_movement: null, next_visit_date: null, evidence: { bp: "one fifty by hundred", hb: "saat point ek" } };
  const out = await extract(sample(2), { women: seed.women, today: TODAY, apiKey: "test", model: "m", fetchImpl: async () => toolResponse(input) });
  assert.deepEqual(out.disagreements, ["bp"]);
});

test("claude path: values without evidence are dropped; off-schema values become null", () => {
  const { fields, evidence } = clamp({ bp_systolic: 150, bp_diastolic: 100, haemoglobin: "9", baby_movement: "fast", bleeding: "no", evidence: { hb: "x" } });
  assert.equal(fields.haemoglobin, null);
  assert.equal(fields.baby_movement, null);
  assert.equal(fields.bleeding, null);
  const dropped = enforceEvidence(fields, evidence);
  assert.deepEqual(dropped, ["bp"]);
  assert.equal(fields.bp_systolic, null);
});

test("claude path: failures fall back to the offline parser, never throw", async () => {
  const bad = await extract(sample(2), { women: seed.women, today: TODAY, apiKey: "test", model: "m", fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  assert.equal(bad.mode, "offline-parser");
  assert.equal(bad.fields.bp_systolic, 150);
  const timeout = await extract(sample(2), { women: seed.women, today: TODAY, apiKey: "test", model: "m", timeoutMs: 20, fetchImpl: (_u, o) => new Promise((_r, rej) => o.signal.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))) });
  assert.equal(timeout.mode, "offline-parser");
  assert.match(timeout.note, /timed out/);
});

test("no key: offline parser with a note", async () => {
  const out = await extract(sample(1), { women: seed.women, today: TODAY, apiKey: "", model: "m" });
  assert.equal(out.mode, "offline-parser");
  assert.match(out.note, /not set/);
});

// --- Gemini path with a mocked fetch ---
const geminiResponse = (obj) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const g1 = { woman_name: "Meena Shinde", months_pregnant: 8, bp_systolic: 150, bp_diastolic: 100, haemoglobin: 7.1, weight_kg: null, iron_tablets_given: true, bleeding: null, swelling: null, headache_or_blurred_vision: true, baby_movement: null, next_visit_date: null, evidence: { bp: "one fifty by hundred", hb: "saat point ek" } };

test("gemini path: key goes in the header, schema is sent, values are clamped and cross-checked", async () => {
  let seen;
  const fetchImpl = async (url, o) => { seen = { url, key: o.headers["x-goog-api-key"], body: JSON.parse(o.body) }; return geminiResponse(g1); };
  const out = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "gemini-test", fetchImpl });
  assert.equal(out.mode, "gemini");
  assert.equal(out.fields.bp_systolic, 150);
  assert.deepEqual(out.disagreements, []);
  assert.match(seen.url, /generativelanguage\.googleapis\.com.*gemini-test:generateContent$/);
  assert.equal(seen.key, "gk");
  assert.doesNotMatch(seen.url, /gk/);
  assert.equal(seen.body.generationConfig.responseMimeType, "application/json");
  assert.equal(seen.body.generationConfig.temperature, 0);
  assert.equal(seen.body.generationConfig.thinkingConfig.thinkingBudget, 0);
});

test("gemini path: a plausible wrong BP is caught by the cross-check", async () => {
  const out = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", fetchImpl: async () => geminiResponse({ ...g1, bp_systolic: 110 }) });
  assert.deepEqual(out.disagreements, ["bp"]);
});

test("gemini path: errors, junk and timeouts fall back to the offline parser", async () => {
  const http = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }) });
  assert.equal(http.mode, "offline-parser");
  assert.equal(http.fields.bp_systolic, 150);
  const junk = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "not json" }] } }] }) }) });
  assert.equal(junk.mode, "offline-parser");
  const slow = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", timeoutMs: 20, fetchImpl: (_u, o) => new Promise((_r, rej) => o.signal.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))) });
  assert.equal(slow.mode, "offline-parser");
  assert.match(slow.note, /timed out/);
});

// Regression tests for three failures seen in the live speech-to-text + Gemini run on 2026-11-29.
const DEV2 = "मीना शिंदे आठवा महिना बीपी वन फिफ्टी बाय हंड्रेड एच बी सात पॉईंट एक डोके दुखताय आणि धोंडी येते गोळी दिली पुढच्या आठवड्यात.";
const DEV4 = "रेखा गायकवाड सहावा महिना बीपी सत्तर बाय एकशे दहा एचबी दहा गोली दिल्या.";
const run = (transcript, modelOut) => extract(transcript, { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", fetchImpl: async () => geminiResponse(modelOut) });

test("live regression: a hallucinated 'swelling: true' with no evidence is dropped", async () => {
  const out = await run(DEV2, { ...g1, woman_name: "मीनाशी", swelling: true, baby_movement: "unknown", evidence: { bp: "वन फिफ्टी बाय हंड्रेड", hb: "सात पॉईंट एक", headache: "डोके दुखताय" } });
  assert.equal(out.fields.swelling, null);
  assert.ok(out.dropped.includes("swelling"));
  assert.equal(out.fields.baby_movement, null);
  assert.equal(out.fields.headache_or_blurred_vision, true);
});

test("live regression: model gives no evidence for BP/Hb, so the parser's transcript-backed values are used instead of an empty form", async () => {
  const out = await run(DEV4, { ...g1, woman_name: "रेखा गायकवाड", months_pregnant: 6, bp_systolic: 110, bp_diastolic: 70, haemoglobin: 10, headache_or_blurred_vision: null, evidence: {} });
  assert.deepEqual([out.fields.bp_systolic, out.fields.bp_diastolic, out.fields.haemoglobin], [70, 110, 10]);
  assert.ok(out.dropped.includes("bp"));
  assert.equal(evaluate({ ...out.fields, bleeding: false, baby_movement: "normal", headache_or_blurred_vision: false }).invalid[0].suggestion, "110/70");
});

test("live regression: the woman's name is the seeded Latin name, never the model's Devanagari transliteration", async () => {
  const out = await run(DEV4, { ...g1, woman_name: "रेखा गायकवाड", evidence: { bp: "सत्तर बाय एकशे दहा", hb: "एचबी दहा" } });
  assert.equal(out.fields.woman_name, "Rekha Gaikwad");
});

test("live regression: the model silently swapping 70/110 to 110/70 is undone so the swap prompt still shows", async () => {
  const out = await run(DEV4, { ...g1, woman_name: "रेखा गायकवाड", months_pregnant: 6, bp_systolic: 110, bp_diastolic: 70, haemoglobin: 10, evidence: { bp: "सत्तर बाय एकशे दहा", hb: "एचबी दहा" } });
  assert.deepEqual([out.fields.bp_systolic, out.fields.bp_diastolic], [70, 110]);
  assert.equal(evaluate({ ...out.fields, bleeding: false, baby_movement: "normal", headache_or_blurred_vision: false }).invalid[0].suggestion, "110/70");
});

test("Devanagari: live transcripts for samples 1 and 5 (नो पॉईंट for nine, split एच बी, अनीता)", () => {
  const a = parse("सुनीता जाधव, सात महिने, डीपी एकशे दहा बाय सत्तर, एचपी नो पॉईंट दोन, इफा गोळी दिल्या तीस, पायांना सुजा आहे, ब्लीडिंग नाही, बेबी मुव्हमेंट नॉर्मल, पुढची व्हिजिट दोन आठवड्यांनी.").fields;
  assert.deepEqual([a.woman_name, a.bp_systolic, a.bp_diastolic, a.haemoglobin, a.swelling, a.bleeding, a.baby_movement, a.next_visit_date], ["Sunita Jadhav", 110, 70, 9.2, true, false, "normal", "2026-12-13"]);
  const b = parse("अनीता मोरे, चार महिने डोके दुखताय, बीपी नाही, एच बी नऊ.").fields;
  assert.deepEqual([b.woman_name, b.months_pregnant, b.headache_or_blurred_vision, b.bp_systolic, b.haemoglobin], ["Anita More", 4, true, null, 9]);
});

test("a negation never leaks across a comma in Devanagari: 'headache, BP not taken' keeps headache true", () => {
  assert.equal(parse("अनीता मोरे, डोके दुखताय, बीपी नाही").fields.headache_or_blurred_vision, true);
  assert.equal(parse("अनीता मोरे, ब्लीडिंग नाही, डोके दुखताय").fields.bleeding, false);
  assert.equal(parse("अनीता मोरे, ब्लीडिंग झाले, बीपी नाही").fields.bleeding, true);
});

test("evidence must really appear in the transcript", async () => {
  const out = await run("Lata Kale, BP 120/80", { ...g1, bp_systolic: 150, bp_diastolic: 100, haemoglobin: null, evidence: { bp: "one fifty by hundred" } });
  assert.deepEqual([out.fields.bp_systolic, out.fields.bp_diastolic], [120, 80]);
});

test("gemini is preferred over anthropic when both keys are set", async () => {
  const urls = [];
  const out = await extract(sample(2), { women: seed.women, today: TODAY, geminiKey: "gk", geminiModel: "m", apiKey: "ak", model: "m", fetchImpl: async (u) => { urls.push(u); return geminiResponse(g1); } });
  assert.equal(out.mode, "gemini");
  assert.ok(urls.every((u) => u.includes("googleapis")));
});

test("crossCheck compares BP and Hb only", () => {
  assert.deepEqual(crossCheck({ bp_systolic: 1, bp_diastolic: 2, haemoglobin: 9 }, { bp_systolic: 1, bp_diastolic: 2, haemoglobin: 9 }), []);
  assert.deepEqual(crossCheck({ bp_systolic: 1, bp_diastolic: 2, haemoglobin: 9 }, { bp_systolic: 1, bp_diastolic: 3, haemoglobin: 8 }), ["bp", "hb"]);
});
