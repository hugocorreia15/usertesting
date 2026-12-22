import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { EASE_OUT, theme } from "../../theme";
import { Card, Chip } from "../Card";
import { usePart } from "../Frame";
import { DEMO } from "../../demo";

const ease = Easing.bezier(...EASE_OUT);

const fadeIn = (frame: number, start: number, span = 18) =>
  interpolate(frame, [start, start + span], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: ease,
  });

/** A protocol moving through review, and what each state permits. */
export const ReviewFlow: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 1000,
}) => {
  const frame = useCurrentFrame();
  const part = usePart();
  const states = [
    { label: "Draft", note: "the team is writing it", tone: theme.color.inkMuted },
    { label: "Awaiting review", note: "the instructor reads it", tone: part.strong },
    { label: "Approved", note: "join links can be created", tone: theme.part.participants.strong },
  ];

  return (
    <Card name="Review" delay={delay} style={{ width, padding: 40 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 26 }}>
        From draft to approved
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {states.map((s, i) => (
          <React.Fragment key={s.label}>
            <div
              style={{
                flex: 1,
                padding: "24px 20px",
                borderRadius: theme.radius.md,
                border: `2px solid ${s.tone}`,
                backgroundColor: theme.color.ground,
                opacity: fadeIn(frame, delay + 16 + i * 18),
              }}
            >
              <div style={{ fontSize: 28, fontWeight: 700, color: s.tone }}>{s.label}</div>
              <div style={{ fontSize: 19, color: theme.color.inkMuted, marginTop: 6 }}>
                {s.note}
              </div>
            </div>
            {i < states.length - 1 && (
              <div
                style={{
                  fontSize: 30,
                  color: theme.color.inkSoft,
                  opacity: fadeIn(frame, delay + 26 + i * 18),
                }}
              >
                →
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      <div
        style={{
          marginTop: 26,
          padding: "20px 22px",
          borderRadius: theme.radius.md,
          backgroundColor: part.soft,
          fontSize: 21,
          color: part.ink,
          opacity: fadeIn(frame, delay + 74),
        }}
      >
        Sessions run before approval are marked <strong>Pilot</strong> and left
        out of the results.
      </div>
    </Card>
  );
};

/** The consent text as the participant sees it, built from ticked clauses. */
export const ConsentBuilder: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 1000,
}) => {
  const frame = useCurrentFrame();
  const part = usePart();
  const clauses = [
    "Taking part is voluntary",
    "They may stop at any time",
    "We are testing the system, not them",
    "Results are reported without names",
  ];

  return (
    <Card name="Consent" delay={delay} style={{ width, padding: 40 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 6 }}>
        The parts of a consent text
      </div>
      <div style={{ fontSize: 21, color: theme.color.inkMuted, marginBottom: 24 }}>
        Most of it is the same in every study
      </div>

      <div style={{ display: "flex", gap: 26 }}>
        <div style={{ flex: 1 }}>
          {clauses.map((c, i) => (
            <div
              key={c}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: "13px 0",
                fontSize: 21,
                opacity: fadeIn(frame, delay + 16 + i * 12),
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  backgroundColor: part.strong,
                  color: theme.color.white,
                  fontSize: 18,
                  fontWeight: 800,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ✓
              </div>
              {c}
            </div>
          ))}
        </div>

        <div
          style={{
            flex: 1.15,
            padding: "22px 24px",
            borderRadius: theme.radius.md,
            backgroundColor: theme.color.ground,
            border: `1px solid ${theme.color.border}`,
            opacity: fadeIn(frame, delay + 62),
          }}
        >
          <div
            style={{
              fontSize: 16,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: 1,
              color: theme.color.inkMuted,
              marginBottom: 12,
            }}
          >
            What a participant will read
          </div>
          <div style={{ fontSize: 20, lineHeight: 1.5, color: theme.color.ink }}>
            {DEMO.consentPurpose} Taking part is
            voluntary. You may stop at any time, without giving a reason. We are
            testing the system, not you. Results are reported without your name.
          </div>
        </div>
      </div>
    </Card>
  );
};

/** The three questions, in the app's own words. */
export const ReflectionCard: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 900,
}) => {
  const frame = useCurrentFrame();
  const prompts = [
    "What happened that you did not expect?",
    "What would you change in the protocol before the next session?",
    "What did you say or do that may have led the participant?",
  ];

  return (
    <Card name="Reflection" delay={delay} style={{ width, padding: 40 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 6 }}>
        Reflection
      </div>
      <div style={{ fontSize: 21, color: theme.color.inkMuted, marginBottom: 26 }}>
        A private draft until you submit it
      </div>
      {prompts.map((p, i) => (
        <div
          key={p}
          style={{
            padding: "18px 22px",
            marginBottom: 12,
            borderRadius: theme.radius.md,
            border: `1px solid ${theme.color.border}`,
            backgroundColor: theme.color.ground,
            fontSize: 23,
            opacity: fadeIn(frame, delay + 18 + i * 16),
          }}
        >
          {p}
        </div>
      ))}
    </Card>
  );
};

/** One row per project: what each team has actually produced. */
export const ClassTable: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 1020,
}) => {
  const frame = useCurrentFrame();
  const cols = ["Inspection", "Protocol", "Review", "Sessions", "Consent", "Reflected"];
  const rows = [
    { team: DEMO.classTeams[0], cells: ["Merged, 31%", "Clear", "Approved", "6", "6/6", "6/6"], flag: null },
    { team: DEMO.classTeams[1], cells: ["3 of 4 in", "1 warning", "Waiting", "2", "2/2", "1/2"], flag: "Waiting for your review" },
    { team: DEMO.classTeams[2], cells: ["None", "2 warnings", "Off", "4", "1/4", "0/4"], flag: "1 session without consent" },
  ];

  return (
    <Card name="Class" delay={delay} style={{ width, padding: 36 }}>
      <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 22 }}>Class overview</div>

      <div style={{ display: "flex", gap: 10, paddingBottom: 12, opacity: fadeIn(frame, delay + 12) }}>
        <div style={{ width: 190, fontSize: 17, fontWeight: 700, color: theme.color.inkMuted }}>
          PROJECT
        </div>
        {cols.map((c, j) => (
          <div
            key={c}
            style={{
              // "Merged, 31%" is the one long cell.
              flex: j === 0 ? 1.35 : 1,
              fontSize: 17,
              fontWeight: 700,
              color: theme.color.inkMuted,
              textTransform: "uppercase",
            }}
          >
            {c}
          </div>
        ))}
      </div>

      {rows.map((r, i) => (
        <div
          key={r.team}
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            padding: "16px 0",
            borderTop: `1px solid ${theme.color.border}`,
            opacity: fadeIn(frame, delay + 22 + i * 16),
          }}
        >
          <div style={{ width: 190 }}>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{r.team}</div>
            {r.flag && (
              <div style={{ fontSize: 16, color: theme.color.warningInk, marginTop: 4 }}>
                {r.flag}
              </div>
            )}
          </div>
          {r.cells.map((cell, j) => (
            <div
              key={j}
              style={{
                flex: j === 0 ? 1.35 : 1,
                fontSize: 20,
                color:
                  cell.includes("warning") || cell === "None" || cell.startsWith("1/4") || cell.startsWith("0/")
                    ? theme.color.warningInk
                    : theme.color.ink,
              }}
            >
              {cell}
            </div>
          ))}
        </div>
      ))}

    </Card>
  );
};

/** What a model proposed, each with the button that accepts it. */
export const SuggestionCard: React.FC<{ delay?: number; width?: number }> = ({
  delay = 0,
  width = 1000,
}) => {
  const frame = useCurrentFrame();
  const groups = [
    { title: DEMO.suggestions[0], meta: "3 sessions, H2, severity 3" },
    { title: DEMO.suggestions[1], meta: "2 sessions, H6, severity 2" },
  ];

  return (
    <Card name="Suggestions" delay={delay} style={{ width, padding: 38 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 6 }}>
        <div style={{ fontSize: 30, fontWeight: 700 }}>What these sessions point to</div>
        <Chip delay={delay + 10} size={16}>
          proposed
        </Chip>
      </div>
      <div style={{ fontSize: 21, color: theme.color.inkMuted, marginBottom: 24 }}>
        Each one shows how many sessions it draws on
      </div>

      {groups.map((g, i) => (
        <div
          key={g.title}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 20,
            padding: "18px 22px",
            marginBottom: 12,
            borderRadius: theme.radius.md,
            border: `1px solid ${theme.color.border}`,
            backgroundColor: theme.color.ground,
            opacity: fadeIn(frame, delay + 20 + i * 16),
          }}
        >
          <div>
            <div style={{ fontSize: 23, fontWeight: 600 }}>{g.title}</div>
            <div style={{ fontSize: 18, color: theme.color.inkMuted, marginTop: 4 }}>
              {g.meta}
            </div>
          </div>
          <div
            style={{
              padding: "10px 20px",
              borderRadius: theme.radius.sm,
              border: `1px solid ${theme.color.border}`,
              fontSize: 19,
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            Accept
          </div>
        </div>
      ))}
    </Card>
  );
};
