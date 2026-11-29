<p align="center">
  <img src="docs/media/hero.png" alt="ASHA Bol: Bolo. Pakka." width="720">
</p>

<h1 align="center">ASHA Bol</h1>

<p align="center"><b>A voice-first record of every antenatal home visit, for India's village health workers.</b><br>
Speak one sentence in Marathi, Hindi or English. Get a checked visit record, a mandatory BP/Hb read-back, and danger flags from fixed rules.</p>

<p align="center">
  <img alt="tests" src="https://img.shields.io/badge/tests-92%20passing-34d399">
  <img alt="docker" src="https://img.shields.io/badge/docker%20compose%20up-no%20keys%20needed-0b5d4b">
  <img alt="node" src="https://img.shields.io/badge/node-20%2B%20%7C%20zero%20dependencies-444">
  <img alt="languages" src="https://img.shields.io/badge/voice-Marathi%20%C2%B7%20Hindi%20%C2%B7%20English-b26a00">
</p>

<p align="center">
  <img src="docs/media/demo.gif" alt="Demo: speak, read-back, confirm" width="320">
</p>

<p align="center"><a href="https://youtu.be/F58I8FHgN0E"><b>Watch the 2-minute demo on YouTube</b></a> &nbsp;·&nbsp; <a href="https://asha-bol.vercel.app"><b>Try the live demo</b></a></p>

> **Demo with fictional data only. Not medical advice.** Danger thresholds are demo values pending clinical review.
> Built for the Scaler x Wispr Flow "India Runs on Voice" hackathon, Round 2.

---

## Run it (no keys, no `.env`)

```bash
git clone https://github.com/Guten-Morgen1302/asha-bol.git
cd asha-bol
docker compose up --build
```

Open **http://localhost:3000**. The app starts with **no `.env` file and no API keys**. Every key is optional. A feature that needs a key shows a
"key not set" message and falls back, so the main screen always works.

| Page | What it is |
|---|---|
| `/` | The ASHA's screen (Marathi by default, English toggle) |
| `/anm` | Nurse list: read-only, flagged women first, no login |
| `/api/health` | Which keys are set and which voice provider is active |

The live demo (`api/index.js` + `vercel.json`) runs the same server as a Vercel function with no keys; its saved records live in temporary storage and reset. No Docker? `node server.js` (Node 20 or newer, nothing to install). Tests: `npm test`. Zero-key container smoke test: `bash scripts/smoke.sh`. Clear demo data: `npm run reset`.

## The problem

An ASHA visits a pregnant woman at home, checks blood pressure and haemoglobin, asks about bleeding, baby movement and headache, then fills a register by hand.
Her hands are busy and the light is poor. A danger sign becomes one more line on paper. A mis-heard digit changes the decision: **110/70 or 170/110, one word apart.**

About 10.47 lakh ASHAs work in India, and about 2.3 to 2.5 crore births happen each year.

## What it does

<table>
  <tr>
    <td align="center"><img src="docs/media/home.png" width="190"><br><sub><b>1. Pick the woman, tap the mic</b></sub></td>
    <td align="center"><img src="docs/media/confirm.png" width="190"><br><sub><b>2. One sentence fills the record</b></sub></td>
    <td align="center"><img src="docs/media/safety.png" width="190"><br><sub><b>3. Confirm BP/Hb, answer safety questions</b></sub></td>
    <td align="center"><img src="docs/media/saved.png" width="190"><br><sub><b>4. Saved, with a flag from fixed rules</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/refer.png" width="190"><br><sub><b>Risky visit: "Refer today", on screen only</b></sub></td>
    <td align="center"><img src="docs/media/locked.png" width="190"><br><sub><b>Wrong number: Save stays locked and says why</b></sub></td>
    <td align="center"><img src="docs/media/nurse.png" width="190"><br><sub><b>Nurse list: danger first</b></sub></td>
    <td></td>
  </tr>
</table>

Example sentence: *"Sunita Jadhav, saat mahine, BP ekshe dahaa by sattar, Hb nau point don, bleeding nahi."*

## Try it in 60 seconds (no microphone needed)

1. Open `/`. Tap the sample chip **2. Meena**. The confirm screen fills in: BP 150/100, Hb 7.1, headache.
2. The app reads back the BP and Hb digits ("BP one five zero over one zero zero"). Tap **Correct** (बरोबर आहे).
3. Answer each safety question (bleeding, baby movement, headache). None of them defaults to "normal".
4. **Save** (जतन करा) unlocks. A red card shows "Refer today" with the reason, on screen only.
5. Open the **Nurse list** (`/anm`): Meena is at the top with her flags.

Other chips: **3** (Hindi, bleeding, no baby movement, BP not taken), **4** (digits swapped, "Did you mean 110/70?"), **5** (headache with no BP: asks "BP kiti?", then flags refer today), **1** (normal visit with swelling).

**With the mic:** tap the big mic, speak, tap again. Without any voice key the app uses Chrome's own speech recognition if available. With `GEMINI_API_KEY` set it records audio and transcribes it with Gemini (free tier).

## How the safety loop works

```mermaid
flowchart LR
  V[Voice or typed text] --> S[Speech to text]
  S --> E[Extraction: Gemini or offline parser]
  E --> C{Evidence check and BP/Hb cross-check}
  C --> R[Read-back of BP and Hb, digit by digit]
  R --> Q[Bleeding, baby movement, headache: explicit answers]
  Q --> F[Fixed rules raise flags, server recomputes]
  F --> N[Saved. Nurse list, flagged first]
```

1. **Speech becomes text:** Sarvam or ElevenLabs if a key is set, otherwise Gemini speech-to-text, otherwise the browser's recognition, a sample chip or typing.
2. **Extraction fills 12 stored columns.** Every BP and Hb value must carry the exact words it came from. If a language model is used, its BP and Hb are cross-checked against the offline parser, and any disagreement forces the digit question again. The woman's name always comes from the village list.
3. **Read-back is mandatory** for any BP or Hb value: Save stays locked until it is confirmed. Danger-level or near-threshold values are read twice.
4. **Bleeding, baby movement and headache never default to normal:** each needs an explicit answer (spoken or tapped).
5. **Fixed rules** in `shared/rules.js` raise flags. The server recomputes flags on save and ignores any flags the client sends. No model decides a flag.
6. **Danger signs are shown on screen only.** The phone never speaks them aloud (relatives are in the room).

Headache or blurred vision with no BP: ask once ("BP kiti?"); if there is still no BP, flag "refer today". Headache or swelling with BP at or above 140/90 gives "possible pre-eclampsia".

## Voice and keys (all optional)

Copy `.env.example` to `.env` to enable any of these. With none set, everything still starts.

| Variable | What it does if set | If not set |
|---|---|---|
| `GEMINI_API_KEY` | Extraction with a strict JSON schema, and **free speech-to-text** (audio in, transcript out). `GEMINI_MODEL` defaults to `gemini-2.5-flash` | Offline parser; browser speech recognition |
| `SARVAM_API_KEY` | Preferred voice provider: Marathi speech-to-text (`saaras:v3`) and the spoken read-back (`bulbul:v3`). `SARVAM_VOICE`, `SARVAM_TTS_MODEL`, `SARVAM_STT_MODEL`, `SARVAM_STT_LANG` tune it | Next provider |
| `ELEVENLABS_API_KEY` | Speech-to-text (Scribe) and spoken read-back. `ELEVENLABS_VOICE_ID`, `ELEVENLABS_TTS_MODEL`, `ELEVENLABS_STT_MODEL`, `ELEVENLABS_STT_LANG` tune it | Next provider |
| `VOICE_PROVIDER` | Force `sarvam` or `elevenlabs` when both keys are set | Sarvam first, then ElevenLabs |
| `VOICE_ENABLED=0` | Turns off the spoken read-back (the browser voice is used) | On |
| `DEMO_PASSCODE` | Requires header `x-demo-passcode` on save and paid routes | Open demo |
| `DAILY_PAID_CALL_CAP`, `RATE_LIMIT_PER_MIN` | Cost and abuse guards | 300 and 120 |
| `TRACKER_BUNDLE_SIZE`, `TRACKER_BUNDLE_RS` | Illustrative incentive tracker | 4 and 300 |

**If a paid voice key is rejected** (401, 402 or 403: no credits, blocked account), that provider is paused for 10 minutes, `/api/health` says why,
and speech-to-text falls through to Gemini in the same request. The read-back then uses the browser voice. `ANTHROPIC_API_KEY` still works as an alternative extractor if no Gemini key is set.

## What is in the repo

| Path | What it is |
|---|---|
| `shared/rules.js` | Thresholds and flag rules, used by browser and server (28-case table in `test/rules.test.js`) |
| `shared/parse.js` | Offline parser for Roman and Devanagari Marathi, Hindi and English number words |
| `src/extract.js` | Language-model extraction (strict schema, evidence check, cross-check) with fallback |
| `server.js` | Routes `/api/health`, `/api/women`, `/api/stt`, `/api/tts`, `/api/extract`, `/api/records`, plus the pages |
| `public/` | The browser app (vanilla JS, no build step) |
| `docs/media/` | Screenshots and demo GIF used in this README |
| `video/` | The Remotion project and recording scripts for the demo video |
| `scripts/smoke.sh` | Zero-key Docker smoke test (11 checks) |

Errors are RFC 9457 `application/problem+json` with a stable `code` and a `correlation_id`; keys are never echoed. Saves are idempotent (a retry never double-saves) and failed saves are queued in IndexedDB.

## Honest limits

- **Tested here:** rules (28 cases), the parser on the samples and on real Devanagari transcripts, API behaviour with mocked providers (92 tests), the zero-key container start (11 checks), and live runs with real keys: Gemini extraction (about 2 s, thinking off), Sarvam speech-to-text and read-back while the account had credits, and Gemini speech-to-text through the real microphone path.
- **Not tested with a real voice:** the live runs used synthesized speech (one clean voice), not a person with an accent, noise and family in the room. Speech-to-text sometimes mishears (for example Hb as "एचपी"); the parser handles the cases seen so far.
- **Not tested live:** the ElevenLabs paths (only mocked, the account was blocked on the free plan), the Anthropic extraction path, real phones and Safari. Marathi support in the browser's own speech recognition is unverified, and Chrome's recognizer failed with a network error on our test machine.
- Both paid voice accounts ran out of credits during testing, so the current setup runs on Gemini speech-to-text and the browser voice.
- Storage is a JSON file in a Docker volume, not a hosted database.
- No service worker: the manifest is there but there is no offline mode.
- The Marathi UI labels and Roman-script samples were written without a native speaker's review.
- Clinical thresholds (BP 140/90, Hb 7, bleeding, reduced movement) match public MoHFW material but have not been reviewed by a clinician. A single high reading flags, where the guideline asks for a recheck; the card says so.
- Incentive tracker values are illustrative; nothing is submitted anywhere.

## Prior art

Voice registers for ASHAs already exist, for example [ASHA Saathi](https://github.com/princejsps12-ux/asha-saathi) (Hindi). HealthVaani and ASHABot answer guideline questions. ASHA Bol adds Marathi code-mixed capture, a mandatory digit-level read-back, explicit safety answers, and screen-only danger signs.
