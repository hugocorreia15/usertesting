import React from "react";
import {
  CanvasImage,
  Easing,
  Interactive,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type { Region, ShotSpec } from "../shots";
import { EASE_OUT, theme } from "../theme";
import { Callout } from "./Callout";
import { usePart } from "./Frame";

const ease = Easing.bezier(...EASE_OUT);

/** Source captures are 1440x900. */
export const SOURCE = { width: 1440, height: 900 };
const ASPECT = SOURCE.width / SOURCE.height;

/** How much a picture is enlarged for `region` to fill `width`. */
export const pictureScale = (region: Region, width: number) => width / (region.w * SOURCE.width);

/** The part of a picture inside `region`, `width` wide. The parent clips the rest. */
export const Picture: React.FC<{ file: string; region: Region; width: number }> = ({ file, region, width }) => {
  const scale = pictureScale(region, width);
  return (
    <CanvasImage
      src={staticFile(file)}
      style={{
        position: "absolute",
        width: SOURCE.width * scale,
        height: SOURCE.height * scale,
        left: -region.x * SOURCE.width * scale,
        top: -region.y * SOURCE.height * scale,
      }}
    />
  );
};

/**
 * A real product screenshot in a browser shell, with a slow move between two
 * regions. Cropping to a region is how a callout gets to fill the frame.
 */
export const Screenshot: React.FC<{
  /** An entry of `SHOTS`, or a picture outside the walkthrough's chapters. */
  shot: Omit<ShotSpec, "chapter" | "beat">;
  width: number;
  children?: React.ReactNode;
  name?: string;
}> = ({ shot, width, children, name = "Screenshot" }) => {
  const { file, from, to, duration, delay, url, annotations = [] } = shot;
  const frame = useCurrentFrame();
  const target = to ?? from;
  const ring = usePart().strong;

  const t = interpolate(frame, [delay, delay + duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.4, 0, 0.2, 1),
  });

  const region = {
    x: from.x + (target.x - from.x) * t,
    y: from.y + (target.y - from.y) * t,
    w: from.w + (target.w - from.w) * t,
  };

  const shellH = width / ASPECT;
  const chrome = Math.max(34, width * 0.036);

  return (
    <Interactive.Div
      name={name}
      style={{
        width,
        borderRadius: theme.radius.lg,
        overflow: "hidden",
        backgroundColor: theme.color.card,
        border: `1px solid ${theme.color.border}`,
        boxShadow: theme.shadow.lift,
        opacity: interpolate(frame, [delay, delay + 20], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: ease,
        }),
        scale: interpolate(frame, [delay, delay + 30], [0.965, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: ease,
        }),
      }}
    >
      <div
        style={{
          height: chrome,
          backgroundColor: theme.color.sidebar,
          borderBottom: `1px solid ${theme.color.border}`,
          display: "flex",
          alignItems: "center",
          gap: chrome * 0.22,
          paddingLeft: chrome * 0.44,
        }}
      >
        {["#f87171", "#fbbf24", "#34d399"].map((c) => (
          <div
            key={c}
            style={{
              width: chrome * 0.22,
              height: chrome * 0.22,
              borderRadius: "50%",
              backgroundColor: c,
            }}
          />
        ))}
        <div
          style={{
            marginLeft: chrome * 0.5,
            height: chrome * 0.56,
            padding: `0 ${chrome * 0.6}px`,
            borderRadius: theme.radius.pill,
            backgroundColor: theme.color.card,
            border: `1px solid ${theme.color.border}`,
            display: "flex",
            alignItems: "center",
            fontSize: chrome * 0.36,
            color: theme.color.inkMuted,
            fontWeight: 500,
          }}
        >
          {url}
        </div>
      </div>

      <div style={{ position: "relative", width, height: shellH, overflow: "hidden" }}>
        <Picture file={file} region={region} width={width} />
        {annotations.map((a, i) => (
          <Callout
            key={a.label ?? i}
            x={((a.x - region.x) / region.w) * 100}
            y={((a.y - region.y) / region.w) * 100}
            w={(a.w / region.w) * 100}
            h={(a.h / region.w) * 100}
            label={a.label}
            delay={a.delay ?? 0}
            color={a.color ?? ring}
            labelSide={a.labelSide}
            labelAlign={a.labelAlign}
            fadeOutAt={a.fadeOutAt}
          />
        ))}
        {children}
      </div>
    </Interactive.Div>
  );
};
