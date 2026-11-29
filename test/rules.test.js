import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, validateRecord, readbackText, readbackSpeech } from "../shared/rules.js";

const base = { woman_name: "Test", months_pregnant: 6, bp_systolic: null, bp_diastolic: null, haemoglobin: null, weight_kg: null, iron_tablets_given: null, bleeding: false, swelling: null, headache_or_blurred_vision: false, baby_movement: "normal", next_visit_date: null };
const codes = (r) => evaluate({ ...base, ...r }).flags.map((f) => f.code).sort();
const has = (r, code) => codes(r).includes(code);

// The 28-case table. 24 original boundary cases plus 4 added by the eng review.
const CASES = [
  // BP (7)
  ["BP 139/89 no flag", { bp_systolic: 139, bp_diastolic: 89 }, (r) => assert.ok(!has(r, "HIGH_BP"))],
  ["BP 140/89 high", { bp_systolic: 140, bp_diastolic: 89 }, (r) => assert.ok(has(r, "HIGH_BP"))],
  ["BP 139/90 high", { bp_systolic: 139, bp_diastolic: 90 }, (r) => assert.ok(has(r, "HIGH_BP"))],
  ["BP 140/90 high", { bp_systolic: 140, bp_diastolic: 90 }, (r) => assert.ok(has(r, "HIGH_BP"))],
  ["BP 120/80 no flag", { bp_systolic: 120, bp_diastolic: 80 }, (r) => assert.deepEqual(codes(r), [])],
  ["BP 150/100 high", { bp_systolic: 150, bp_diastolic: 100 }, (r) => assert.ok(has(r, "HIGH_BP"))],
  ["BP 70/110 invalid with swap suggestion", { bp_systolic: 70, bp_diastolic: 110 }, (r) => {
    const e = evaluate({ ...base, ...r });
    assert.equal(e.invalid[0].code, "BP_RANGE");
    assert.equal(e.invalid[0].suggestion, "110/70");
    assert.ok(!has(r, "HIGH_BP"));
  }],
  // Hb (6)
  ["Hb 6.9 severe", { haemoglobin: 6.9 }, (r) => assert.ok(has(r, "SEVERE_ANAEMIA"))],
  ["Hb 7.0 not severe, amber", { haemoglobin: 7.0 }, (r) => { assert.ok(!has(r, "SEVERE_ANAEMIA")); assert.ok(has(r, "ANAEMIA_ADVICE")); }],
  ["Hb 7.1 amber", { haemoglobin: 7.1 }, (r) => assert.ok(has(r, "ANAEMIA_ADVICE"))],
  ["Hb 10.9 amber", { haemoglobin: 10.9 }, (r) => assert.ok(has(r, "ANAEMIA_ADVICE"))],
  ["Hb 11.0 no flag", { haemoglobin: 11.0 }, (r) => assert.deepEqual(codes(r), [])],
  ["Hb 2.9 invalid", { haemoglobin: 2.9 }, (r) => assert.equal(evaluate({ ...base, ...r }).invalid[0].code, "HB_RANGE")],
  // bleeding (3)
  ["bleeding yes", { bleeding: true }, (r) => assert.ok(has(r, "BLEEDING"))],
  ["bleeding no", { bleeding: false }, (r) => assert.ok(!has(r, "BLEEDING"))],
  ["bleeding missing: no flag but listed as missing", { bleeding: null }, (r) => { assert.ok(!has(r, "BLEEDING")); assert.ok(evaluate({ ...base, ...r }).missing.includes("bleeding")); }],
  // baby movement (4)
  ["movement reduced", { baby_movement: "reduced" }, (r) => assert.ok(has(r, "REDUCED_MOVEMENT"))],
  ["movement none", { baby_movement: "none" }, (r) => assert.ok(has(r, "REDUCED_MOVEMENT"))],
  ["movement normal", { baby_movement: "normal" }, (r) => assert.ok(!has(r, "REDUCED_MOVEMENT"))],
  ["movement unknown: no flag but missing", { baby_movement: "unknown" }, (r) => { assert.ok(!has(r, "REDUCED_MOVEMENT")); assert.ok(evaluate({ ...base, ...r }).missing.includes("baby_movement")); }],
  // headache x BP (4)
  ["headache yes + BP 150/100: pre-eclampsia", { headache_or_blurred_vision: true, bp_systolic: 150, bp_diastolic: 100 }, (r) => { assert.ok(has(r, "POSSIBLE_PRE_ECLAMPSIA")); assert.ok(has(r, "HIGH_BP")); }],
  ["headache yes + BP missing: refer and ask", { headache_or_blurred_vision: true }, (r) => { assert.ok(has(r, "HEADACHE_BP_UNKNOWN")); assert.equal(evaluate({ ...base, ...r }).askBp, true); }],
  ["headache yes + BP 110/70: amber only", { headache_or_blurred_vision: true, bp_systolic: 110, bp_diastolic: 70 }, (r) => { assert.deepEqual(codes(r), ["HEADACHE_RECHECK"]); }],
  ["headache no + BP 150/100: high BP only", { headache_or_blurred_vision: false, bp_systolic: 150, bp_diastolic: 100 }, (r) => assert.deepEqual(codes(r), ["HIGH_BP"])],
  // added by eng review (4)
  ["swelling yes + BP 150/100: pre-eclampsia", { swelling: true, bp_systolic: 150, bp_diastolic: 100 }, (r) => assert.ok(has(r, "POSSIBLE_PRE_ECLAMPSIA"))],
  ["swelling yes alone: amber note only", { swelling: true }, (r) => assert.deepEqual(codes(r), ["SWELLING_NOTED"])],
  ["BP 135/88 near threshold: strict question, no flag", { bp_systolic: 135, bp_diastolic: 88 }, (r) => { const e = evaluate({ ...base, ...r }); assert.equal(e.strict.bp, true); assert.deepEqual(e.flags, []); }],
  ["Hb 7.2 near threshold: strict question", { haemoglobin: 7.2 }, (r) => assert.equal(evaluate({ ...base, ...r }).strict.hb, true)],
];

test("rule table has 28 cases", () => assert.equal(CASES.length, 28));
for (const [name, rec, check] of CASES) test(`rules: ${name}`, () => check(rec));

test("a missing value never triggers a flag by itself", () => {
  assert.deepEqual(evaluate({ ...base, bleeding: null, baby_movement: null, headache_or_blurred_vision: null }).flags, []);
});

test("read-back is required whenever BP or Hb is present, and strict for danger values", () => {
  const e = evaluate({ ...base, bp_systolic: 150, bp_diastolic: 100, haemoglobin: 6.5 });
  assert.deepEqual(e.readback, { bp: true, hb: true });
  assert.deepEqual(e.strict, { bp: true, hb: true });
});

test("read-back text covers only BP and Hb digits, never danger signs", () => {
  const t = readbackText({ ...base, bp_systolic: 150, bp_diastolic: 100, haemoglobin: 9.2, bleeding: true }, "en");
  assert.match(t, /BP one five zero over one zero zero/);
  assert.match(t, /Hb nine point two/);
  assert.doesNotMatch(t, /bleed/i);
  assert.equal(readbackText(base, "en"), "");
});

test("readbackSpeech: digits in words, BP and Hb only, English and Marathi, empty when nothing to say", () => {
  const r = { ...base, bp_systolic: 150, bp_diastolic: 100, haemoglobin: 7.1, bleeding: true, headache_or_blurred_vision: true };
  assert.equal(readbackSpeech(r, "en"), "B P one five zero over one zero zero. H B seven point one. Correct?");
  assert.equal(readbackSpeech(r, "mr"), "बी पी एक पाच शून्य बाय एक शून्य शून्य. एच बी सात पॉइंट एक. बरोबर आहे का?");
  assert.doesNotMatch(readbackSpeech(r, "en"), /bleed|headache|refer/i);
  assert.equal(readbackSpeech({ ...base, haemoglobin: 9 }, "en"), "H B nine. Correct?");
  assert.equal(readbackSpeech(base, "en"), "");
});

test("validateRecord rejects wrong types and long names", () => {
  assert.ok(validateRecord({ ...base, woman_name: "x".repeat(61) }).length > 0);
  assert.ok(validateRecord({ ...base, bp_systolic: "150" }).length > 0);
  assert.ok(validateRecord({ ...base, baby_movement: "fast" }).length > 0);
  assert.equal(validateRecord(base).length, 0);
});
