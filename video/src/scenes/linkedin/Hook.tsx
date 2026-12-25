import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { LogoMark } from "../../components/Logo";
import { Questionnaire, Spreadsheet, Stopwatch } from "../../components/ui/LegacyTools";
import { copy } from "../../copy/en";
import { theme } from "../../theme";
import { clamp, EASE, EASE_MOVE, EDGE, INNER, popIn, Title } from "./parts";

export const HOOK = 210;

const PULL = 104;
const LIT = 116;
/** The app's dark theme (`.dark` in `src/index.css`). */
const DARK = { ground: "#0e0c1c", bulb: "#4a4766" };
const LAMP = { width: 230, bulbY: 115 };

const TOOLS = [
  { Tool: Spreadsheet, size: 440, x: 40, y: 870, tilt: -9 },
  { Tool: Questionnaire, size: 400, x: 640, y: 890, tilt: 11 },
  { Tool: Stopwatch, size: 330, x: 390, y: 1000, tilt: -4 },
];

/** The lamp of the app's header (`lamp-toggle.tsx`), hung from the top of the frame. */
const Lamp: React.FC<{ lit: boolean; pull: number }> = ({ lit, pull }) => (
  <svg
    viewBox="0 0 32 40"
    width={LAMP.width}
    height={(LAMP.width * 40) / 32}
    style={{ position: "absolute", left: "50%", top: 0, translate: "-50% 0px", overflow: "visible" }}
  >
    <path d="M16 0v4" stroke={lit ? theme.color.ink : "#777"} />
    <rect x="12" y="4" width="8" height="4" rx="1" fill={lit ? theme.color.ink : "#666"} />
    <path d="M12 8C12 8 9 12 9 16c0 4 3 6 7 6s7-2 7-6c0-4-3-8-3-8z" fill={lit ? "#fff" : DARK.bulb} />
    <path d="M14 18l.5-6 1.5 3 1.5-3 .5 6" fill="none" stroke={theme.color.warningInk} opacity={lit ? 1 : 0.4} />
    <g style={{ translate: `0px ${pull}px` }}>
      <path d="M16 22v10" stroke={lit ? theme.color.ink : "#777"} strokeWidth={1.2} />
      <circle cx="16" cy="32.5" r="2.2" fill={lit ? theme.color.ink : "#888"} />
    </g>
  </svg>
);

/** The old way in the dark, then somebody turns the lamp on. */
export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const c = copy.linkedin;
  const light = interpolate(frame, [LIT, LIT + 20], [0, 1500], { ...clamp, easing: EASE_MOVE });
  const pull = interpolate(frame, [PULL, LIT, LIT + 6, LIT + 12], [0, 6, -1.5, 0], { ...clamp, easing: EASE });

  return (
    <AbsoluteFill style={{ backgroundColor: DARK.ground, fontFamily: theme.font.sans }}>
      {/* Whole from the first frame: it is also the picture the feed shows before the video plays. */}
      <div style={{ position: "absolute", left: EDGE, top: 312, width: INNER }}>
        <Title text={c.hook} size={116} delay={-60} />
      </div>
      {TOOLS.map(({ Tool, size, x, y, tilt }, i) => {
        const knock = Math.sin(Math.max(0, frame - 18 - i * 12) / 3) * Math.exp(-Math.max(0, frame - 18 - i * 12) / 12);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y + Math.sin(frame / 22 + i * 2) * 10,
              rotate: `${tilt + knock * 9}deg`,
            }}
          >
            <Tool size={size} />
          </div>
        );
      })}

      <AbsoluteFill
        style={{
          backgroundColor: theme.color.lamp,
          clipPath: `circle(${light}px at 540px ${LAMP.bulbY}px)`,
          alignItems: "center",
          justifyContent: "center",
          color: theme.color.ink,
        }}
      >
        <div
          style={{
            width: 330,
            height: 330,
            borderRadius: 84,
            backgroundColor: theme.color.white,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginTop: 150,
            scale: `${popIn(frame - LIT - 8)}`,
            boxShadow: "0 30px 70px rgba(120, 70, 0, 0.28)",
          }}
        >
          <LogoMark size={230} assembleAt={LIT + 14} />
        </div>
        <div style={{ marginTop: 40, textAlign: "center" }}>
          <Title text={copy.brand.name} size={210} color={theme.color.ink} delay={LIT + 22} />
        </div>
        <div style={{ marginTop: 26, width: 820, textAlign: "center" }}>
          <Title text={c.reveal} size={68} color={theme.color.ink} delay={LIT + 34} />
        </div>
      </AbsoluteFill>
      <Lamp lit={frame >= LIT} pull={pull} />
    </AbsoluteFill>
  );
};
