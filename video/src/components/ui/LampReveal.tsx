import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { LAMP_BULB, type ShotSpec } from "../../shots";
import { Picture, pictureScale, Screenshot, SOURCE } from "../Screenshot";

/** The app's own change of theme: `reveal-in` in `src/index.css`, 450 ms with `--ease-move`. */
const REVEAL_FRAMES = 14;
const EASE_MOVE = Easing.bezier(0.77, 0, 0.175, 1);

/** The light page, then the dark one spreading over it from the bulb. The view itself stays still. */
export const LampReveal: React.FC<{ shot: ShotSpec; width: number; revealAt: number }> = ({
  shot,
  width,
  revealAt,
}) => {
  const frame = useCurrentFrame();
  const { dark, from } = shot;
  if (!dark) throw new Error(`${shot.file} has no dark picture`);

  const scale = pictureScale(from, width);
  const height = width / (SOURCE.width / SOURCE.height);
  const x = (LAMP_BULB.x - from.x) * SOURCE.width * scale;
  const y = (LAMP_BULB.y - from.y) * SOURCE.height * scale;
  const farthest = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const r = interpolate(frame, [revealAt, revealAt + REVEAL_FRAMES], [0, farthest], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_MOVE,
  });

  return (
    <Screenshot shot={shot} width={width} name="Lamp">
      <AbsoluteFill style={{ clipPath: `circle(${r}px at ${x}px ${y}px)` }}>
        <Picture file={dark} region={from} width={width} />
      </AbsoluteFill>
    </Screenshot>
  );
};
