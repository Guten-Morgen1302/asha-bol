import { parseTranscript } from "../shared/parse.js";
import { BABY_MOVEMENT } from "../shared/rules.js";
import { ProblemError } from "./problem.js";

const NUM = ["number", "null"];
const BOOL = ["boolean", "null"];

// Strict tool schema for the language model. The model may only call this tool.
export const TOOL = {
  name: "record_visit",
  description: "Record one antenatal home visit from a transcript. Use null for anything not said. Never guess. Negation (for example 'bleeding nahi') means false.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      woman_name: { type: ["string", "null"] },
      months_pregnant: { type: ["integer", "null"] },
      bp_systolic: { type: ["integer", "null"] },
      bp_diastolic: { type: ["integer", "null"] },
      haemoglobin: { type: NUM },
      weight_kg: { type: NUM },
      iron_tablets_given: { type: BOOL },
      bleeding: { type: BOOL },
      swelling: { type: BOOL },
      headache_or_blurred_vision: { type: BOOL },
      baby_movement: { enum: ["normal", "reduced", "none", "unknown", null] },
      next_visit_date: { type: ["string", "null"], description: "YYYY-MM-DD, resolved from today's date" },
      evidence: {
        type: "object",
        description: "The exact words from the transcript for each non-null value, keyed bp, hb, bleeding, swelling, headache, baby_movement, months, weight, next_visit_date.",
        additionalProperties: { type: "string" },
      },
    },
    required: ["woman_name", "months_pregnant", "bp_systolic", "bp_diastolic", "haemoglobin", "weight_kg", "iron_tablets_given", "bleeding", "swelling", "headache_or_blurred_vision", "baby_movement", "next_visit_date", "evidence"],
  },
};

const hasDigitsOrNumberWords = (s) => typeof s === "string" && s.trim().length > 0;

/** Clamp the model's output to the schema. Anything off-schema becomes null. */
export function clamp(raw) {
  const out = {};
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const int = (v) => (Number.isInteger(v) ? v : null);
  const bool = (v) => (typeof v === "boolean" ? v : null);
  out.woman_name = typeof raw.woman_name === "string" ? raw.woman_name.slice(0, 60) : null;
  out.months_pregnant = int(raw.months_pregnant);
  out.bp_systolic = int(raw.bp_systolic);
  out.bp_diastolic = int(raw.bp_diastolic);
  out.haemoglobin = num(raw.haemoglobin);
  out.weight_kg = num(raw.weight_kg);
  out.iron_tablets_given = bool(raw.iron_tablets_given);
  out.bleeding = bool(raw.bleeding);
  out.swelling = bool(raw.swelling);
  out.headache_or_blurred_vision = bool(raw.headache_or_blurred_vision);
  out.baby_movement = BABY_MOVEMENT.includes(raw.baby_movement) ? raw.baby_movement : null;
  out.next_visit_date = typeof raw.next_visit_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.next_visit_date) ? raw.next_visit_date : null;
  const evidence = {};
  if (raw.evidence && typeof raw.evidence === "object") {
    for (const [k, v] of Object.entries(raw.evidence)) if (typeof v === "string") evidence[k] = v.slice(0, 120);
  }
  return { fields: out, evidence };
}

/** Compare model values with the offline parser. Disagreement on BP or Hb forces the distinct question. */
export function crossCheck(modelFields, parserFields) {
  const disagreements = [];
  const same = (a, b) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.001);
  if (!same(modelFields.bp_systolic, parserFields.bp_systolic) || !same(modelFields.bp_diastolic, parserFields.bp_diastolic)) disagreements.push("bp");
  if (!same(modelFields.haemoglobin, parserFields.haemoglobin)) disagreements.push("hb");
  return disagreements;
}

// Which evidence key backs which field. woman_name is matched against the seeded list separately.
const EVIDENCE_KEY = { bp_systolic: "bp", bp_diastolic: "bp", haemoglobin: "hb", bleeding: "bleeding", swelling: "swelling", headache_or_blurred_vision: "headache", baby_movement: "baby_movement", months_pregnant: "months", weight_kg: "weight", next_visit_date: "next_visit_date", iron_tablets_given: "iron" };

const norm = (s) => String(s || "").toLowerCase().replace(/[.,;:!?"'“”()।]/g, " ").replace(/\s+/g, " ").trim();

/** Evidence is valid only if it is non-empty and every word of it appears in the transcript. */
export function evidenceOk(ev, transcript) {
  if (!hasDigitsOrNumberWords(ev)) return false;
  if (transcript === undefined) return true;
  const t = norm(transcript);
  const words = norm(ev).split(" ").filter(Boolean);
  return words.length > 0 && words.every((w) => t.includes(w));
}

/**
 * Every non-null value needs evidence that is really in the transcript, otherwise it is dropped (set to null).
 * Returns the list of dropped fields. Pass the transcript to check the words; without it only presence is checked.
 */
export function enforceEvidence(fields, evidence, transcript) {
  const dropped = [];
  for (const [field, key] of Object.entries(EVIDENCE_KEY)) {
    if (fields[field] === null || fields[field] === undefined) continue;
    if (!evidenceOk(evidence[key], transcript)) {
      fields[field] = null;
      if (!dropped.includes(key)) dropped.push(key);
    }
  }
  return dropped;
}

/** Fill gaps (model null or dropped) from the offline parser, which only returns values it found in the transcript. */
function fillFromParser(fields, evidence, parsed) {
  for (const field of Object.keys(EVIDENCE_KEY)) {
    if (field === "baby_movement" && fields[field] === "unknown") fields[field] = null;
    if (fields[field] === null && parsed.fields[field] !== null && parsed.fields[field] !== undefined) {
      fields[field] = parsed.fields[field];
      const key = EVIDENCE_KEY[field];
      if (parsed.evidence[key]) evidence[key] = parsed.evidence[key];
    }
  }
}

export async function claudeExtract(transcript, { apiKey, model, today, fetchImpl = fetch, timeoutMs = 4000 }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: ctl.signal,
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 800,
        temperature: 0,
        tools: [TOOL],
        tool_choice: { type: "tool", name: TOOL.name },
        messages: [{ role: "user", content: `Today is ${today} (IST). Transcript (Marathi, Hindi and English mixed, Roman script):\n${transcript}` }],
      }),
    });
  } catch (e) {
    throw new ProblemError("EXTRACT_INVALID", e.name === "AbortError" ? `Extraction timed out after ${timeoutMs} ms.` : "Extraction service unreachable.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ProblemError("EXTRACT_INVALID", `Extraction service returned status ${res.status}.`);
  const json = await res.json().catch(() => null);
  const block = json && Array.isArray(json.content) ? json.content.find((c) => c.type === "tool_use" && c.name === TOOL.name) : null;
  if (!block || typeof block.input !== "object") throw new ProblemError("EXTRACT_INVALID", "Extraction returned no tool call.");
  return clamp(block.input);
}

// Gemini uses an OpenAPI-style schema: upper-case types and nullable flags, no additionalProperties.
const G = (type) => ({ type, nullable: true });
export const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    woman_name: G("STRING"), months_pregnant: G("INTEGER"), bp_systolic: G("INTEGER"), bp_diastolic: G("INTEGER"),
    haemoglobin: G("NUMBER"), weight_kg: G("NUMBER"), iron_tablets_given: G("BOOLEAN"), bleeding: G("BOOLEAN"), swelling: G("BOOLEAN"),
    headache_or_blurred_vision: G("BOOLEAN"),
    baby_movement: { type: "STRING", nullable: true, enum: ["normal", "reduced", "none", "unknown"] },
    next_visit_date: G("STRING"),
    evidence: {
      type: "OBJECT",
      description: "Exact words from the transcript for each non-null value.",
      properties: { bp: G("STRING"), hb: G("STRING"), bleeding: G("STRING"), swelling: G("STRING"), headache: G("STRING"), baby_movement: G("STRING"), months: G("STRING"), weight: G("STRING"), next_visit_date: G("STRING"), iron: G("STRING") },
    },
  },
  required: ["woman_name", "months_pregnant", "bp_systolic", "bp_diastolic", "haemoglobin", "weight_kg", "iron_tablets_given", "bleeding", "swelling", "headache_or_blurred_vision", "baby_movement", "next_visit_date", "evidence"],
};

export async function geminiExtract(transcript, { apiKey, model, today, fetchImpl = fetch, timeoutMs = 4000 }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: `${TOOL.description} The transcript may be in Devanagari. In "evidence" copy, character for character, the words from the transcript that each value came from; if a value has no such words in the transcript, return null for it. Do not infer swelling, bleeding or headache that was not said. Today is ${today} (IST); resolve relative dates to YYYY-MM-DD.` }] },
        contents: [{ role: "user", parts: [{ text: `Transcript (Marathi, Hindi and English mixed, Roman script):\n${transcript}` }] }],
        // thinkingBudget 0 turns off the model's reasoning step: extraction is a lookup, and thinking cost about 5 s.
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: GEMINI_SCHEMA, thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
  } catch (e) {
    throw new ProblemError("EXTRACT_INVALID", e.name === "AbortError" ? `Extraction timed out after ${timeoutMs} ms.` : "Extraction service unreachable.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ProblemError("EXTRACT_INVALID", `Extraction service returned status ${res.status}.`);
  const json = await res.json().catch(() => null);
  const text = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts && json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;
  let obj = null;
  try { obj = JSON.parse(text); } catch { /* handled below */ }
  if (!obj || typeof obj !== "object") throw new ProblemError("EXTRACT_INVALID", "Extraction returned no usable JSON.");
  return clamp(obj);
}

/**
 * Extract fields. Provider order: Gemini key, then Anthropic key, otherwise the offline parser.
 * Always cross-checks BP and Hb against the offline parser. Any provider failure falls back to the parser.
 */
export async function extract(transcript, { women, today, apiKey, model, geminiKey, geminiModel, fetchImpl, timeoutMs }) {
  const parsed = parseTranscript(transcript, { women, today });
  const provider = geminiKey ? "gemini" : apiKey ? "claude" : null;
  if (!provider) return { ...parsed, disagreements: [], dropped: [], mode: "offline-parser", note: "GEMINI_API_KEY not set: using the offline parser." };
  try {
    const m = provider === "gemini"
      ? await geminiExtract(transcript, { apiKey: geminiKey, model: geminiModel, today, fetchImpl, timeoutMs })
      : await claudeExtract(transcript, { apiKey, model, today, fetchImpl, timeoutMs });
    const dropped = enforceEvidence(m.fields, m.evidence, transcript);
    fillFromParser(m.fields, m.evidence, parsed);
    // If the model's BP is exactly the swap of what the transcript literally says, the speaker may have swapped the digits.
    // Keep the literal reading so the confirm screen shows "Did you mean ...?" instead of silently fixing it.
    const pf = parsed.fields;
    if (pf.bp_systolic !== null && pf.bp_diastolic !== null && m.fields.bp_systolic === pf.bp_diastolic && m.fields.bp_diastolic === pf.bp_systolic && pf.bp_systolic < pf.bp_diastolic) {
      m.fields.bp_systolic = pf.bp_systolic;
      m.fields.bp_diastolic = pf.bp_diastolic;
    }
    // The name is always the seeded woman the parser matched (Latin script), never the model's transliteration.
    m.fields.woman_name = parsed.fields.woman_name;
    const disagreements = crossCheck(m.fields, parsed.fields);
    return { fields: m.fields, evidence: m.evidence, spoken: parsed.spoken, source: provider, disagreements, dropped, mode: provider };
  } catch (e) {
    if (e instanceof ProblemError) {
      return { ...parsed, disagreements: [], dropped: [], mode: "offline-parser", note: `${e.detail} Fell back to the offline parser.` };
    }
    throw e;
  }
}
