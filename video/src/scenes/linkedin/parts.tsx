import React from "react";
import { AbsoluteFill, Easing, interpolate, OffthreadVideo, spring, staticFile, useCurrentFrame } from "remotion";
import { theme } from "../../theme";
import { FPS } from "../../timeline";

export const EASE = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_MOVE = Easing.bezier(0.77, 0, 0.175, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Side margin, and what is left between the two. */
export const EDGE = 70;
export const INNER = 1080 - 2 * EDGE;

const pop = (frame: number, damping = 13) =>
  spring({ frame, fps: FPS, config: { damping, stiffness: 150, mass: 0.8 } });

/** Words that come up from behind a line, and leave over it. */
export const Title: React.FC<{ text: string; size?: number; color?: string; delay?: number; outAt?: number }> = ({
  text,
  size = 112,
  color = theme.color.white,
  delay = 0,
  outAt,
}) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.02, letterSpacing: -size * 0.032, color, textWrap: "balance" }}>
      {text.split(" ").map((word, i) => {
        const at = delay + i * 2.5;
        const y =
          interpolate(frame, [at, at + 16], [112, 0], { ...clamp, easing: EASE }) -
          (outAt === undefined
            ? 0
            : interpolate(frame, [outAt + i, outAt + i + 8], [0, 112], { ...clamp, easing: Easing.in(Easing.cubic) }));
        return (
          <React.Fragment key={i}>
            <span style={{ display: "inline-block", overflow: "hidden", padding: "0 0.05em 0.14em", margin: "0 -0.05em -0.14em" }}>
              <span style={{ display: "inline-block", translate: `0px ${y}%` }}>{word}</span>
            </span>{" "}
          </React.Fragment>
        );
      })}
    </div>
  );
};

/** Where the camera is over a take: its centre in the page's own pixels, and how close. */
export type Look = { at: number; x: number; y: number; zoom: number };

const TAKE = { width: 760, height: 795 };
const PHONE = { width: 375, height: 812 };

/** A close-up of a take from `scripts/record`. */
export const CloseUp: React.FC<{
  take: string;
  from?: number;
  rate?: number;
  width?: number;
  height: number;
  looks: Look[];
}> = ({ take, from = 0, rate = 1, width = INNER, height, looks }) => {
  const frame = useCurrentFrame();
  const along = (pick: (look: Look) => number) =>
    looks.length === 1
      ? pick(looks[0])
      : interpolate(frame, looks.map((l) => l.at), looks.map(pick), { ...clamp, easing: EASE_MOVE });
  const zoom = along((l) => l.zoom);
  /** The page's own point in the middle of the window, held so that no edge of the page shows. */
  const hold = (centre: number, window: number, page: number) =>
    Math.max(window / 2 / zoom, Math.min(page - window / 2 / zoom, centre));
  return (
    <div
      style={{
        width,
        height,
        position: "relative",
        overflow: "hidden",
        borderRadius: 34,
        backgroundColor: theme.color.ground,
        boxShadow: "0 50px 110px rgba(10, 8, 40, 0.42)",
      }}
    >
      <OffthreadVideo
        muted
        src={staticFile(`takes/${take}.mp4`)}
        trimBefore={from}
        playbackRate={rate}
        style={{
          position: "absolute",
          width: TAKE.width * zoom,
          maxWidth: "none",
          left: width / 2 - hold(along((l) => l.x), width, TAKE.width) * zoom,
          top: height / 2 - hold(along((l) => l.y), height, TAKE.height) * zoom,
        }}
      />
    </div>
  );
};

export const PhoneTake: React.FC<{ take: string; height: number; from?: number; rate?: number }> = ({
  take,
  height,
  from = 0,
  rate = 1,
}) => (
  <div
    style={{
      height,
      width: (height * PHONE.width) / PHONE.height,
      boxSizing: "content-box",
      border: `${height * 0.016}px solid #0e0c1c`,
      borderRadius: height * 0.066,
      overflow: "hidden",
      backgroundColor: theme.color.card,
      boxShadow: "0 50px 110px rgba(10, 8, 40, 0.5)",
    }}
  >
    <OffthreadVideo
      muted
      src={staticFile(`takes/${take}.mp4`)}
      trimBefore={from}
      playbackRate={rate}
      style={{ width: "100%", height: "100%" }}
    />
  </div>
);

/** Swings in from the depth, then keeps drifting a little so that it is never still. */
export const Swing: React.FC<{
  children: React.ReactNode;
  delay?: number;
  tilt?: number;
  turn?: number;
  style?: React.CSSProperties;
}> = ({ children, delay = 0, tilt = 16, turn = -12, style }) => {
  const frame = useCurrentFrame() - delay;
  const come = interpolate(frame, [0, 26], [1, 0], { ...clamp, easing: EASE });
  const drift = Math.sin(frame / 38);
  return (
    <div
      style={{
        ...style,
        transform: `perspective(1900px) translateY(${come * 900}px) rotateX(${come * tilt + drift * 1.2}deg) rotateY(${come * turn + drift * 2.2}deg) rotateZ(${come * 5}deg)`,
      }}
    >
      {children}
    </div>
  );
};

export const Pill: React.FC<{
  children: React.ReactNode;
  at: number;
  color: string;
  ground?: string;
  size?: number;
  tilt?: number;
  style?: React.CSSProperties;
}> = ({ children, at, color, ground = theme.color.white, size = 46, tilt = 0, style }) => {
  const frame = useCurrentFrame();
  const come = pop(frame - at, 11);
  return (
    <div
      style={{
        padding: `${size * 0.42}px ${size * 0.8}px`,
        borderRadius: 999,
        backgroundColor: ground,
        color,
        fontSize: size,
        fontWeight: 800,
        letterSpacing: -size * 0.02,
        whiteSpace: "nowrap",
        boxShadow: "0 18px 44px rgba(10, 8, 40, 0.3)",
        opacity: Math.min(1, come * 2),
        scale: `${come}`,
        rotate: `${tilt * come}deg`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const popIn = pop;

type Shape = "circle" | "hexagon";
const HEXAGON = "M50 3 L91 26.5 V73.5 L50 97 L9 73.5 V26.5 Z";

/** One colour from edge to edge, with two shapes of the logo turning in it. */
export const Ground: React.FC<{ color: string; shape: Shape; children: React.ReactNode }> = ({
  color,
  shape,
  children,
}) => {
  const frame = useCurrentFrame();
  const draw = (size: number, left: number, top: number, spin: number) => (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      style={{
        position: "absolute",
        left,
        top: top - frame * 0.35,
        rotate: `${frame * spin}deg`,
        scale: `${1 + Math.sin(frame / 50) * 0.04}`,
      }}
    >
      {shape === "circle" ? <circle cx="50" cy="50" r="48" fill="#fff" /> : <path d={HEXAGON} fill="#fff" />}
    </svg>
  );
  return (
    <AbsoluteFill style={{ backgroundColor: color, fontFamily: theme.font.sans, overflow: "hidden" }}>
      <AbsoluteFill style={{ opacity: 0.09 }}>
        {draw(980, 480, -260, 0.06)}
        {draw(760, -340, 820, -0.08)}
      </AbsoluteFill>
      {children}
    </AbsoluteFill>
  );
};

export const WIPE = 20;

/** The next colour opens from a point as a shape, over what was there. */
export const Wipe: React.FC<{ x: number; y: number; shape: Shape; children: React.ReactNode }> = ({
  x,
  y,
  shape,
  children,
}) => {
  const frame = useCurrentFrame();
  const r = interpolate(frame, [0, WIPE], [0, 1900], { ...clamp, easing: EASE_MOVE });
  const corners = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6 + (1 - r / 1900) * 0.8;
    return `${x + Math.cos(a) * r}px ${y + Math.sin(a) * r}px`;
  });
  return (
    <AbsoluteFill
      style={
        frame >= WIPE
          ? undefined
          : { clipPath: shape === "circle" ? `circle(${r}px at ${x}px ${y}px)` : `polygon(${corners.join(",")})` }
      }
    >
      {children}
    </AbsoluteFill>
  );
};
