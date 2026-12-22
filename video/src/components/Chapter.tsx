import React from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  useCurrentFrame,
} from "remotion";
import {
  assertVisualCount,
  beatFrames,
  beatStart,
  CHAPTER_INTRO_FRAMES,
  CHAPTER_PART,
  chapterNumber,
  type ChapterKey,
  type Part,
} from "../chapters";
import { copy } from "../copy/en";
import { tutorialStarts } from "../timeline";
import { EASE_OUT, theme } from "../theme";
import { Frame } from "./Frame";
import { Eyebrow, Headline, SubCaption } from "./Caption";

const ease = Easing.bezier(...EASE_OUT);

type BeatSpec = {
  heading: string;
  body: string;
  visual: React.ReactNode;
};

/** The card that opens each chapter. */
const ChapterIntro: React.FC<{
  n: number;
  title: string;
  lead: string;
  duration: number;
  part: Part;
}> = ({ n, title, lead, duration, part }) => {
  const frame = useCurrentFrame();

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        opacity: interpolate(
          frame,
          [0, 12, duration - 16, duration],
          [0, 1, 1, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease },
        ),
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 40,
          marginBottom: 34,
          maxWidth: 1920 - 2 * theme.safe.x,
        }}
      >
        <div
          style={{
            width: 118,
            height: 118,
            flexShrink: 0,
            borderRadius: theme.radius.xl,
            backgroundColor: theme.part[part].strong,
            color: theme.color.white,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 62,
            fontWeight: 800,
            fontFamily: theme.font.mono,
            scale: interpolate(frame, [0, 26], [0.7, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: ease,
            }),
          }}
        >
          {n}
        </div>
        <Headline text={title} delay={6} size={title.length > 30 ? 80 : theme.size.h1} />
      </div>
      <SubCaption
        text={lead}
        delay={22}
        size={theme.size.h3}
        align="center"
        maxWidth={1300}
      />
    </AbsoluteFill>
  );
};

/** One beat: the point on the left, the evidence on the right. */
const Beat: React.FC<{
  spec: BeatSpec;
  chapterLabel: string;
  index: number;
  count: number;
  duration: number;
  part: Part;
}> = ({ spec, chapterLabel, index, count, duration, part }) => {
  const frame = useCurrentFrame();

  const opacity = interpolate(
    frame,
    [0, 14, duration - 14, duration],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease },
  );

  return (
    <AbsoluteFill style={{ opacity }}>
      <div
        style={{
          position: "absolute",
          left: theme.safe.x,
          top: 0,
          bottom: 170,
          width: 590,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 26,
        }}
      >
        <Eyebrow text={chapterLabel} delay={2} color={theme.part[part].strong} />
        <Headline
          text={spec.heading}
          delay={6}
          size={theme.size.h3}
          maxWidth={570}
        />
        <SubCaption
          text={spec.body}
          delay={20}
          size={theme.size.small}
          maxWidth={560}
        />

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          {new Array(count).fill(true).map((_, i) => (
            <div
              key={i}
              style={{
                width: i === index ? 34 : 12,
                height: 12,
                borderRadius: theme.radius.pill,
                backgroundColor:
                  i === index ? theme.part[part].strong : theme.color.border,
              }}
            />
          ))}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          // Visuals up to 1020 wide stay inside the side margin.
          left: 1920 - theme.safe.x - 1020,
          right: theme.safe.x,
          top: 0,
          bottom: 170,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {spec.visual}
      </div>
    </AbsoluteFill>
  );
};

/**
 * Plain ground behind the words: under a drifting shape the eyebrow of a session
 * chapter falls below 4.5 to 1. It is drawn once for the whole run of beats, so
 * the shapes do not come back between two of them, and it fades out inside the
 * frame, so it leaves no edge across the shapes.
 */
const TextGround: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <AbsoluteFill
      style={{
        opacity: interpolate(frame, [0, 14], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: ease,
        }),
        background: `radial-gradient(ellipse 640px 560px at 380px 440px, ${theme.color.ground} 65%, ${theme.color.ground}00 100%)`,
      }}
    />
  );
};

/**
 * A tutorial chapter: a title card, then evenly divided beats.
 * The words come from `copy`; `visuals[i]` goes with beat `i`.
 * The visual for each beat gets its own local clock, so animations inside a
 * beat start when the beat does.
 */
export const Chapter: React.FC<{
  chapter: ChapterKey;
  visuals: React.ReactNode[];
}> = ({ chapter, visuals }) => {
  const { title, lead, beats } = copy.tutorial.chapters[chapter];
  assertVisualCount(chapter, visuals.length);
  const n = chapterNumber(chapter);
  const part = CHAPTER_PART[chapter];
  const per = beatFrames(chapter);
  const start = tutorialStarts()[chapter];

  return (
    <Frame name={`Chapter ${n}`} seed={`chapter-${n}`} part={part}>
      <Sequence
        durationInFrames={CHAPTER_INTRO_FRAMES}
        name="Chapter card"
        layout="none"
      >
        <ChapterIntro n={n} title={title} lead={lead} duration={CHAPTER_INTRO_FRAMES} part={part} />
      </Sequence>

      <Sequence from={beatStart(chapter, 0) - start} name="Text ground" layout="none">
        <TextGround />
      </Sequence>

      {beats.map((beat, i) => (
        <Sequence
          key={beat.heading}
          from={beatStart(chapter, i) - start}
          durationInFrames={per}
          name={beat.heading}
          layout="none"
        >
          <Beat
            spec={{ ...beat, visual: visuals[i] }}
            chapterLabel={`${n} · ${title}`}
            index={i}
            count={beats.length}
            duration={per}
            part={part}
          />
        </Sequence>
      ))}
    </Frame>
  );
};
