# ASHA Bol

A voice-first capture tool for antenatal home visits. An ASHA (village health worker) speaks for about twenty seconds; the app fills the visit form, reads back only the BP and haemoglobin digits, raises danger flags with fixed rules, and shows the nurse a flagged-first list.

**Demo with fictional data only. Not medical advice.** The danger thresholds are pending clinical review.

## Run it (no keys needed)

```bash
docker compose up
```

Open http://localhost:3000. It starts with **no `.env` file and no API keys**. Every key is optional; a feature that needs one says "key not set" and falls back.

- Main screen: `/` (Marathi by default, English toggle)
- Nurse list: `/anm` (read-only, flagged first, no login)
- Health and key status: `/api/health`

Without Docker: `node server.js` (Node 20 or newer, no dependencies to install). Tests: `npm test`. Zero-key container smoke test: `bash scripts/smoke.sh`. Clear demo data: `npm run reset`.

## Try it in 60 seconds (no microphone needed)

1. Open `/`. Tap the chip **2. Meena**. The confirm screen fills in: BP 150/100, Hb 7.1, headache.
2. The app reads back the BP and Hb digits ("BP one five zero over one zero zero"). Tap **Correct** (बरोबर आहे).
3. Tap an answer for each safety question (bleeding, baby movement, headache). None of them defaults to "normal".
4. **Save** (जतन करा) unlocks. A red card shows "Refer today" with the reason, on screen only.
5. Open **Nurse list** (`/anm`): Meena is at the top with her flags. **Copy as JSON** on the result screen shows the record as a payload.

Other chips: **3** (Hindi, bleeding, no baby movement, BP not taken), **4** (digits swapped, "Did you mean 110/70?"), **5** (headache with no BP: asks "BP kiti?", then flags refer today), **1** (normal visit with swelling).

## Environment variables (all optional)

Copy `.env.example` to `.env` to enable them.

| Variable | What it does if set | If not set |
|---|---|---|
| `ELEVENLABS_API_KEY` | Speech-to-text (Scribe) and the spoken BP/Hb read-back via ElevenLabs. `ELEVENLABS_VOICE_ID`, `ELEVENLABS_TTS_MODEL` (default `eleven_v3`), `ELEVENLABS_STT_MODEL` (default `scribe_v1`), `ELEVENLABS_STT_LANG` and `VOICE_ENABLED` tune it. All untested with a real key | Uses browser speech recognition (Chrome), else samples or typing; read-back uses the browser voice |
| `GEMINI_API_KEY` | Language-model extraction with a strict JSON schema (Gemini) | Uses the built-in offline parser |
| `GEMINI_MODEL` | Gemini model id (default `gemini-2.5-flash`, unverified). `ANTHROPIC_API_KEY` still works as an alternative if no Gemini key is set | n/a |
| `DEMO_PASSCODE` | Requires header `x-demo-passcode` on save and paid routes | Open demo |
| `DAILY_PAID_CALL_CAP`, `RATE_LIMIT_PER_MIN` | Cost and abuse guards | 300 and 120 |
| `TRACKER_BUNDLE_SIZE`, `TRACKER_BUNDLE_RS` | Illustrative incentive tracker | 4 and 300 |

## How the safety loop works

1. Speech becomes text (ElevenLabs Scribe, browser recognition, a sample chip or typing).
2. Extraction fills 12 stored columns. Every BP and Hb value must carry the exact words it came from. If a language model is used, its BP and Hb are cross-checked against the offline parser, and any disagreement forces the digit question again.
3. **Read-back is mandatory** for any BP or Hb value: Save stays locked until it is confirmed. Danger-level or near-threshold values get a stricter prompt.
4. Bleeding, baby movement and headache **never default to normal**: each needs an explicit answer (spoken or tapped) before Save.
5. Fixed rules in `shared/rules.js` raise flags. The server recomputes flags on save and ignores any flags the client sends.
6. Danger signs and reasons are shown **on screen only**; the phone never speaks them aloud (relatives are in the room).

Headache or blurred vision with no BP: ask once ("BP kiti?"); if there is still no BP, flag "refer today". Headache or swelling with BP at or above 140/90 gives "possible pre-eclampsia".

## What is in the repo

- `shared/rules.js`: thresholds and flag rules, used by browser and server (28-case test table in `test/rules.test.js`)
- `shared/parse.js`: offline parser for Roman-script Marathi, Hindi and English number words
- `src/extract.js`: language-model extraction (strict tool schema, evidence check, cross-check) with fallback
- `server.js`: routes `GET /api/health`, `GET /api/women`, `POST /api/stt`, `POST /api/extract`, `POST /api/records`, `GET /api/records`, plus the pages
- `public/`: the browser app (vanilla JS, no build step)
- Errors are RFC 9457 `application/problem+json` with a stable `code` and a `correlation_id`; keys are never echoed.

## Honest limits

- **Tested here:** rules (28 cases), the parser on the five samples and on real Devanagari speech-to-text transcripts, API behavior with mocked providers, the zero-key container start, a headless-browser run of the sample flow, and a live run with real keys using Gemini extraction (`gemini-2.5-flash`, thinking off, about 2 s). All five samples gave the expected flags.
- **Not tested with a real voice:** earlier live runs used synthesized speech (one voice, clean audio), not a person speaking with accent, noise and family in the room. Speech-to-text engines return Devanagari and sometimes mishear (for example Hb as "एचपी"); the parser handles the cases seen so far.
- **Not tested:** the ElevenLabs speech-to-text and text-to-speech paths against the real API (only mocked), Marathi quality of the ElevenLabs voice and transcripts, live microphone input, Marathi support in browser speech recognition, real phones and Safari. The Anthropic extraction path (optional, used only if `ANTHROPIC_API_KEY` is set) is untested against the real API.
- Storage is a JSON file in a Docker volume, not a hosted database.
- No service worker: the manifest is there but there is no offline mode; failed saves are queued in IndexedDB and retried.
- The Marathi UI labels and Roman-script samples were written without a native speaker's review.
- Clinical thresholds (BP 140/90, Hb 7, bleeding, reduced movement) match public MoHFW material but have not been reviewed by a clinician. A single high reading flags, where the guideline asks for a recheck; the card says so.
- Incentive tracker values are illustrative; nothing is submitted anywhere.

## Prior art

Voice registers for ASHAs already exist, for example [ASHA Saathi](https://github.com/princejsps12-ux/asha-saathi) (Hindi). HealthVaani and ASHABot answer guideline questions. ASHA Bol adds Marathi code-mixed capture, a mandatory digit-level read-back, explicit safety answers, and screen-only danger signs.
