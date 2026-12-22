import React, { useId } from "react";
import {
  Easing,
  Interactive,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { LOGO_ASSEMBLED, logoShapeScale } from "../logo";
import { EASE_OUT, theme } from "../theme";
import { copy } from "../copy/en";

const ease = Easing.bezier(...EASE_OUT);

/**
 * `public/logo.svg`, drawn inline: the three shapes and the A cut out of them.
 * With `assembleAt` the shapes spring in 8 frames apart, then the A is cut.
 */
export const LogoMark: React.FC<{
  size: number;
  assembleAt?: number;
  style?: React.CSSProperties;
}> = ({ size, assembleAt, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const mask = `logo-a-${useId().replace(/[^\w-]/g, "")}`;

  const shape = (order: number): React.CSSProperties => ({
    scale:
      assembleAt === undefined
        ? 1
        : logoShapeScale(frame - assembleAt, order, (at) =>
            spring({ frame: at, fps, config: { damping: 14 } }),
          ),
    transformBox: "fill-box",
    transformOrigin: "center",
  });

  const cut =
    assembleAt === undefined
      ? 7
      : interpolate(frame, [assembleAt + LOGO_ASSEMBLED - 12, assembleAt + LOGO_ASSEMBLED], [0, 7], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: ease,
        });

  return (
    <svg viewBox="0 0 64 64" width={size} height={size} style={{ flexShrink: 0, ...style }}>
      <mask id={mask}>
        <rect width="64" height="64" fill="#fff" />
        <path
          d="M19 49L32 18L45 49M24 39H40"
          fill="none"
          stroke="#000"
          strokeWidth={cut}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <g mask={`url(#${mask})`}>
        <circle cx="32" cy="19" r="17" fill="#0d9488" style={shape(0)} />
        <path
          d="M17 26L31 34V52L17 60L3 52V34Z"
          fill="#4f46e5"
          stroke="#4f46e5"
          strokeWidth="4"
          strokeLinejoin="round"
          style={shape(1)}
        />
        <circle cx="46" cy="44" r="17" fill="#c2410c" style={shape(2)} />
      </g>
    </svg>
  );
};

/** Mark plus wordmark, as in the app header. */
export const LogoLockup: React.FC<{
  size?: number;
  delay?: number;
  name?: string;
}> = ({ size = 120, delay = 0, name = "Logo" }) => {
  const frame = useCurrentFrame();

  return (
    <Interactive.Div
      name={name}
      style={{
        display: "flex",
        alignItems: "center",
        gap: size * 0.3,
        opacity: interpolate(frame, [delay, delay + 20], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: ease,
        }),
      }}
    >
      <LogoMark size={size} assembleAt={delay} />
      <div
        style={{
          fontSize: size * 0.86,
          fontWeight: 700,
          letterSpacing: "-0.01em",
          color: theme.color.ink,
          translate: `${interpolate(frame, [delay + 6, delay + 38], [-18, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: ease,
          })}px 0px`,
        }}
      >
        {copy.brand.name}
      </div>
    </Interactive.Div>
  );
};
