import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Bg, Chip, E, H, Kicker, P, Pop, Slam } from "./ui";
import { C, display, mono, s } from "./theme";

const STATS: { n: string; l: string }[] = [
  { n: "92", l: "automated tests" },
  { n: "28", l: "safety-rule cases in one table" },
  { n: "11", l: "zero-key Docker smoke checks" },
  { n: "0", l: "keys needed to start the app" },
];

/** 102.7-112.7 s: numbers and honest limits. */
export const Stats: React.FC = () => {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [s(9.6), s(10)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Bg />
      <div style={{ position: "absolute", left: 140, top: 90, right: 140 }}>
        <Kicker>Engineering, not a demo trick</Kicker>
        <H size={72} style={{ marginTop: 14 }}>Built to keep working.</H>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "26px 80px", marginTop: 44 }}>
          {STATS.map((x, i) => (
            <Pop key={x.l} at={0.6 + i * 0.5} from="scale">
              <div style={{ display: "flex", alignItems: "baseline", gap: 24 }}>
                <div style={{ fontFamily: display, fontWeight: 800, fontSize: 110, color: i === 3 ? C.accent : C.text, minWidth: 190 }}>{x.n}</div>
                <div style={{ fontFamily: mono, fontSize: 26, color: C.muted, maxWidth: 360 }}>{x.l}</div>
              </div>
            </Pop>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 36 }}>
          <Pop at={3.2}><Chip size={26}><E>🔌</E> Voice service down? Falls back to Gemini, then the browser, then typing</Chip></Pop>
          <Pop at={4.4}><Chip size={26}><E>⚖️</E> Prototype: thresholds are demo values pending clinical review</Chip></Pop>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 112.7-120.7 s: end card. */
export const End: React.FC = () => (
  <AbsoluteFill>
    <Bg />
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
      <div style={{ textAlign: "center" }}>
        <Slam at={0.2} size={150}>
          Bolo. Suno.
        </Slam>
        <Slam at={0.8} size={150} color={C.accent} style={{ marginTop: 8 }}>
          Pakka karo.
        </Slam>
        <Pop at={1.8}>
          <div style={{ marginTop: 56, fontFamily: display, fontWeight: 800, fontSize: 52, color: C.text }}>
            ASHA <span style={{ color: C.accent }}>Bol</span>
          </div>
        </Pop>
        <Pop at={2.4}>
          <P size={30} style={{ marginTop: 14 }}>Scaler × Wispr Flow · India Runs on Voice · Round 2</P>
        </Pop>
        <Pop at={3.2}>
          <div style={{ marginTop: 30, fontFamily: mono, fontSize: 32, color: C.accent }}>github.com/Guten-Morgen1302/asha-bol</div>
        </Pop>
        <Pop at={4.0}>
          <P size={24} style={{ marginTop: 22 }}>docker compose up · no keys needed</P>
        </Pop>
      </div>
    </div>
  </AbsoluteFill>
);
