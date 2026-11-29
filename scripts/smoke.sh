#!/usr/bin/env bash
# Zero-key smoke test: builds the image, starts it with NO .env and NO keys, and checks the main flow over HTTP.
# Usage: bash scripts/smoke.sh   (needs docker and curl)
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
BASE="http://127.0.0.1:${PORT}"
if [ -f .env ]; then echo "FAIL: a .env file exists; remove it so the test proves the zero-key start"; exit 1; fi

cleanup() { docker compose down -v >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "== docker compose up --build -d (no .env, no keys)"
docker compose up --build -d

echo "== waiting for health"
ok=0
for i in $(seq 1 40); do
  if curl -fsS "$BASE/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ "$ok" = 1 ] || { echo "FAIL: app did not become healthy"; docker compose logs --tail 50; exit 1; }

check() { # name, expected substring, actual
  if printf '%s' "$3" | grep -q "$2"; then echo "PASS  $1"; else echo "FAIL  $1 (wanted '$2')"; echo "$3" | head -c 400; echo; exit 1; fi
}

H=$(curl -fsS "$BASE/api/health");              check "health: keys not set"          '"elevenlabs":false,"gemini":false,"anthropic":false' "$H"
P=$(curl -fsS "$BASE/");                         check "main screen served"            'ASHA Bol' "$P"
A=$(curl -fsS "$BASE/anm");                      check "/anm served"                   'Nurse list' "$A"
W=$(curl -fsS "$BASE/api/women");                check "seed women and samples"        'Sunita Jadhav' "$W"
E=$(curl -fsS -X POST "$BASE/api/extract" -H 'content-type: application/json' -d '{"transcript":"Meena Shinde, aathva mahina, BP one fifty by hundred, Hb saat point ek, doke dukhtay"}')
check "extract works with no key"                '"bp_systolic":150' "$E"
S=$(head -c 600 /dev/urandom | curl -sS -X POST "$BASE/api/stt" -H 'content-type: audio/webm' --data-binary @- )
check "stt says key not set (problem+json)"      'STT_KEY_NOT_SET' "$S"
check "health: voice (tts) off with no key"      '"tts":false' "$H"
T=$(curl -sS -X POST "$BASE/api/tts" -H 'content-type: application/json' -d '{"bp_systolic":150,"bp_diastolic":100}')
check "tts says key not set (browser voice used)" 'TTS_KEY_NOT_SET' "$T"
R=$(curl -sS -X POST "$BASE/api/records" -H 'content-type: application/json' -d '{"client_id":"smoke-test-0001","readback_confirmed":true,"record":{"woman_name":"Meena Shinde","months_pregnant":8,"bp_systolic":150,"bp_diastolic":100,"haemoglobin":7.1,"weight_kg":null,"iron_tablets_given":true,"swelling":null,"bleeding":false,"headache_or_blurred_vision":true,"baby_movement":"normal","next_visit_date":"2026-12-06"}}')
check "save returns pre-eclampsia flag"          'POSSIBLE_PRE_ECLAMPSIA' "$R"
L=$(curl -fsS "$BASE/api/records");              check "saved record is listed"        'smoke-test-0001' "$L"
D=$(curl -sS -X POST "$BASE/api/records" -H 'content-type: application/json' -d '{"client_id":"smoke-test-0001","readback_confirmed":true,"record":{"woman_name":"Meena Shinde","months_pregnant":8,"bp_systolic":110,"bp_diastolic":70,"haemoglobin":7.1,"weight_kg":null,"iron_tablets_given":true,"swelling":null,"bleeding":false,"headache_or_blurred_vision":true,"baby_movement":"normal","next_visit_date":"2026-12-06"}}')
check "same id, different body is 409"           'SAVE_CONFLICT' "$D"
echo "ALL SMOKE CHECKS PASSED"
