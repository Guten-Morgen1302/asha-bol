#!/usr/bin/env bash
# Cuts the scripted screen recordings (record/raw/*.webm, made by record/record.mjs) into the sped-up clips the video uses.
# Footage is unedited: only cut, sped up (setpts) and scaled. No private data is on screen (fictional demo women), so nothing is blurred.
# name  raw-file  source-start  source-end  speed
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p public/clips public/shots
cut() { ffmpeg -v error -y -ss "$3" -to "$4" -i "record/raw/$2.webm" -an -vf "setpts=PTS/$5,fps=30,scale=576:1246" \
  -c:v libx264 -preset veryfast -crf 18 -pix_fmt yuv420p "public/clips/$1.mp4"; }
cut c1_mic     01_mic_normal 0.8  17.2 1.6   # pick the woman, speak, speech-to-text
cut c2_confirm 01_mic_normal 17.2 31.5 1.8   # read-back, confirm, safety answers, save
cut c3_result  01_mic_normal 31.5 37.5 1.2   # saved: no danger sign
cut c4_dmic    02_mic_danger 2.5  17.5 2.0   # risky visit: speak, speech-to-text
cut c5_dflow   02_mic_danger 17.5 32.0 1.8   # danger read-back, safety, save
cut c6_dres    02_mic_danger 32.0 38.0 1.0   # refer today
cut c7_typed   03_typed_lang 0.5  15.5 1.5   # language toggle + typed sentence
cut c8_rules   04_rules      1.5  14.0 1.4   # BP 300 rejected, Save locked
cut c9_anm     05_anm        1.0  10.0 1.2   # nurse list
# stills for the thumbnail
ffmpeg -v error -y -ss 21 -i record/raw/01_mic_normal.webm -frames:v 1 -vf "scale=564:-1" public/shots/shot_confirm.png
ffmpeg -v error -y -ss 35 -i record/raw/02_mic_danger.webm -frames:v 1 -vf "scale=564:-1" public/shots/shot_danger.png
for f in public/clips/*.mp4; do echo "$(basename "$f") $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")"; done
