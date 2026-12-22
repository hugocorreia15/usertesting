import React from "react";
import { AbsoluteFill } from "remotion";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { TRANSITION, TUTORIAL } from "./timeline";
import { ChapterRail } from "./components/ChapterRail";
import { SCENES } from "./scenes/tutorial";

const keys = Object.keys(TUTORIAL) as (keyof typeof TUTORIAL)[];

export const Tutorial: React.FC = () => {
  return (
    <AbsoluteFill>
      <TransitionSeries>
        {keys.flatMap((key, i) => {
          const Scene = SCENES[key];
          const scene = (
            <TransitionSeries.Sequence key={key} durationInFrames={TUTORIAL[key]} name={`${i} ${key}`}>
              <Scene />
            </TransitionSeries.Sequence>
          );
          if (i === 0) return [scene];
          return [
            <TransitionSeries.Transition
              key={`${key}-cut`}
              presentation={fade()}
              timing={linearTiming({ durationInFrames: TRANSITION })}
            />,
            scene,
          ];
        })}
      </TransitionSeries>

      <ChapterRail />
    </AbsoluteFill>
  );
};
