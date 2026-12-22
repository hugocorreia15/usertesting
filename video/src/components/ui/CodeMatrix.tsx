import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { EASE_OUT, theme } from "../../theme";
import { Card } from "../Card";

const ease = Easing.bezier(...EASE_OUT);

const CODES = [
  { label: "Wayfinding confusion", color: theme.color.danger },
  { label: "Label misread", color: theme.color.warning },
  { label: "Expected undo", color: theme.color.primary },
  { label: "Praised speed", color: theme.color.markHesitation },
];

const COUNTS = [
  [3, 0, 2, 1, 4, 0],
  [1, 2, 0, 0, 1, 2],
  [0, 1, 1, 3, 0, 1],
  [2, 2, 1, 0, 2, 3],
];

/** Codes against sessions: the pattern across participants, made visible. */
export const CodeMatrix: React.FC<{ delay?: number; cell?: number }> = ({
  delay = 0,
  cell = 78,
}) => {
  const frame = useCurrentFrame();
  const labelW = 400;

  return (
    <Card delay={delay} name="Frequency matrix" style={{ padding: 44 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 26 }}>
        Codes by session
      </div>
      <div style={{ display: "flex", marginLeft: labelW, marginBottom: 14 }}>
        {COUNTS[0].map((_, c) => (
          <div
            key={c}
            style={{
              width: cell,
              textAlign: "center",
              fontSize: 22,
              fontWeight: 700,
              fontFamily: theme.font.mono,
              color: theme.color.inkMuted,
              opacity: interpolate(frame, [delay, delay + 16], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: ease,
              }),
            }}
          >
            S{c + 1}
          </div>
        ))}
      </div>

      {CODES.map((code, r) => (
        <div key={code.label} style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              width: labelW,
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontSize: 24,
              fontWeight: 600,
              paddingRight: 24,
              opacity: interpolate(
                frame,
                [delay + r * 10, delay + r * 10 + 18],
                [0, 1],
                {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                  easing: ease,
                },
              ),
            }}
          >
            <span
              style={{
                width: 16,
                height: 16,
                borderRadius: 5,
                backgroundColor: code.color,
                flexShrink: 0,
              }}
            />
            {code.label}
          </div>

          {COUNTS[r].map((v, c) => {
            const start = delay + 12 + r * 10 + c * 5;
            const pop = interpolate(frame, [start, start + 18], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: ease,
            });
            return (
              <div
                key={c}
                style={{
                  width: cell,
                  height: cell,
                  padding: 5,
                  boxSizing: "border-box",
                  opacity: pop,
                }}
              >
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: theme.radius.sm,
                    // The tint stops at 0.6, so that the number in ink reads on every code.
                    backgroundColor:
                      v === 0
                        ? theme.color.ground
                        : `color-mix(in srgb, ${code.color} ${12 + v * 12}%, ${theme.color.card})`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: theme.font.mono,
                    fontSize: 24,
                    fontWeight: 700,
                    color: v === 0 ? theme.color.inkMuted : theme.color.ink,
                  }}
                >
                  {v}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </Card>
  );
};
