import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame } from "remotion";
import { Bg, Chip, E, H, Kicker, P, Pop, Slam } from "./ui";
import { C, display, mono, s } from "./theme";

/** 0-6 s: the hook. Two blood-pressure readings one word apart. */
export const ColdOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [s(5.5), s(6)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const swap = spring({ frame: frame - s(2.6), fps: 30, config: { damping: 12 } });
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Bg />
      <div style={{ position: "absolute", left: 140, top: 150 }}>
        <Kicker>One home visit. One reading.</Kicker>
        <div style={{ display: "flex", gap: 90, marginTop: 40, alignItems: "flex-end" }}>
          <Slam at={0.4} size={210} color={C.green}>110/70</Slam>
          <Pop at={1.6} from="scale">
            <div style={{ fontFamily: display, fontWeight: 600, fontSize: 70, color: C.muted, paddingBottom: 28 }}>or</div>
          </Pop>
          <Slam at={2.2} size={210} color={C.red}>170/110</Slam>
        </div>
        <div style={{ opacity: swap, transform: `translateY(${(1 - swap) * 30}px)`, marginTop: 60 }}>
          <H size={76}>
            One word apart. <span style={{ color: C.red }}>Very different decision.</span>
          </H>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 6-10.5 s: the logo. */
export const Logo: React.FC = () => {
  const frame = useCurrentFrame();
  const ring = (k: number) => {
    const p = ((frame + k * 20) % 60) / 60;
    return { transform: `scale(${1 + p * 2.2})`, opacity: (1 - p) * 0.5 };
  };
  const out = interpolate(frame, [s(4.1), s(4.5)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Bg />
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ position: "relative", width: 150, height: 150, margin: "0 auto 40px" }}>
            {[0, 1, 2].map((k) => (
              <div key={k} style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `3px solid ${C.accent}`, ...ring(k) }} />
            ))}
            <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: C.accent, display: "grid", placeItems: "center", fontSize: 70 }}>
              <E>🎙</E>
            </div>
          </div>
          <Slam at={0.2} size={190}>
            ASHA <span style={{ color: C.accent }}>Bol</span>
          </Slam>
          <Pop at={1.2}>
            <P size={36} style={{ marginTop: 26 }}>
              Voice-first antenatal visit record · Marathi · Hindi · English
            </P>
          </Pop>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** 10.5-19.5 s: the problem. */
export const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [s(8.6), s(9)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Bg />
      <div style={{ position: "absolute", left: 140, top: 110, right: 140 }}>
        <Kicker>The problem</Kicker>
        <H size={84} style={{ marginTop: 16 }}>
          An ASHA visits. <span style={{ color: C.accent }}>Then the paperwork.</span>
        </H>
        <div style={{ marginTop: 48, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
          <Pop at={1.0} from="left"><Chip size={34}><E>🙌</E> Hands busy, light poor, a register to fill</Chip></Pop>
          <Pop at={2.6} from="left"><Chip size={34}><E>📓</E> A danger sign becomes one more line on paper</Chip></Pop>
          <Pop at={4.2} from="left"><Chip size={34}><E>🔢</E> A mis-heard digit changes what happens to the woman</Chip></Pop>
        </div>
        <div style={{ marginTop: 56, display: "flex", gap: 30 }}>
          <Pop at={5.8} from="scale">
            <div style={{ fontFamily: mono, fontSize: 30, color: C.muted }}>
              <b style={{ color: C.text, fontSize: 56, fontFamily: display }}>10.47 lakh</b> ASHAs
            </div>
          </Pop>
          <Pop at={6.6} from="scale">
            <div style={{ fontFamily: mono, fontSize: 30, color: C.muted }}>
              <b style={{ color: C.text, fontSize: 56, fontFamily: display }}>2.3-2.5 crore</b> births a year
            </div>
          </Pop>
        </div>
      </div>
    </AbsoluteFill>
  );
};
