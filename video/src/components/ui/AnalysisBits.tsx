import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { EASE_OUT, theme } from "../../theme";
import { Card } from "../Card";
import { usePart } from "../Frame";
import { BarChart } from "./BarChart";
import { DEMO } from "../../demo";

const ease = Easing.bezier(...EASE_OUT);

const fadeUp = (frame: number, start: number) => ({
  opacity: interpolate(frame, [start, start + 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: ease,
  }),
  translate: `0px ${interpolate(frame, [start, start + 28], [22, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: ease,
  })}px`,
});

/** A template's code book: colored codes with their definitions. */
export const CodeBook: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();

  const codes = [
    {
      label: "Wayfinding confusion",
      color: theme.color.danger,
      def: "Participant cannot locate the next step",
    },
    {
      label: "Label misread",
      color: theme.color.warning,
      def: "A control's wording is read as something else",
    },
    {
      label: "Expected undo",
      color: theme.color.primary,
      def: "Participant looks for a way to reverse an action",
    },
    {
      label: "Praised speed",
      color: theme.color.markHesitation,
      def: "Positive remark about responsiveness",
    },
  ];

  return (
    <Card delay={delay} name="Code book" style={{ padding: 44, width: 900 }}>
      <div style={{ fontSize: 32, fontWeight: 700, marginBottom: 28 }}>
        Code book
      </div>
      {codes.map((c, i) => (
        <div
          key={c.label}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 22,
            padding: "22px 0",
            borderTop: i === 0 ? "none" : `1px solid ${theme.color.border}`,
            ...fadeUp(frame, delay + 14 + i * 12),
          }}
        >
          <span
            style={{
              width: 20,
              height: 20,
              borderRadius: 6,
              backgroundColor: c.color,
              flexShrink: 0,
            }}
          />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 27, fontWeight: 700 }}>{c.label}</div>
            <div
              style={{
                fontSize: 21,
                fontWeight: 500,
                color: theme.color.inkMuted,
                marginTop: 4,
              }}
            >
              {c.def}
            </div>
          </div>
        </div>
      ))}
    </Card>
  );
};

/** Any titled chart exports as a 3x PNG or an SVG, sized for a paper figure. */
export const ChartExportCard: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();
  const part = usePart();

  return (
    <Card delay={delay} name="Chart export" style={{ padding: 44, width: 900 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 30,
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 700 }}>Average time per task</div>
        <div style={{ display: "flex", gap: 14 }}>
          {["PNG 3x", "SVG"].map((label, i) => (
            <div
              key={label}
              style={{
                padding: "14px 24px",
                borderRadius: theme.radius.pill,
                border: `2px solid ${part.strong}`,
                color: part.strong,
                fontSize: 21,
                fontWeight: 700,
                ...fadeUp(frame, delay + 40 + i * 10),
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>

      <BarChart
        width={812}
        height={280}
        delay={delay + 10}
        unit="s"
        bars={DEMO.taskTimes.map((value, i) => ({ label: `Task ${i + 1}`, value }))}
      />
    </Card>
  );
};

/** Owner, member, and student, and what each one can see. */
export const RoleCards: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();

  const roles = [
    {
      role: "Owner",
      color: theme.color.primary,
      can: ["Create groups and projects", "Invite and set roles", "See every project"],
    },
    {
      role: "Member",
      color: theme.part.analytics.strong,
      can: ["Edit shared templates", "Read every shared session", "Tag and code answers"],
    },
    {
      role: "Student",
      color: theme.part.participants.strong,
      can: ["Full edit on assigned projects", "Read those sessions", "The rest stays hidden"],
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22, width: 900 }}>
      {roles.map((r, i) => (
        <div
          key={r.role}
          style={{
            padding: 32,
            borderRadius: theme.radius.lg,
            backgroundColor: theme.color.card,
            border: `1px solid ${theme.color.border}`,
            borderLeft: `8px solid ${r.color}`,
            boxShadow: theme.shadow.card,
            ...fadeUp(frame, delay + i * 14),
          }}
        >
          <div style={{ fontSize: 30, fontWeight: 700, color: r.color }}>
            {r.role}
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              marginTop: 16,
            }}
          >
            {r.can.map((c) => (
              <span
                key={c}
                style={{
                  fontSize: 20,
                  fontWeight: 600,
                  padding: "9px 16px",
                  borderRadius: theme.radius.pill,
                  backgroundColor: theme.color.sidebar,
                  color: theme.color.inkMuted,
                }}
              >
                {c}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/** Observer notes, each with the task it was written in. */
export const ObserverCard: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();

  return (
    <Card delay={delay} name="Observer notes" style={{ padding: 44, width: 880 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          marginBottom: 26,
        }}
      >
        <span
          style={{
            width: 14,
            height: 14,
            borderRadius: "50%",
            backgroundColor: theme.color.danger,
            opacity: 0.5 + 0.5 * Math.sin(frame / 8),
          }}
        />
        <span style={{ fontSize: 30, fontWeight: 700 }}>Observer notes</span>
        <span
          style={{
            marginLeft: "auto",
            fontSize: 20,
            fontWeight: 700,
            padding: "8px 16px",
            borderRadius: theme.radius.pill,
            backgroundColor: theme.color.sidebar,
            color: theme.color.inkMuted,
          }}
        >
          read only
        </span>
      </div>

      {DEMO.observerNotes.map((n, i) => (
        <div
          key={n.task}
          style={{
            display: "flex",
            gap: 22,
            padding: "20px 0",
            borderTop: i === 0 ? "none" : `1px solid ${theme.color.border}`,
            ...fadeUp(frame, delay + 18 + i * 20),
          }}
        >
          <span
            style={{
              fontSize: 24,
              fontWeight: 700,
              whiteSpace: "nowrap",
              color: theme.color.inkMuted,
            }}
          >
            Task {n.task}
          </span>
          <span style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.35 }}>
            {n.text}
          </span>
        </div>
      ))}
    </Card>
  );
};

/** What someone who watches a running session sees: its current task, and a box for a note. */
export const WatchCard: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();
  const task = DEMO.liveTask;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 26, width: 880 }}>
      <Card delay={delay} name="Current task" style={{ padding: 44 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 26 }}>
          <span style={{ fontSize: 30, fontWeight: 700 }}>
            Task {task.n} of {task.of}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 22, color: theme.color.inkMuted }}>
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                backgroundColor: theme.color.success,
                opacity: 0.6 + 0.4 * Math.sin(frame / 8),
              }}
            />
            Live
          </span>
        </div>
        <div style={{ fontSize: 28, fontWeight: 600 }}>{task.title}</div>
        <div style={{ fontSize: 24, color: theme.color.inkMuted, marginTop: 10 }}>{task.body}</div>
      </Card>

      <Card delay={delay + 18} name="New note" style={{ padding: 44 }}>
        <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 24 }}>Observer Notes</div>
        <div
          style={{
            height: 130,
            padding: "20px 24px",
            borderRadius: theme.radius.md,
            border: `1px solid ${theme.color.border}`,
            fontSize: 24,
            color: theme.color.inkMuted,
          }}
        >
          Add a note for task {task.n}...
        </div>
      </Card>
    </div>
  );
};
