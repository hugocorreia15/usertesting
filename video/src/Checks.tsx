import React from "react";
import { AbsoluteFill, Freeze, Sequence, useCurrentFrame } from "remotion";
import { checkFrames } from "./checks";
import { theme } from "./theme";
import { FPS } from "./timeline";
import { Tutorial } from "./Tutorial";

const clock = (frame: number) => {
  const seconds = Math.floor(frame / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** Frame `i` is the Tutorial held at the i-th check frame, with its name on it. */
export const HighlightStills: React.FC = () => {
  const check = checkFrames()[useCurrentFrame()];

  return (
    <AbsoluteFill>
      {/* Not `<Freeze frame={check.frame}>`: Remotion clamps the timeline position
          to this composition, which is only as long as the list. A negative
          `from` moves the Tutorial's clock forward without moving the timeline.

          One thing differs from playback: a Sequence still running at this frame
          reads useVideoConfig().durationInFrames as at most the list's length plus
          check.frame minus its own start, which can be less than its real length.
          Nothing animates from that value; anything that does will look different
          in a still. */}
      <Freeze frame={0}>
        <Sequence from={-check.frame} layout="none">
          <Tutorial />
        </Sequence>
      </Freeze>
      <div
        style={{
          position: "absolute",
          left: 12,
          top: 12,
          padding: "4px 12px",
          fontFamily: theme.font.mono,
          fontSize: 22,
          color: theme.color.white,
          backgroundColor: "rgba(0, 0, 0, 0.75)",
        }}
      >
        {check.id} · {clock(check.frame)}
      </div>
    </AbsoluteFill>
  );
};
