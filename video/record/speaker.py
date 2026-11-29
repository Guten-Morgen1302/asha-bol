"""Stand-in 'ASHA voice' for the demo recording, made with Gemini TTS.
Chrome's fake-microphone flag plays these wavs into the app's real mic path (MediaRecorder -> /api/stt).
  python speaker.py        -> record/audio/mic_sunita.wav, mic_meena.wav
"""
import base64, json, subprocess, sys, urllib.request, wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV = HERE.parent.parent / ".env"
KEY = next(l.split("=", 1)[1].strip().strip('"') for l in ENV.read_text().splitlines() if l.startswith("GEMINI_API_KEY="))
MODEL, VOICE = "gemini-3.8-flash-tts", "Kore"
LINES = {
    "mic_sunita": "सुनीता जाधव, सात महिने, बीपी एकशे दहा बाय सत्तर, एचबी नऊ पॉइंट दोन, ब्लीडिंग नाही.",
    "mic_meena": "मीना शिंदे, आठवा महिना, बीपी एकशे पन्नास बाय शंभर, एचबी सात पॉइंट एक, डोकेदुखी आहे.",
}
(HERE / "audio").mkdir(exist_ok=True)
for name, text in LINES.items():
    body = {"contents": [{"parts": [{"text": text}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}}}
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
                                 data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": KEY})
    j = json.load(urllib.request.urlopen(req, timeout=60))
    pcm = base64.b64decode(j["candidates"][0]["content"]["parts"][0]["inlineData"]["data"])
    raw = HERE / "audio" / f"{name}.pcm"; raw.write_bytes(pcm)
    # 24 kHz s16le mono -> 0.8 s lead-in silence, 48 kHz wav, 2 s tail
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", str(raw),
                    "-af", "adelay=800,apad=pad_dur=2", "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(HERE / "audio" / f"{name}.wav")], check=True)
    raw.unlink()
    with wave.open(str(HERE / "audio" / f"{name}.wav")) as w:
        print(name, round(w.getnframes() / w.getframerate(), 1), "s")
