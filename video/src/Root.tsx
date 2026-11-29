import React from "react";
import { AbsoluteFill, Composition, Series } from "remotion";
import { AnmScene, ConfirmScene, DangerFlowScene, DangerMicScene, DangerResultScene, HowScene, MicScene, ResultScene, RulesScene, TypedScene } from "./footage";
import { ColdOpen, Logo, Problem } from "./intro";
import { End, Stats } from "./outro";
import { FPS, s } from "./theme";
import { Thumbnail } from "./thumbnail";

// Footage scenes last exactly as long as their clip (video/public/clips, cut by video/cut_clips.sh).
// Keep these starts in sync with LINES in make_vo.py.
const SCENES: { C: React.FC; d: number }[] = [
  { C: ColdOpen, d: s(6) },
  { C: Logo, d: s(4.5) },
  { C: Problem, d: s(9) },
  { C: MicScene, d: s(10.27) },
  { C: ConfirmScene, d: s(7.97) },
  { C: ResultScene, d: s(5.0) },
  { C: HowScene, d: s(12) },
  { C: DangerMicScene, d: s(7.5) },
  { C: DangerFlowScene, d: s(8.07) },
  { C: DangerResultScene, d: s(6.0) },
  { C: TypedScene, d: s(10.0) },
  { C: RulesScene, d: s(8.97) },
  { C: AnmScene, d: s(7.5) },
  { C: Stats, d: s(10) },
  { C: End, d: s(8) },
];

export const TOTAL = SCENES.reduce((a, b) => a + b.d, 0);

const Main: React.FC = () => (
  <AbsoluteFill style={{ background: "#09100d" }}>
    <Series>
      {SCENES.map(({ C, d }, i) => (
        <Series.Sequence key={i} durationInFrames={d}>
          <C />
        </Series.Sequence>
      ))}
    </Series>
  </AbsoluteFill>
);

export const Root: React.FC = () => (
  <>
    <Composition id="AshaBol" component={Main} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
    <Composition id="Thumbnail" component={Thumbnail} durationInFrames={1} fps={FPS} width={1280} height={720} />
  </>
);
