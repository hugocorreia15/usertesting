import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { copy } from "./copy/en";
import { type Beat, type Chapter, CHAPTERS, framesOf, VIEW } from "./scenes/linkedin/chapters";
import { End, END } from "./scenes/linkedin/End";
import { Hook, HOOK } from "./scenes/linkedin/Hook";
import { clamp, EASE, EDGE, Ground, INNER, Title, Wipe, WIPE } from "./scenes/linkedin/parts";

/** A headline goes and the next one comes in this many frames. */
const SWAP = 12;

/** The steps of a test along the top, so that it is always clear where in it the video is. */
const Steps: React.FC<{ active: number; frames: number }> = ({ active, frames }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: EDGE, top: 58, width: INNER, display: "flex", gap: 14 }}>
      {copy.linkedin.steps.map((step, i) => (
        <div key={step} style={{ flex: 1, color: "#fff", opacity: i === active ? 1 : 0.62 }}>
          <div style={{ height: 10, borderRadius: 5, backgroundColor: "rgba(255,255,255,0.32)", overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                borderRadius: 5,
                backgroundColor: "#fff",
                width: i < active ? "100%" : i === active ? `${interpolate(frame, [0, frames], [0, 100], clamp)}%` : 0,
              }}
            />
          </div>
          <div style={{ marginTop: 12, fontSize: 34, fontWeight: 700 }}>{step}</div>
        </div>
      ))}
    </div>
  );
};

const BeatView: React.FC<{ beat: Beat; first: boolean; last: boolean }> = ({ beat, first, last }) => {
  const frame = useCurrentFrame();
  const out = beat.frames - SWAP;
  return (
    <>
      <div style={{ position: "absolute", left: EDGE, top: 178, width: INNER }}>
        <Title text={beat.title} delay={first ? 10 : 0} outAt={last ? undefined : out} />
      </div>
      <div
        style={{
          position: "absolute",
          left: EDGE,
          top: 460,
          width: INNER,
          height: VIEW,
          translate: last
            ? undefined
            : `${interpolate(frame, [out, out + SWAP], [0, -1200], { ...clamp, easing: Easing.in(Easing.cubic) })}px 0px`,
          opacity: interpolate(frame, [0, 6], [0, 1], { ...clamp, easing: EASE }),
        }}
      >
        <Sequence from={first ? 6 : 0} layout="none">
          {beat.view}
        </Sequence>
      </div>
    </>
  );
};

const ChapterView: React.FC<{ chapter: Chapter; step: number }> = ({ chapter, step }) => {
  const starts = chapter.beats.map((_, i) => chapter.beats.slice(0, i).reduce((sum, beat) => sum + beat.frames, 0));
  return (
    <Wipe x={chapter.from[0]} y={chapter.from[1]} shape={chapter.shape}>
      <Ground color={chapter.color} shape={chapter.shape}>
        {chapter.beats.map((beat, i) => {
          const last = i === chapter.beats.length - 1;
          return (
            <Sequence key={beat.title} name={beat.title} from={starts[i]} durationInFrames={beat.frames + (last ? WIPE : 0)}>
              <BeatView beat={beat} first={i === 0} last={last} />
            </Sequence>
          );
        })}
        <Steps active={step} frames={framesOf(chapter)} />
      </Ground>
    </Wipe>
  );
};

/** Each chapter opens over the end of the one before, which stays under it until it is covered. */
const starts = CHAPTERS.map((_, i) => HOOK + CHAPTERS.slice(0, i).reduce((sum, chapter) => sum + framesOf(chapter), 0));
const endAt = starts[starts.length - 1] + framesOf(CHAPTERS[CHAPTERS.length - 1]);

export const LINKEDIN_DURATION = endAt + END;

/** The LinkedIn cut: one test from the plan to the results, a colour for each step. */
export const LinkedIn: React.FC = () => (
  <AbsoluteFill>
    <Audio
      src={staticFile("music/bouncing.mp3")}
      volume={(frame) => interpolate(frame, [LINKEDIN_DURATION - 50, LINKEDIN_DURATION - 4], [1, 0], clamp)}
    />
    <Sequence name="Hook" durationInFrames={HOOK + WIPE}>
      <Hook />
    </Sequence>
    {CHAPTERS.map((chapter, i) => (
      <Sequence
        key={copy.linkedin.steps[i]}
        name={copy.linkedin.steps[i]}
        from={starts[i]}
        durationInFrames={framesOf(chapter) + WIPE}
      >
        <ChapterView chapter={chapter} step={i} />
      </Sequence>
    ))}
    <Sequence name="End" from={endAt}>
      <Wipe x={540} y={675} shape="circle">
        <End />
      </Wipe>
    </Sequence>
  </AbsoluteFill>
);
