# ASHA Bol demo video

Remotion (React) project. Output: `out/ashabol-demo.mp4` (1920x1080, 30 fps, about 2:01), `out/thumbnail.png`, `out/ashabol-readme.gif`.

Everything in the phone frames is the **real app**, recorded by script and only cut and sped up. The mic scenes use a stand-in
voice (Gemini TTS) played into Chrome's fake microphone, so the real recording and speech-to-text path runs; the video says so on screen.
The "How it works" scene is an animation and is labelled as one.

## Rebuild

Needs Node 20+, ffmpeg, Python 3 and `GEMINI_API_KEY` in `../.env` (free tier is enough). Run from `video/`:

```bash
npm install

# 1. record the app (start a Gemini-only server on 3100 first, from the repo root)
#    PORT=3100 DATA_DIR=runtime-rec SARVAM_API_KEY= ELEVENLABS_API_KEY= LOG_QUIET=1 node --env-file=.env server.js
python record/speaker.py          # stand-in voice wavs -> record/audio
node record/record.mjs            # raw scene recordings -> record/raw (ONLY=04_rules to redo one)

# 2. cut the clips and stills
bash cut_clips.sh

# 3. voice-over (Hinglish, Gemini TTS) and music
python make_vo.py                 # all lines; or: python make_vo.py 7 8
bash make_music.sh 120.77

# 4. render, then mix
npx remotion render src/index.ts AshaBol out/ashabol-silent.mp4 --concurrency=2
python mix_audio.py               # -> out/ashabol-demo.mp4
npx remotion still src/index.ts Thumbnail out/thumbnail.png
```

On Windows set `PYTHONIOENCODING=utf-8` for the Python scripts. `record/record.mjs` loads Playwright from gstack's install; change the
import at the top if yours lives elsewhere. If a render dies with EPIPE, lower `--concurrency`.

## Keeping timing in sync

Scene lengths are in `src/Root.tsx` (footage scenes equal their clip length). Voice-over start times are in `LINES` in `make_vo.py`;
if you change a scene length, move the later lines too.

## Git

`node_modules`, `out`, `public/clips` and the raw recordings are gitignored.
