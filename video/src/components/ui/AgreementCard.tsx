import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { EASE_OUT, theme } from "../../theme";
import { Card } from "../Card";

const ease = Easing.bezier(...EASE_OUT);

/** The figures the app shows, for 5 shared tasks: kappa, then exact matches and the mean difference. */
const ROWS = [
  { metric: "Completion, kappa", value: "κ = 0.78", note: "Substantial" },
  { metric: "Actions, exact match", value: "60%", note: "MAD 0.6" },
  { metric: "Errors, exact match", value: "80%", note: "MAD 0.2" },
  { metric: "SEQ, exact match", value: "60%", note: "MAD 0.4" },
];

/** Two raters, scored independently, compared. */
export const AgreementCard: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 760,
}) => {
  const frame = useCurrentFrame();

  return (
    <Card name="Agreement" delay={delay} style={{ width, padding: 38 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 10 }}>
        Inter-rater agreement
      </div>
      <div
        style={{
          fontSize: 22,
          fontWeight: 500,
          color: theme.color.inkMuted,
          marginBottom: 28,
        }}
      >
        The evaluator and a co-rater, same session
      </div>

      {ROWS.map((row, i) => {
        const start = delay + 16 + i * 12;
        return (
          <div
            key={row.metric}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "18px 0",
              borderTop: i === 0 ? "none" : `1px solid ${theme.color.border}`,
              opacity: interpolate(frame, [start, start + 18], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: ease,
              }),
            }}
          >
            <span style={{ fontSize: 25, fontWeight: 600 }}>{row.metric}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <span
                style={{
                  fontFamily: theme.font.mono,
                  fontSize: 26,
                  fontWeight: 700,
                  color: theme.color.ink,
                }}
              >
                {row.value}
              </span>
              <span
                style={{
                  width: 150,
                  fontSize: 20,
                  fontWeight: 500,
                  color: theme.color.inkMuted,
                }}
              >
                {row.note}
              </span>
            </span>
          </div>
        );
      })}
    </Card>
  );
};
