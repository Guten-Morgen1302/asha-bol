"""Hinglish voice-over via Gemini TTS (REST, no extra packages): one wav per scene -> out/vo/NN.wav + out/vo/timing.json.

  python make_vo.py          # all lines
  python make_vo.py 7 8      # only re-generate lines 7 and 8

LINES = (scene start on the video timeline in seconds, max seconds the line may take, text).
Hindi is written in Devanagari and English in Latin so the TTS pronounces both naturally.
No style prompt: this model reads a style prefix aloud.
After generating, every wav is transcribed with Gemini and printed next to its text so wrong lines can be re-made.
"""
from __future__ import annotations

import base64, json, subprocess, sys, time, urllib.request, wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV = HERE.parent / ".env"
KEY = next(l.split("=", 1)[1].strip().strip('"') for l in ENV.read_text(encoding="utf8").splitlines() if l.startswith("GEMINI_API_KEY="))
OUT = HERE / "out" / "vo"
MODEL, VOICE = "gemini-3.8-flash-tts", "Fenrir"
CHECK_MODEL = "gemini-2.5-flash"

# (start_seconds, max_seconds, text)   starts follow SCENES in src/Root.tsx
LINES: list[tuple[float, float, str]] = [
    (0.3, 5.6, "एक सौ दस बाय सत्तर, या एक सौ सत्तर बाय एक सौ दस? सिर्फ़ एक शब्द का फ़र्क़."),
    (6.3, 3.8, "Introducing... Asha, Bol."),
    (10.8, 8.4, "ASHA दीदी घर घर जाकर जाँच करती हैं. हाथ busy, record काग़ज़ पर, और खतरे का संकेत नर्स तक देर से पहुँचता है."),
    (19.8, 9.6, "बस बोलिए... मराठी, हिंदी या English में. एक ही वाक्य से पूरा visit record भर जाता है."),
    (30.0, 7.4, "फिर app सिर्फ़ BP और Hb, एक एक अंक बोलकर सुनाता है. Confirm किए बिना Save नहीं होता."),
    (37.9, 4.6, "Save के बाद नतीजा: कोई खतरा नहीं, बस Hb कम है."),
    (42.9, 11.6, "Gemini सिर्फ़ वाक्य पढ़ता है. हर value का सबूत transcript में होना ज़रूरी है. और खतरे का flag तय करते हैं fixed rules, कोई AI नहीं."),
    (54.9, 7.0, "अब खतरे वाला case: BP एक सौ पचास बाय सौ, Hb सात, और सिरदर्द."),
    (62.4, 7.7, "खतरनाक आँकड़ा? Read-back दो बार. और खून, बच्चे की हलचल, सिरदर्द: हर सवाल का जवाब ज़रूरी."),
    (70.5, 5.6, "नतीजा: आज ही स्वास्थ्य केंद्र भेजें. खतरे के संकेत सिर्फ़ screen पर, कभी बोले नहीं जाते."),
    (76.5, 9.6, "Mic न चले, तो टाइप करके भी वही काम होता है. और पूरा app मराठी और English, दोनों में है."),
    (86.5, 8.4, "गलत आँकड़ा, जैसे BP तीन सौ? Save बंद, और बताता है कि क्या ठीक करना है."),
    (95.4, 7.0, "नर्स की list में खतरे वाली महिलाएँ सबसे ऊपर."),
    (102.9, 9.6, "बानवे tests. कोई voice service बंद हो जाए, तो app चलता रहता है. Docker से एक command में, बिना किसी key के."),
    (113.0, 7.2, "आशा बोल. बोलिए, सुनिए, पक्का कीजिए."),
]


def post(url: str, body: dict) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": KEY})
    for attempt in range(4):
        try:
            return json.load(urllib.request.urlopen(req, timeout=90))
        except Exception as e:  # noqa: BLE001 (rate limits / transient errors: back off and retry)
            print(f"   retry {attempt + 1}: {type(e).__name__}: {str(e)[:100]}")
            time.sleep(6 * (attempt + 1))
    raise SystemExit("request failed")


def tts(text: str) -> bytes:
    j = post(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent", {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}}})
    return base64.b64decode(j["candidates"][0]["content"]["parts"][0]["inlineData"]["data"])


def transcribe(wav: Path) -> str:
    j = post(f"https://generativelanguage.googleapis.com/v1beta/models/{CHECK_MODEL}:generateContent", {
        "contents": [{"parts": [{"inline_data": {"mime_type": "audio/wav", "data": base64.b64encode(wav.read_bytes()).decode()}},
                                {"text": "Transcribe this audio exactly as spoken. Hindi in Devanagari, English words in Latin. Output only the transcript."}]}],
        "generationConfig": {"temperature": 0}})
    return j["candidates"][0]["content"]["parts"][0].get("text", "").strip()


def write_wav(path: Path, pcm: bytes) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm)


def trim_and_fit(src: Path, dst: Path, max_s: float) -> float:
    """Trim silence at both ends; speed up (max 1.25x) only if the line would overrun its scene."""
    tmp = dst.with_suffix(".trim.wav")
    trim = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", trim, str(tmp)], check=True)
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(tmp)]))
    tempo = max(1.0, dur / max_s)
    if tempo > 1.25:
        print(f"   WARNING {dst.name}: {dur:.1f}s for a {max_s}s slot, even 1.25x overruns; shorten the text")
        tempo = 1.25
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-af", f"atempo={tempo:.3f}", "-ar", "44100", str(dst)], check=True)
    tmp.unlink()
    return dur / tempo


def main(only: set[int]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    timing_path = OUT / "timing.json"
    timing = json.loads(timing_path.read_text(encoding="utf8")) if timing_path.exists() else {}
    for i, (start, max_s, text) in enumerate(LINES, 1):
        if only and i not in only:
            continue
        raw, final = OUT / f"{i:02d}.raw.wav", OUT / f"{i:02d}.wav"
        print(f"{i:02d} @ {start:6.1f}s  {text[:70]}")
        write_wav(raw, tts(text))
        dur = trim_and_fit(raw, final, max_s)
        raw.unlink()
        timing[f"{i:02d}"] = {"start": start, "dur": round(dur, 2), "max": max_s, "heard": transcribe(final)}
        print(f"   -> {dur:.1f}s (slot {max_s}s)  heard: {timing[f'{i:02d}']['heard']}")
    timing_path.write_text(json.dumps(timing, indent=1, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main({int(a) for a in sys.argv[1:]})
