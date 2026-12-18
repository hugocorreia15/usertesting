import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { COLORS, CHART_TOOLTIP_PROPS } from "@/lib/chart-constants";
import { calculateSusScore, getSusLabel } from "@/lib/sus";
import {
  computeSessionAverages,
  describeMissingMeasures,
  sessionMeasurements,
} from "@/lib/metrics";
import type { TestSessionWithRelations } from "@/types";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ExternalLink } from "lucide-react";
import { participantName } from "@/lib/participant-name";

interface TemplateSessionsTabProps {
  sessions: TestSessionWithRelations[];
}

function CompletionDonut({ session }: { session: TestSessionWithRelations }) {
  const results = session.task_results.filter(
    (r) => !r.template_tasks.is_practice,
  );
  const success = results.filter((r) => r.completion_status === "success").length;
  const partial = results.filter((r) => r.completion_status === "partial").length;
  const failure = results.filter((r) => r.completion_status === "failure").length;
  const remaining = results.length - success - partial - failure;

  const data = [
    { name: "Success", value: success, color: COLORS.success },
    { name: "Partial", value: partial, color: COLORS.partial },
    { name: "Failure", value: failure, color: COLORS.failure },
    { name: "Pending", value: remaining, color: COLORS.skipped },
  ].filter((d) => d.value > 0);

  if (data.length === 0) {
    return (
      <div className="flex h-[150px] items-center justify-center text-xs text-muted-foreground">
        No task data
      </div>
    );
  }

  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">Completion</p>
      <ResponsiveContainer width="100%" height={108}>
        <PieChart>
          <Pie isAnimationActive={false}
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={30}
            outerRadius={50}
            dataKey="value"
            nameKey="name"
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip {...CHART_TOOLTIP_PROPS} />
        </PieChart>
      </ResponsiveContainer>
      {/* Not around the drawing, which is too small to hold the names. */}
      <ul
        aria-label="Completion"
        className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs"
      >
        {data.map((entry) => (
          <li key={entry.name} className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              aria-hidden
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.color }}
            />
            {entry.name} {entry.value}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SessionAverages({ session }: { session: TestSessionWithRelations }) {
  const results = session.task_results;
  // Not results.length: a session's rows are created with the session, one per
  // task and every measurement null, so a session that was never run has as
  // many rows as one that was. What matters is whether anything was filled in.
  const measured = sessionMeasurements(results);
  if (measured.empty) {
    return (
      <div className="flex h-[150px] flex-col items-center justify-center gap-1 px-4 text-center text-xs text-muted-foreground">
        <span>No task data</span>
        <span className="text-[10px]">
          The tasks exist but nothing was logged or answered.
        </span>
      </div>
    );
  }

  const { avgTime, timeEfficiency, avgActions, avgSeq } =
    computeSessionAverages(results);
  const missing = describeMissingMeasures(results);

  const effColor =
    timeEfficiency != null
      ? timeEfficiency >= 80
        ? "text-green-700 dark:text-green-400"
        : timeEfficiency >= 50
          ? "text-amber-700 dark:text-amber-400"
          : "text-red-600 dark:text-red-400"
      : "";

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">Averages</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[10px] text-muted-foreground">Avg Time</p>
          <p
            className="text-lg font-bold leading-tight"
            title={avgTime == null ? "No task in this session was timed" : undefined}
          >
            {avgTime != null ? `${avgTime.toFixed(1)}s` : "Not timed"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">Time Efficiency</p>
          <p
            className={`text-lg font-bold leading-tight ${effColor}`}
            title={
              timeEfficiency == null
                ? "Needs a timed task with an expected duration set on it"
                : undefined
            }
          >
            {timeEfficiency != null ? `${timeEfficiency}%` : "Not timed"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">Avg Actions</p>
          <p className="text-lg font-bold leading-tight">
            {avgActions ?? "—"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">Avg SEQ</p>
          <p className="text-lg font-bold leading-tight">
            {avgSeq != null ? `${avgSeq}/7` : "—"}
          </p>
        </div>
      </div>

      {missing && (
        <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
          {missing}
        </p>
      )}
    </div>
  );
}

export function TemplateSessionsTab({ sessions }: TemplateSessionsTabProps) {
  if (sessions.length === 0) {
    return (
      <EmptyState
        variant="sessions"
        title="No sessions"
        description="No test sessions have been created for this template yet."
      />
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {sessions.map((session) => {
        const totalErrors = session.task_results.reduce(
          (sum, r) => sum + r.error_count,
          0,
        );
        const totalHesitations = session.task_results.reduce(
          (sum, r) => sum + r.hesitation_count,
          0,
        );
        const susScore = calculateSusScore(session.sus_answers || []);

        return (
          <Card key={session.id} className="flex flex-col">
            {/* Header */}
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-3">
              <div className="space-y-1">
                <p className="font-semibold leading-none">
                  {participantName(session)}
                </p>
                <p className="text-sm text-muted-foreground">
                  Evaluator: {session.evaluator_name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={session.status} />
                {session.is_pilot && (
                  <Badge variant="outline" className="ml-2">
                    Pilot
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {new Date(session.created_at).toLocaleDateString()}
                </span>
              </div>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-4">
              {/* Mini charts */}
              <div className="grid grid-cols-2 gap-4">
                <CompletionDonut session={session} />
                <SessionAverages session={session} />
              </div>

              {/* Metrics row */}
              <div className="flex items-center gap-4 border-t pt-3 text-sm">
                <div>
                  <span className="text-muted-foreground">Errors: </span>
                  <span className="font-medium">{totalErrors}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Hesitations: </span>
                  <span className="font-medium">{totalHesitations}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">SUS: </span>
                  <span className="font-medium">
                    {susScore != null
                      ? `${susScore} (${getSusLabel(susScore)})`
                      : "—"}
                  </span>
                </div>
                <div className="ml-auto">
                  <Link
                    to="/sessions/$sessionId"
                    params={{ sessionId: session.id }}
                    className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  >
                    View
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
