// Shared safety rules for ASHA Bol. Pure functions, no I/O.
// Imported by the server (validation + flag recompute) and by the browser (preview).
// All thresholds are in THRESHOLDS and are PENDING CLINICAL REVIEW. Demo only.

export const THRESHOLDS_VERSION = "2026-11-29-demo";

export const THRESHOLDS = {
  bp: { sysMin: 70, sysMax: 250, diaMin: 40, diaMax: 150, sysDanger: 140, diaDanger: 90, sysNear: [130, 139], diaNear: [85, 89] },
  hb: { min: 3, max: 18, danger: 7, near: [6.5, 7.5], amberMax: 10.9 },
  months: { min: 1, max: 9 },
  weight: { min: 30, max: 120 },
};

export const BABY_MOVEMENT = ["normal", "reduced", "none", "unknown"];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Evaluate one visit record. Returns flags, invalid fields, missing fields and read-back needs. */
export function evaluate(r) {
  const T = THRESHOLDS;
  const flags = [];
  const invalid = [];
  const missing = [];

  const hasSys = isNum(r.bp_systolic);
  const hasDia = isNum(r.bp_diastolic);
  const hasBp = hasSys && hasDia;
  let bpValid = false;
  let bpHigh = false;
  let bpNear = false;
  if (hasBp) {
    const s = r.bp_systolic;
    const d = r.bp_diastolic;
    if (s < T.bp.sysMin || s > T.bp.sysMax || d < T.bp.diaMin || d > T.bp.diaMax || s <= d) {
      const swapped = d >= T.bp.sysMin && d <= T.bp.sysMax && s >= T.bp.diaMin && s <= T.bp.diaMax && d > s;
      invalid.push({ field: "bp", code: "BP_RANGE", value: `${s}/${d}`, range: "70-250 over 40-150, systolic above diastolic", suggestion: swapped ? `${d}/${s}` : null });
    } else {
      bpValid = true;
      bpHigh = s >= T.bp.sysDanger || d >= T.bp.diaDanger;
      bpNear = !bpHigh && ((s >= T.bp.sysNear[0] && s <= T.bp.sysNear[1]) || (d >= T.bp.diaNear[0] && d <= T.bp.diaNear[1]));
    }
  } else if (hasSys || hasDia) {
    invalid.push({ field: "bp", code: "BP_INCOMPLETE", value: `${r.bp_systolic ?? "?"}/${r.bp_diastolic ?? "?"}`, range: "both numbers", suggestion: null });
  } else {
    missing.push("bp");
  }

  let hbValid = false;
  let hbSevere = false;
  let hbNear = false;
  if (isNum(r.haemoglobin)) {
    const h = r.haemoglobin;
    if (h < T.hb.min || h > T.hb.max) {
      invalid.push({ field: "hb", code: "HB_RANGE", value: String(h), range: `${T.hb.min}-${T.hb.max}`, suggestion: null });
    } else {
      hbValid = true;
      hbSevere = h < T.hb.danger;
      hbNear = h >= T.hb.near[0] && h <= T.hb.near[1];
    }
  } else {
    missing.push("hb");
  }

  if (isNum(r.months_pregnant) && (r.months_pregnant < T.months.min || r.months_pregnant > T.months.max)) {
    invalid.push({ field: "months", code: "MONTHS_RANGE", value: String(r.months_pregnant), range: `${T.months.min}-${T.months.max}`, suggestion: null });
  }
  if (isNum(r.weight_kg) && (r.weight_kg < T.weight.min || r.weight_kg > T.weight.max)) {
    invalid.push({ field: "weight", code: "WEIGHT_RANGE", value: String(r.weight_kg), range: `${T.weight.min}-${T.weight.max}`, suggestion: null });
  }

  if (bpValid && bpHigh) flags.push({ code: "HIGH_BP", level: "refer", reason: `BP ${r.bp_systolic}/${r.bp_diastolic} is 140/90 or above. Recheck and refer today.` });
  if (hbValid && hbSevere) flags.push({ code: "SEVERE_ANAEMIA", level: "refer", reason: `Haemoglobin ${r.haemoglobin} is below 7. Refer today.` });
  if (hbValid && !hbSevere && r.haemoglobin <= T.hb.amberMax) flags.push({ code: "ANAEMIA_ADVICE", level: "amber", reason: `Haemoglobin ${r.haemoglobin} is low. Give advice and iron tablets.` });
  if (r.bleeding === true) flags.push({ code: "BLEEDING", level: "refer", reason: "Bleeding reported. Refer today." });
  if (r.baby_movement === "reduced" || r.baby_movement === "none") flags.push({ code: "REDUCED_MOVEMENT", level: "refer", reason: "Baby movement is reduced or absent. Refer today." });

  let askBp = false;
  const preEclampsia = bpValid && bpHigh && (r.headache_or_blurred_vision === true || r.swelling === true);
  if (preEclampsia) {
    flags.push({ code: "POSSIBLE_PRE_ECLAMPSIA", level: "refer", reason: "High BP with headache, blurred vision or swelling. Possible pre-eclampsia. Refer today." });
  } else if (r.headache_or_blurred_vision === true) {
    if (!bpValid) {
      askBp = true;
      flags.push({ code: "HEADACHE_BP_UNKNOWN", level: "refer", reason: "Headache or blurred vision and BP unknown. Refer today." });
    } else {
      flags.push({ code: "HEADACHE_RECHECK", level: "amber", reason: "Headache with BP below 140/90. Recheck in 24 hours." });
    }
  }
  if (r.swelling === true && !preEclampsia) flags.push({ code: "SWELLING_NOTED", level: "amber", reason: "Swelling noted. Recheck at the next visit." });

  if (r.bleeding !== true && r.bleeding !== false) missing.push("bleeding");
  if (!["normal", "reduced", "none"].includes(r.baby_movement)) missing.push("baby_movement");
  if (r.headache_or_blurred_vision !== true && r.headache_or_blurred_vision !== false) missing.push("headache");

  return {
    flags,
    invalid,
    missing,
    askBp,
    // Read-back is mandatory for any BP or Hb value present. "strict" values get the distinct question twice.
    readback: { bp: hasBp, hb: isNum(r.haemoglobin) },
    strict: { bp: bpValid && (bpHigh || bpNear), hb: hbValid && (hbSevere || hbNear) },
  };
}

/** Fields the server insists on before saving. Returns a list of problems. */
export function validateRecord(r) {
  const errors = [];
  const str = (v, max) => typeof v === "string" && v.trim().length >= 1 && v.length <= max;
  if (!str(r.woman_name, 60)) errors.push({ field: "woman_name", message: "woman_name must be 1 to 60 characters" });
  const numOrNull = (v, name, intOnly) => {
    if (v === null || v === undefined) return;
    if (!isNum(v) || (intOnly && !Number.isInteger(v))) errors.push({ field: name, message: `${name} must be a number or null` });
  };
  numOrNull(r.months_pregnant, "months_pregnant", true);
  numOrNull(r.bp_systolic, "bp_systolic", true);
  numOrNull(r.bp_diastolic, "bp_diastolic", true);
  numOrNull(r.haemoglobin, "haemoglobin", false);
  numOrNull(r.weight_kg, "weight_kg", false);
  for (const k of ["iron_tablets_given", "swelling", "bleeding", "headache_or_blurred_vision"]) {
    if (r[k] !== null && r[k] !== undefined && typeof r[k] !== "boolean") errors.push({ field: k, message: `${k} must be true, false or null` });
  }
  if (r.baby_movement !== null && r.baby_movement !== undefined && !BABY_MOVEMENT.includes(r.baby_movement)) errors.push({ field: "baby_movement", message: "baby_movement must be normal, reduced, none or unknown" });
  if (r.next_visit_date !== null && r.next_visit_date !== undefined && !(typeof r.next_visit_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.next_visit_date))) errors.push({ field: "next_visit_date", message: "next_visit_date must be YYYY-MM-DD or null" });
  return errors;
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const DEV = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];

function digitWords(n, map) {
  return String(n).split("").map((c) => (c === "." ? (map === DEV ? "पूर्णांक" : "point") : map[Number(c)])).join(" ");
}

const MR_WORDS = ["शून्य", "एक", "दोन", "तीन", "चार", "पाच", "सहा", "सात", "आठ", "नऊ"];

function speechDigits(n, words, pointWord) {
  return String(n).split("").map((c) => (c === "." ? pointWord : words[Number(c)])).join(" ");
}

/**
 * Text sent to a text-to-speech engine: BP and Hb digits only, one digit at a time, in words.
 * It is built from numbers, never from free text, so danger signs can never be spoken.
 */
export function readbackSpeech(r, lang = "en") {
  const mr = lang === "mr";
  const words = mr ? MR_WORDS : WORDS;
  const point = mr ? "पॉइंट" : "point";
  const parts = [];
  if (isNum(r.bp_systolic) && isNum(r.bp_diastolic)) {
    parts.push(mr ? `बी पी ${speechDigits(r.bp_systolic, words, point)} बाय ${speechDigits(r.bp_diastolic, words, point)}` : `B P ${speechDigits(r.bp_systolic, words, point)} over ${speechDigits(r.bp_diastolic, words, point)}`);
  }
  if (isNum(r.haemoglobin)) parts.push(mr ? `एच बी ${speechDigits(r.haemoglobin, words, point)}` : `H B ${speechDigits(r.haemoglobin, words, point)}`);
  if (!parts.length) return "";
  return parts.join(". ") + (mr ? ". बरोबर आहे का?" : ". Correct?");
}

/** Digit-by-digit read-back text. Only BP and Hb. Never danger signs. */
export function readbackText(r, lang = "en") {
  const map = lang === "mr" ? DEV : WORDS;
  const parts = [];
  if (isNum(r.bp_systolic) && isNum(r.bp_diastolic)) {
    parts.push(lang === "mr" ? `बी पी ${digitWords(r.bp_systolic, map)} बाय ${digitWords(r.bp_diastolic, map)}` : `BP ${digitWords(r.bp_systolic, map)} over ${digitWords(r.bp_diastolic, map)}`);
  }
  if (isNum(r.haemoglobin)) {
    parts.push(lang === "mr" ? `एच बी ${digitWords(r.haemoglobin, map)}` : `Hb ${digitWords(r.haemoglobin, map)}`);
  }
  if (!parts.length) return "";
  return parts.join(". ") + (lang === "mr" ? ". बरोबर आहे का?" : ". Correct?");
}
