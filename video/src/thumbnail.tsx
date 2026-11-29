import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { C, display, mono } from "./theme";

const Shot: React.FC<{ src: string; rot: number; left: number; top: number }> = ({ src, rot, left, top }) => (
  <div
    style={{
      position: "absolute",
      left,
      top,
      width: 300,
      borderRadius: 34,
      padding: 9,
      background: "#050507",
      boxShadow: "0 30px 70px rgba(0,0,0,.6), 0 0 0 2px #2b3a33",
      transform: `rotate(${rot}deg)`,
    }}
  >
    <Img src={staticFile(src)} style={{ width: 282, height: 610, objectFit: "cover", objectPosition: "top", borderRadius: 26, display: "block" }} />
  </div>
);

export const Thumbnail: React.FC = () => (
  <AbsoluteFill style={{ background: `linear-gradient(135deg, ${C.bg}, ${C.bg2})` }}>
    <div style={{ position: "absolute", left: 60, top: 120, width: 640 }}>
      <div style={{ fontFamily: display, fontWeight: 800, fontSize: 150, lineHeight: 0.9, letterSpacing: "-0.04em", color: C.text }}>
        Bolo.
        <br />
        <span style={{ color: C.accent }}>Pakka.</span>
      </div>
      <div style={{ marginTop: 34, display: "inline-block", background: C.accent, color: C.bg, fontFamily: mono, fontWeight: 700, fontSize: 34, padding: "10px 22px", borderRadius: 12 }}>
        ASHA BOL · VOICE-FIRST
      </div>
    </div>
    <Shot src="shots/shot_confirm.png" rot={-6} left={720} top={70} />
    <Shot src="shots/shot_danger.png" rot={5} left={960} top={110} />
  </AbsoluteFill>
);
