// Records the real app in a phone-sized browser, driven by script. No edits: raw .webm per scene -> clips are cut later by cut_clips.sh.
// Mic scenes feed a stand-in voice (speaker.py, Gemini TTS) into Chrome's fake microphone, so the REAL mic path runs:
// MediaRecorder -> POST /api/stt -> transcript -> extraction. Only the sound source is synthetic, and the video says so.
//   node record.mjs            -> record/raw/*.webm   (server must run on BASE, see README)
import { chromium } from "file:///C:/Users/harsh/.claude/skills/gstack/node_modules/playwright-core/index.mjs";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || "http://127.0.0.1:3100";
const RAW = join(HERE, "raw");
rmSync(RAW, { recursive: true, force: true }); mkdirSync(RAW, { recursive: true });
const Z = 2; // CSS zoom: 390x844 layout rendered at 780x1688 so the text is crisp in the final 1080p video
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const TAP = `
  addEventListener("pointerdown", (e) => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;z-index:99999;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:4px solid #ffb703;background:rgba(255,183,3,.25);transition:all .5s ease-out;left:" + e.clientX + "px;top:" + e.clientY + "px";
    document.body.appendChild(d);
    requestAnimationFrame(() => { d.style.transform = "scale(1.8)"; d.style.opacity = "0"; });
    setTimeout(() => d.remove(), 600);
  }, true);
  addEventListener("DOMContentLoaded", () => { document.documentElement.style.zoom = "${Z}"; });
`;

async function session(name, wav, run) {
  const args = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"];
  if (wav) args.push(`--use-file-for-fake-audio-capture=${join(HERE, "audio", wav)}`);
  const browser = await chromium.launch({ args });
  const ctx = await browser.newContext({ viewport: { width: 390 * Z, height: 844 * Z }, recordVideo: { dir: RAW, size: { width: 390 * Z, height: 844 * Z } }, locale: "mr-IN", permissions: ["microphone"] });
  await ctx.addInitScript(TAP);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(name, "PAGE ERROR", e.message));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle" });
  await wait(1500);
  await run(page);
  await wait(800);
  const v = page.video();
  await ctx.close();
  renameSync(await v.path(), join(RAW, `${name}.webm`));
  await browser.close();
  console.log("recorded", name);
}

const answerSafety = async (page) => {
  for (let i = 0; i < 3; i++) {
    const open = page.locator("#safety .safety:not(.ok)").first();
    if (!(await open.count())) break;
    await open.scrollIntoViewIfNeeded(); await wait(500);
    await open.locator(".opts button").first().click(); await wait(900);
  }
};
const micFlow = async (page, woman, speakMs) => {
  await page.locator("#women .card", { hasText: woman }).click(); await wait(1200);
  await page.locator("#mic").click();                 // real mic path starts
  await wait(speakMs);                                 // the stand-in voice speaks
  await page.locator("#mic").click();                 // stop -> /api/stt (Gemini) -> extraction
  try { await page.waitForSelector("#screen-confirm:not([hidden])", { timeout: 25000 }); }
  catch (e) { console.log("STATUS:", await page.locator("#status").textContent(), "| mic:", await page.locator("#micLabel").textContent()); throw e; }
  await wait(3500);
  await page.locator("#speak").click(); await wait(3500);
  await page.locator("#confirmRB").click(); await wait(2200);
  await answerSafety(page);
  await page.locator("#save").scrollIntoViewIfNeeded(); await wait(1000);
  await page.locator("#save").click();
  await page.waitForSelector("#screen-result:not([hidden])", { timeout: 10000 });
  await wait(5000);
};

const only = process.env.ONLY;
const run = (n, ...a) => (!only || only === n ? session(n, ...a) : null);
await run("01_mic_normal", "mic_sunita.wav", (p) => micFlow(p, "Sunita", 9000));
await run("02_mic_danger", "mic_meena.wav", (p) => micFlow(p, "Meena", 10000));
await run("03_typed_lang", null, async (p) => {
  await p.locator("#langBtn").click(); await wait(1800);
  await p.locator("#langBtn").click(); await wait(1500);
  await p.locator("details.typed summary").click(); await wait(800);
  await p.locator("#typed").fill("Kavita Gawade, saatva mahina, BP one thirty by ninety, Hb ten point five, bleeding nahi");
  await wait(1500);
  await p.locator("#typedGo").click();
  await p.waitForSelector("#screen-confirm:not([hidden])", { timeout: 15000 });
  await wait(4000);
});
await run("04_rules", null, async (p) => {
  await p.locator("#samples button").nth(1).click();
  await p.waitForSelector("#screen-confirm:not([hidden])", { timeout: 15000 });
  await wait(3000);
  await p.locator("#f_sys").scrollIntoViewIfNeeded(); await wait(600);
  await p.locator("#f_sys").fill("300"); await p.keyboard.press("Tab"); await wait(2500);
  await p.locator("#save").scrollIntoViewIfNeeded(); await wait(3000);
});
await run("05_anm", null, async (p) => {
  await p.goto(BASE + "/anm", { waitUntil: "networkidle" });
  await wait(6000);
});
console.log(readdirSync(RAW).join(", "));
