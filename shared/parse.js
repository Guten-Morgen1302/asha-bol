// Offline transcript parser: Roman-script Marathi, Hindi and English number words.
// Works with no API key. Used as the "key not set" extractor, as the cross-check
// against the language model, and as the browser fallback if the server is down.

const UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  ek: 1, don: 2, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paach: 5, paanch: 5, panch: 5,
  saha: 6, sahaa: 6, chhe: 6, che: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, nav: 9,
  daha: 10, dahaa: 10, das: 10, akra: 11, gyarah: 11, bara: 12, barah: 12, tera: 13, terah: 13,
  chauda: 14, chaudah: 14, pandhra: 15, pandrah: 15, sola: 16, solah: 16, satra: 17, satrah: 17, athra: 18, atharah: 18,
  ekonvis: 19, unnis: 19, vees: 20, bees: 20, tees: 30, tis: 30, chalis: 40, chalees: 40,
  pannas: 50, pachas: 50, pachaas: 50, saath: 60, sath: 60, sattar: 70, ashi: 80, assi: 80,
  nabbe: 90, navvad: 90, sau: 100, shambhar: 100, ekshe: 100, ekse: 100, chauvan: 54, pannas_: 50,
};

const ORDINALS = {
  pahila: 1, pahilaa: 1, dusra: 2, dusraa: 2, tisra: 3, tisraa: 3, chauthaa: 4, chautha: 4,
  paachva: 5, pachva: 5, sahavaa: 6, sahava: 6, saatva: 7, saatvaa: 7, aathva: 8, aathvaa: 8, navva: 9, navvaa: 9, dahava: 10,
};

const NEG = new Set(["nahi", "nahin", "nahee", "naahi", "no", "none", "nai", "nako", "nahi."]);
const SEP = new Set(["by", "over", "upon", "bai", "/"]);

// Speech-to-text returns Devanagari with Devanagari digits. Map the words and digits this parser needs onto the Roman forms it already knows.
const DEV_DIGITS = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9" };
const DEV_WORDS = {
  // fields
  "बीपी": "bp", "बी.पी": "bp", "बीपी.": "bp",
  "एचबी": "hb", "एच.बी": "hb", "एचपी": "hb", "हिमोग्लोबिन": "hb", "हिमोग्लोबीन": "hb", "हीमोग्लोबिन": "hb",
  "बाय": "by", "बाई": "by", "पॉइंट": "point", "पॉईंट": "point", "पॉइन्ट": "point", "पॉइंट.": "point",
  "ब्लीडिंग": "bleeding", "रक्तस्त्राव": "bleeding", "रक्तस्राव": "bleeding",
  "नाही": "nahi", "नाहीत": "nahi", "नको": "nahi", "नहीं": "nahi", "नही": "nahi",
  "सूज": "sooj", "सुज": "sooj", "पायाला": "payanna", "पायांना": "payanna", "पायाना": "payanna",
  "डोकेदुखी": "headache", "डोकंदुखी": "headache", "दुखतंय": "dukhtay", "दुखतय": "dukhtay", "दुखते": "dukhtay", "दुखतो": "dukhtay",
  "धूसर": "dhundhi", "धुंधळ": "dhundhi", "धुंधळे": "dhundhi", "धुंदी": "dhundhi", "अंधुक": "dhundhi", "धुरकट": "dhundhi",
  "महिने": "mahine", "महिना": "mahina", "महिन्याची": "mahine", "महिन्यांची": "mahine",
  "आठवडे": "week", "आठवडा": "week", "आठवड्यांनी": "athavadyanni", "आठवड्यात": "athavadyat", "पुढच्या": "pudhchya", "पुढची": "pudhchi",
  "वजन": "vajan", "किलो": "kilo", "हालचाल": "hilchal", "सामान्य": "normal", "नॉर्मल": "normal", "कमी": "kami",
  "गोळी": "goli", "गोळ्या": "goli", "आयएफए": "ifa", "बेबी": "baby", "मूव्हमेंट": "movement", "मुव्हमेंट": "movement", "मूवमेंट": "movement", "मुवमेंट": "movement",
  // variants seen in real speech-to-text output (2026-11-29): BP heard as डीपी, English numbers spelled in Devanagari
  "डीपी": "bp", "बीपि": "bp", "दुखताय": "dukhtay", "दुखतेय": "dukhtay", "धुंडी": "dhundhi", "गोली": "goli", "पॉईंट": "point",
  "वन": "one", "टू": "two", "थ्री": "three", "फोर": "four", "फाईव्ह": "five", "फाइव्ह": "five", "सिक्स": "six", "सेव्हन": "seven", "एट": "eight", "नाईन": "nine", "नाइन": "nine", "टेन": "ten",
  "ट्वेंटी": "twenty", "थर्टी": "thirty", "फोर्टी": "forty", "फिफ्टी": "fifty", "सिक्स्टी": "sixty", "सेव्हन्टी": "seventy", "एटी": "eighty", "नाइंटी": "ninety", "हंड्रेड": "hundred",
  // number words
  "एक": "ek", "दोन": "don", "तीन": "teen", "चार": "char", "पाच": "paanch", "सहा": "saha", "सात": "saat", "आठ": "aath", "नऊ": "nau", "नव": "nau",
  "दहा": "daha", "अकरा": "akra", "बारा": "bara", "तेरा": "tera", "चौदा": "chauda", "पंधरा": "pandhra", "सोळा": "sola", "सतरा": "satra", "अठरा": "athra",
  "वीस": "vees", "तीस": "tees", "चाळीस": "chalis", "पन्नास": "pannas", "साठ": "saath", "सत्तर": "sattar", "ऐंशी": "ashi", "ऐशी": "ashi", "नव्वद": "nabbe",
  "शंभर": "sau", "एकशे": "ekshe", "साडे": "saade", "सव्वा": "sau", "चौऱ्याऐंशी": "ashi",
  "आठवा": "aathva", "सहावा": "sahavaa", "सातवा": "saatva", "नववा": "navva", "पाचवा": "paachva", "चौथा": "chauthaa",
  // names (seed women)
  "अनीता": "anita", "इफा": "ifa", "सुजा": "sooj", "वेट": "weight", "चव्वन": "chauvan", "चौवन": "chauvan", "अभी": "abhi", "महसूस": "mehsoos",
  "सुनीता": "sunita", "सुनिता": "sunita", "मीना": "meena", "मिना": "meena", "कविता": "kavita", "रेखा": "rekha", "अनिता": "anita", "लता": "lata",
  "जाधव": "jadhav", "शिंदे": "shinde", "गावडे": "gawade", "गायकवाड": "gaikwad", "मोरे": "more", "काळे": "kale",
};
const DEV_RE = /[ऀ-ॿ]/;
function fromDevanagari(t) {
  t = t.replace(/[०-९]/g, (c) => DEV_DIGITS[c]);
  t = t.replace(/एच\s+बी/g, "एचबी").replace(/नो\s+(पॉईंट|पॉइंट|पॉइन्ट)/g, "नऊ $1"); // STT splits "Hb" and hears नऊ (nine) as नो
  return t.split(/\s+/).map((w) => {
    // Keep trailing punctuation: a comma must still end the clause so a negation never leaks into the next one.
    const m = w.match(/^(.*?)([,.;:!?।]*)$/);
    const bare = m[1];
    const punct = m[2].replace(/।/g, ".");
    return (DEV_WORDS[bare] || DEV_WORDS[w] || bare) + punct;
  }).join(" ");
}

export function tokenize(text) {
  let t = String(text || "").toLowerCase();
  if (DEV_RE.test(t)) t = fromDevanagari(t);
  t = t.replace(/\bek[\s-]+she\b/g, "ekshe");
  t = t.replace(/[,;:!?()"“”]/g, " , ");
  t = t.replace(/\//g, " / ");
  t = t.replace(/-/g, " ");
  t = t.replace(/\.(?=\s|$)/g, " ");
  return t.split(/\s+/).filter(Boolean);
}

const isNumTok = (w) => /^\d+(\.\d+)?$/.test(w) || Object.prototype.hasOwnProperty.call(UNITS, w) || Object.prototype.hasOwnProperty.call(ORDINALS, w);
const tokVal = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : UNITS[w] ?? ORDINALS[w]);

function takeGroup(tokens, i) {
  const out = [];
  let j = i;
  if (tokens[j] === "saade" || tokens[j] === "sade") {
    out.push(tokens[j]);
    j += 1;
  }
  while (j < tokens.length && isNumTok(tokens[j])) {
    out.push(tokens[j]);
    j += 1;
  }
  return { tokens: out, next: j };
}

/** Convert a group of number words to a number. Handles "ekshe dahaa" (110), "one fifty" (150), "one five zero" (150). */
export function groupValue(group) {
  let g = group.slice();
  let half = 0;
  if (g[0] === "saade" || g[0] === "sade") {
    half = 0.5;
    g = g.slice(1);
  }
  if (!g.length) return null;
  const v = g.map(tokVal);
  if (v.some((x) => x === undefined || Number.isNaN(x))) return null;
  let n;
  if (v.length === 1) n = v[0];
  else if (v.every((x) => Number.isInteger(x) && x >= 0 && x <= 9)) n = Number(v.join(""));
  else if (v[0] === 100) n = 100 + v.slice(1).reduce((a, b) => a + b, 0);
  else if (v[0] === 1 && v[1] >= 10) n = 100 + v.slice(1).reduce((a, b) => a + b, 0);
  else n = v.reduce((a, b) => a + b, 0);
  return n + half;
}

function negNear(tokens, idx, span = 2) {
  for (let k = idx + 1; k <= idx + span && k < tokens.length; k += 1) {
    if (tokens[k] === ",") break;
    if (NEG.has(tokens[k])) return true;
  }
  return false;
}

const findIdx = (tokens, words, from = 0) => {
  for (let i = from; i < tokens.length; i += 1) if (words.includes(tokens[i])) return i;
  return -1;
};

export function istToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Parse a transcript into the visit fields. Every value carries the exact words it came from.
 * opts: { women: [{name}], today: "YYYY-MM-DD" }
 */
export function parseTranscript(text, opts = {}) {
  const tokens = tokenize(text);
  const fields = {
    woman_name: null, months_pregnant: null, bp_systolic: null, bp_diastolic: null, haemoglobin: null, weight_kg: null,
    iron_tablets_given: null, bleeding: null, swelling: null, headache_or_blurred_vision: null, baby_movement: null, next_visit_date: null,
  };
  const evidence = {};
  const spoken = []; // fields the speaker answered explicitly

  // woman name: first segment before a comma, matched against the seeded list
  const women = opts.women || [];
  const firstSeg = tokens.slice(0, tokens.indexOf(",") === -1 ? Math.min(tokens.length, 4) : tokens.indexOf(",")).join(" ");
  for (const w of women) {
    const full = String(w.name).toLowerCase();
    const first = full.split(" ")[0];
    if (firstSeg.includes(full) || firstSeg.split(" ").includes(first)) {
      fields.woman_name = w.name;
      evidence.woman_name = firstSeg;
      break;
    }
  }

  // BP
  const bpI = findIdx(tokens, ["bp", "b.p"]);
  if (bpI !== -1) {
    if (negNear(tokens, bpI, 2) && !isNumTok(tokens[bpI + 1] || "")) {
      evidence.bp = tokens.slice(bpI, bpI + 3).join(" ");
      spoken.push("bp_not_taken");
    } else {
      const g1 = takeGroup(tokens, bpI + 1);
      if (g1.tokens.length && SEP.has(tokens[g1.next])) {
        const g2 = takeGroup(tokens, g1.next + 1);
        const s = groupValue(g1.tokens);
        const d = groupValue(g2.tokens);
        if (s !== null && d !== null) {
          fields.bp_systolic = s;
          fields.bp_diastolic = d;
          evidence.bp = tokens.slice(bpI + 1, g2.next).join(" ");
        }
      }
    }
  }

  // Haemoglobin
  const hbI = findIdx(tokens, ["hb", "haemoglobin", "hemoglobin"]);
  if (hbI !== -1) {
    const g = takeGroup(tokens, hbI + 1);
    if (g.tokens.length) {
      let val = groupValue(g.tokens);
      let end = g.next;
      if (val !== null && tokens[g.next] === "point") {
        const dec = takeGroup(tokens, g.next + 1);
        const digits = dec.tokens.map(tokVal);
        if (digits.length && digits.every((x) => Number.isInteger(x) && x >= 0 && x <= 9)) {
          val = Number(`${val}.${digits.join("")}`);
          end = dec.next;
        }
      }
      if (val !== null) {
        fields.haemoglobin = val;
        evidence.hb = tokens.slice(hbI + 1, end).join(" ");
      }
    }
  }

  // Months
  const mI = findIdx(tokens, ["mahine", "mahina", "mahinyache", "mahinya", "month", "months"]);
  if (mI !== -1) {
    const back = [];
    for (let k = mI - 1; k >= 0 && back.length < 2 && isNumTok(tokens[k]); k -= 1) back.unshift(tokens[k]);
    const v = back.length ? groupValue(back) : null;
    if (v !== null) {
      fields.months_pregnant = v;
      evidence.months = `${back.join(" ")} ${tokens[mI]}`;
    }
  }

  // Weight
  const wI = findIdx(tokens, ["weight", "vajan", "wajan"]);
  if (wI !== -1) {
    const g = takeGroup(tokens, wI + 1);
    const v = g.tokens.length ? groupValue(g.tokens) : null;
    if (v !== null) {
      fields.weight_kg = v;
      evidence.weight = tokens.slice(wI + 1, g.next).join(" ");
    }
  }

  // Bleeding
  const bI = findIdx(tokens, ["bleeding", "bleed", "rakta", "raktasrav"]);
  if (bI !== -1) {
    fields.bleeding = !negNear(tokens, bI, 2);
    evidence.bleeding = tokens.slice(bI, bI + 3).join(" ");
    spoken.push("bleeding");
  }

  // Swelling
  const sI = findIdx(tokens, ["sooj", "soj", "swelling", "sujan", "suj"]);
  if (sI !== -1) {
    fields.swelling = !negNear(tokens, sI, 2);
    evidence.swelling = tokens.slice(Math.max(0, sI - 1), sI + 2).join(" ");
    spoken.push("swelling");
  }

  // Headache / blurred vision
  const hI = findIdx(tokens, ["dukhtay", "dukhtey", "dukh", "headache", "sirdard", "dhundhi", "dhundh", "blurred", "blurry"]);
  if (hI !== -1) {
    fields.headache_or_blurred_vision = !negNear(tokens, hI, 2);
    evidence.headache = tokens.slice(Math.max(0, hI - 1), hI + 3).join(" ");
    spoken.push("headache");
  }

  // Baby movement
  const mvI = findIdx(tokens, ["movement", "hilchal", "halchal"]);
  if (mvI !== -1) {
    const win = [];
    for (let k = mvI + 1; k < tokens.length && tokens[k] !== "," && win.length < 6; k += 1) win.push(tokens[k]);
    if (win.some((w) => ["normal", "theek", "chhan", "changli"].includes(w))) fields.baby_movement = "normal";
    else if (win.some((w) => ["reduced", "kami", "kam", "less", "kamit"].includes(w))) fields.baby_movement = "reduced";
    else if (win.some((w) => NEG.has(w))) fields.baby_movement = "none";
    if (fields.baby_movement) {
      evidence.baby_movement = tokens.slice(mvI - 1 >= 0 ? mvI - 1 : mvI, mvI + 1 + win.length).join(" ");
      spoken.push("baby_movement");
    }
  }

  // Iron tablets
  const iI = findIdx(tokens, ["goli", "ifa", "tablet", "tablets"]);
  if (iI !== -1) {
    fields.iron_tablets_given = !negNear(tokens, iI, 2);
    evidence.iron = tokens.slice(iI, iI + 3).join(" ");
  }

  // Next visit: "don athavadyanni" = in 2 weeks, "pudhchya athavadyat" = next week
  const today = opts.today || istToday();
  const wkI = findIdx(tokens, ["athavadyanni", "athavadyat", "athavda", "athvadyanni", "hafte", "hafta", "week", "weeks"]);
  if (wkI !== -1) {
    const back = [];
    for (let k = wkI - 1; k >= 0 && back.length < 2 && isNumTok(tokens[k]); k -= 1) back.unshift(tokens[k]);
    const n = back.length ? groupValue(back) : tokens[wkI - 1] === "pudhchya" || tokens[wkI - 1] === "next" ? 1 : null;
    if (n !== null && Number.isFinite(n)) {
      fields.next_visit_date = addDays(today, 7 * n);
      evidence.next_visit_date = `${back.join(" ") || tokens[wkI - 1]} ${tokens[wkI]}`;
    }
  }

  return { fields, evidence, spoken, source: "offline-parser" };
}
