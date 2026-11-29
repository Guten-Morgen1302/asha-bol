import React from "react";
import { interpolate, spring, useCurrentFrame } from "remotion";
import { Chip, Code, E, Footage, H, Kicker, P, Pop, Slam } from "./ui";
import { C, display, mono, s } from "./theme";

/* Every scene below plays a clip of the REAL app, cut by video/cut_clips.sh from video/record/raw/*.webm.
   Footage is unedited, only sped up. The mic scenes say on screen that the voice is a stand-in. */

const MIC_NOTE = "Voice here is a stand-in (Gemini TTS) played into the real mic path";

export const MicScene: React.FC = () => (
  <Footage clip="clips/c1_mic.mp4" tag="MIC · 1.6× FASTER" step={0} note={MIC_NOTE}>
    <Kicker>Real mic · real speech-to-text</Kicker>
    <H size={74} style={{ marginTop: 16 }}>
      Say it once.
      <br />
      <span style={{ color: C.accent }}>In your language.</span>
    </H>
    <div style={{ marginTop: 50, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
      <Pop at={0.8} from="left"><Chip><E>🗣</E> Marathi, Hindi, English, mixed in one sentence</Chip></Pop>
      <Pop at={3.0} from="left"><Chip><E>📝</E> Speech becomes text (Gemini, free tier)</Chip></Pop>
      <Pop at={5.2} from="left"><Chip><E>🧾</E> Text becomes a 12-column visit record</Chip></Pop>
      <Pop at={7.4} from="left"><Chip color={C.bg} bg={C.accent} style={{ border: "none" }}>Name · months · BP · Hb · bleeding · done</Chip></Pop>
    </div>
  </Footage>
);

export const ConfirmScene: React.FC = () => (
  <Footage clip="clips/c2_confirm.mp4" tag="READ-BACK · 1.8× FASTER" step={1}>
    <Kicker>The step that prevents the wrong digit</Kicker>
    <H size={70} style={{ marginTop: 16 }}>
      Reads back only
      <br />
      <span style={{ color: C.accent }}>BP and Hb.</span>
    </H>
    <div style={{ marginTop: 44, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
      <Pop at={0.8} from="left"><Chip><E>🔊</E> Digit by digit: "one one zero over seven zero"</Chip></Pop>
      <Pop at={2.4} from="left"><Chip><E>✅</E> Confirm is required before Save</Chip></Pop>
      <Pop at={4.2} from="left"><Chip><E>❓</E> Bleeding, baby movement, headache: answer each one</Chip></Pop>
      <Pop at={5.8} from="left"><Chip>Silence is never treated as "normal"</Chip></Pop>
    </div>
  </Footage>
);

export const ResultScene: React.FC = () => (
  <Footage clip="clips/c3_result.mp4" tag="SAVED" step={3}>
    <Kicker>Normal visit</Kicker>
    <div style={{ marginTop: 24 }}>
      <Slam at={0.2} size={130}>Saved.</Slam>
      <Slam at={0.8} size={96} color={C.accent} style={{ marginTop: 10 }}>No danger sign.</Slam>
    </div>
    <Pop at={1.8}>
      <P size={32} style={{ marginTop: 40, color: C.text }}>
        Hb 9.2 is low, so the card says: <b>give advice and iron tablets</b>.
      </P>
    </Pop>
    <Pop at={3.2}>
      <P size={28} style={{ marginTop: 20 }}>Incentive tracker: 3 of 4 checks. Labelled "illustrative"; nothing is submitted anywhere.</P>
    </Pop>
  </Footage>
);

export const DangerMicScene: React.FC = () => (
  <Footage clip="clips/c4_dmic.mp4" tag="MIC · 2× FASTER" step={0} note={MIC_NOTE}>
    <Kicker>Now a risky visit</Kicker>
    <H size={72} style={{ marginTop: 16 }}>
      BP 150/100.
      <br />
      Hb 7.1. <span style={{ color: C.red }}>Headache.</span>
    </H>
    <Pop at={1.4}>
      <P size={32} style={{ marginTop: 40 }}>
        Same sentence flow. Name matched from the village list, never invented by the model.
      </P>
    </Pop>
    <Pop at={3.6}>
      <Chip style={{ marginTop: 30 }}><E>🧪</E> Every number must appear in what was actually said</Chip>
    </Pop>
  </Footage>
);

export const DangerFlowScene: React.FC = () => (
  <Footage clip="clips/c5_dflow.mp4" tag="DANGER · 1.8× FASTER" step={2}>
    <Kicker>Higher stakes, stricter check</Kicker>
    <H size={68} style={{ marginTop: 16 }}>
      Dangerous number?
      <br />
      <span style={{ color: C.red }}>Read it twice.</span>
    </H>
    <div style={{ marginTop: 44, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
      <Pop at={0.8} from="left"><Chip><E>🔁</E> Danger-level or near-threshold values are read back twice</Chip></Pop>
      <Pop at={3.0} from="left"><Chip><E>🤕</E> Headache must be answered: yes or no</Chip></Pop>
      <Pop at={5.0} from="left"><Chip><E>🔇</E> Danger signs show on screen only. Never spoken.</Chip></Pop>
    </div>
  </Footage>
);

export const DangerResultScene: React.FC = () => (
  <Footage clip="clips/c6_dres.mp4" tag="SAVED" step={3}>
    <Kicker color={C.red}>Fixed rule, not a model</Kicker>
    <div style={{ marginTop: 24 }}>
      <Slam at={0.2} size={140} color={C.red}>Refer today.</Slam>
    </div>
    <Pop at={1.4}>
      <P size={34} style={{ marginTop: 40, color: C.text }}>
        BP 140/90 or above + headache = <b>possible pre-eclampsia</b>.
      </P>
    </Pop>
    <Pop at={3.0}>
      <P size={28} style={{ marginTop: 20 }}>The server recomputes every flag itself and ignores whatever the app sends.</P>
    </Pop>
  </Footage>
);

export const TypedScene: React.FC = () => (
  <Footage clip="clips/c7_typed.mp4" tag="TYPED · 1.5× FASTER" step={0}>
    <Kicker>Mic blocked? Noisy room?</Kicker>
    <H size={74} style={{ marginTop: 16 }}>
      Type it.
      <br />
      <span style={{ color: C.accent }}>Same result.</span>
    </H>
    <div style={{ marginTop: 44, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
      <Pop at={1.0} from="left"><Chip><E>🌐</E> Whole app in Marathi and English</Chip></Pop>
      <Pop at={3.6} from="left"><Chip><E>⌨️</E> Typed text goes through the same parser and read-back</Chip></Pop>
      <Pop at={6.0} from="left"><Chip><E>📴</E> No key set? Samples and typing still work</Chip></Pop>
    </div>
  </Footage>
);

export const RulesScene: React.FC = () => (
  <Footage clip="clips/c8_rules.mp4" tag="RULES · 1.4× FASTER" step={2}>
    <Kicker>Guard rails</Kicker>
    <H size={70} style={{ marginTop: 16 }}>
      Wrong number?
      <br />
      <span style={{ color: C.red }}>Save stays locked.</span>
    </H>
    <div style={{ marginTop: 44, display: "flex", flexDirection: "column", gap: 20, alignItems: "flex-start" }}>
      <Pop at={1.2} from="left"><Chip><E>🚫</E> BP 300 is rejected, not saved</Chip></Pop>
      <Pop at={3.6} from="left"><Chip><E>💬</E> A line under Save says exactly what is missing</Chip></Pop>
      <Pop at={5.8} from="left"><Chip>Saves are idempotent: a retry never double-saves</Chip></Pop>
    </div>
  </Footage>
);

export const AnmScene: React.FC = () => (
  <Footage clip="clips/c9_anm.mp4" tag="NURSE LIST · 1.2× FASTER" step={4}>
    <Kicker>For the ANM (nurse)</Kicker>
    <H size={72} style={{ marginTop: 16 }}>
      Danger comes
      <br />
      <span style={{ color: C.accent }}>first.</span>
    </H>
    <Pop at={1.2}>
      <P size={32} style={{ marginTop: 40, color: C.text }}>One list of today's visits. Flagged women on top, with the reason.</P>
    </Pop>
    <Pop at={3.2}>
      <P size={28} style={{ marginTop: 20 }}>Read-only, no login, fictional demo data.</P>
    </Pop>
  </Footage>
);

const PIPE = ["Voice", "Speech to text", "Gemini reads", "Evidence check", "Fixed rules", "Read-back", "Save"];

/** Animated explainer (not from the recording; labelled as such on screen). */
export const HowScene: React.FC = () => {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [s(11.6), s(12)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", inset: 0, background: C.bg, opacity: out }}>
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${C.bg}, ${C.bg2})` }} />
      <div style={{ position: "absolute", left: 120, top: 80, right: 120 }}>
        <Kicker>How it works · animation, not footage</Kicker>
        <H size={78} style={{ marginTop: 16 }}>
          Gemini reads. <span style={{ color: C.accent }}>Rules decide.</span>
        </H>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 50, flexWrap: "nowrap" }}>
          {PIPE.map((name, i) => {
            const p = spring({ frame: frame - s(0.5 + i * 0.4), fps: 30, config: { damping: 13 } });
            const hot = name === "Gemini reads" || name === "Fixed rules";
            return (
              <React.Fragment key={name}>
                <div
                  style={{
                    opacity: p,
                    transform: `scale(${interpolate(p, [0, 1], [0.7, 1])})`,
                    fontFamily: display,
                    fontWeight: 700,
                    fontSize: 25,
                    padding: "16px 16px",
                    borderRadius: 14,
                    color: hot ? C.bg : C.text,
                    background: hot ? (name === "Fixed rules" ? C.accent : C.amber) : C.panel,
                    border: `1.5px solid ${hot ? "transparent" : C.line}`,
                    whiteSpace: "nowrap",
                  }}
                >
                  {name}
                </div>
                {i < PIPE.length - 1 ? <div style={{ opacity: p, fontFamily: mono, color: C.muted, fontSize: 24 }}>→</div> : null}
              </React.Fragment>
            );
          })}
        </div>
        <div style={{ marginTop: 50 }}>
          <Code
            at={3.4}
            step={0.7}
            size={27}
            lines={[
              { t: "# Gemini returns fields + the exact words it used as evidence", c: C.muted },
              { t: 'bp_systolic: 110   evidence: "BP 110 by 70"' },
              { t: "# evidence not found in the transcript → value dropped", c: C.amber },
              { t: "# BP and Hb cross-checked against an offline parser", c: C.muted },
              { t: "flags = evaluate(record)   # pure rules, no model, server-side", c: C.accent },
            ]}
          />
        </div>
      </div>
    </div>
  );
};
