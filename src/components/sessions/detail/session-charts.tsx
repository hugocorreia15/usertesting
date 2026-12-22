import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
} from "recharts";
import { COLORS, PIE_COLORS, CHART_TOOLTIP_PROPS } from "@/lib/chart-constants";
import {
  TASK_AXIS_PROPS,
  CHART_MARGIN,
  TOP_LEGEND_PROPS,
  SliceLabel,
  PolarTick,
  ChartScroll,
} from "@/components/charts/chart-axis";
import { ExportableChart } from "@/components/charts/exportable-chart";
import { hasMeasuredTime } from "@/lib/metrics";

export function SessionCharts({
  taskResults: allTaskResults,
}: {
  taskResults: import("@/types").TaskResultWithRelations[];
}) {
  // Practice tasks appear in the results table but never in charts.
  const taskResults = allTaskResults.filter(
    (tr) => !tr.template_tasks.is_practice,
  );
  if (taskResults.length === 0) return null;

  // --- Completion status distribution (pie) ---
  const statusCounts: Record<string, number> = {};
  for (const tr of taskResults) {
    const s = tr.completion_status || "pending";
    statusCounts[s] = (statusCounts[s] || 0) + 1;
  }
  const completionPieData = Object.entries(statusCounts).map(([name, value]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    value,
  }));

  // --- Time: actual vs optimal ---
  const timeData = taskResults.map((tr) => ({
    taskName: tr.template_tasks.name,
    actual: hasMeasuredTime(tr) ? Number(tr.time_seconds) : 0,
    optimal: tr.template_tasks.optimal_time_seconds ?? 0,
  }));

  // --- Actions: actual vs optimal ---
  const actionData = taskResults.map((tr) => ({
    taskName: tr.template_tasks.name,
    actual: tr.action_count ?? 0,
    optimal: tr.template_tasks.optimal_actions ?? 0,
  }));

  // --- Errors & Hesitations per task ---
  const issuesData = taskResults.map((tr) => ({
    taskName: tr.template_tasks.name,
    errors: tr.error_count,
    hesitations: tr.hesitation_count,
  }));

  // --- SEQ ratings per task ---
  const seqData = taskResults
    .filter((tr) => tr.seq_rating != null)
    .map((tr) => ({
      taskName: tr.template_tasks.name,
      seq: tr.seq_rating!,
    }));

  // --- Radar chart: normalized task performance ---
  const radarData = taskResults.map((tr) => {
    const optTime = tr.template_tasks.optimal_time_seconds;
    const optActions = tr.template_tasks.optimal_actions;
    const timeEff =
      optTime && hasMeasuredTime(tr)
        ? Math.min(100, Math.round((optTime / Number(tr.time_seconds)) * 100))
        : 0;
    const actionEff =
      optActions && tr.action_count != null
        ? Math.min(100, Math.round((optActions / tr.action_count) * 100))
        : 0;
    const seqNorm = tr.seq_rating != null ? Math.round((tr.seq_rating / 7) * 100) : 0;
    const errorScore = Math.max(0, 100 - tr.error_count * 25);
    return {
      task: tr.template_tasks.name,
      "Time Efficiency": timeEff,
      "Action Efficiency": actionEff,
      "SEQ Score": seqNorm,
      "Error Free": errorScore,
    };
  });

  // --- Error type distribution (pie) from error_logs ---
  const errorTypeCounts: Record<string, number> = {};
  for (const tr of taskResults) {
    for (const e of tr.error_logs) {
      const type = e.error_type_id ?? "unknown";
      errorTypeCounts[type] = (errorTypeCounts[type] || 0) + 1;
    }
  }
  const hasErrors = Object.keys(errorTypeCounts).length > 0;

  return (
    <div className="space-y-6">
      {/* Row 1: Completion pie + SEQ ratings */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Task Completion Status</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="session-task-completion-status"><ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie isAnimationActive={false}
                  data={completionPieData}
                  cx="50%"
                  cy="50%"
                  outerRadius={100}
                  dataKey="value"
                  nameKey="name"
                  label={<SliceLabel show="count" />}
                >
                  {completionPieData.map((entry, i) => {
                    const colorMap: Record<string, string> = {
                      Success: COLORS.success,
                      Partial: COLORS.partial,
                      Failure: COLORS.failure,
                      Skipped: COLORS.skipped,
                      Pending: COLORS.pending,
                    };
                    return (
                      <Cell
                        key={i}
                        fill={colorMap[entry.name] || PIE_COLORS[i % PIE_COLORS.length]}
                      />
                    );
                  })}
                </Pie>
                <Tooltip {...CHART_TOOLTIP_PROPS} />
              </PieChart>
            </ResponsiveContainer></ExportableChart>
          </CardContent>
        </Card>

        {seqData.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>SEQ Ratings per Task</CardTitle>
            </CardHeader>
            <CardContent>
              <ExportableChart filename="session-seq-ratings-per-task"><ChartScroll><ResponsiveContainer width="100%" height={280}>
                <BarChart data={seqData} margin={CHART_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis {...TASK_AXIS_PROPS} />
                  <YAxis domain={[0, 7]} />
                  <Tooltip {...CHART_TOOLTIP_PROPS} />
                  <Bar isAnimationActive={false}
                    dataKey="seq"
                    fill={COLORS.primary}
                    name="SEQ (1–7)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer></ChartScroll></ExportableChart>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Row 2: Time vs Optimal + Actions vs Optimal */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Time vs Optimal (seconds)</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="session-time-vs-optimal-seconds"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={timeData} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Legend {...TOP_LEGEND_PROPS} />
                <Bar isAnimationActive={false}
                  dataKey="actual"
                  fill={COLORS.primary}
                  name="Actual Time"
                  radius={[4, 4, 0, 0]}
                />
                <Bar isAnimationActive={false}
                  dataKey="optimal"
                  fill={COLORS.secondary}
                  name="Optimal Time"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Actions vs Optimal</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="session-actions-vs-optimal"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={actionData} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis allowDecimals={false} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Legend {...TOP_LEGEND_PROPS} />
                <Bar isAnimationActive={false}
                  dataKey="actual"
                  fill={COLORS.tertiary}
                  name="Actual Actions"
                  radius={[4, 4, 0, 0]}
                />
                <Bar isAnimationActive={false}
                  dataKey="optimal"
                  fill={COLORS.secondary}
                  name="Optimal Actions"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Errors & Hesitations + Error type pie (if available) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Errors & Hesitations per Task</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="session-errors-hesitations-per-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={issuesData} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis allowDecimals={false} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Legend {...TOP_LEGEND_PROPS} />
                <Bar isAnimationActive={false}
                  dataKey="errors"
                  fill={COLORS.error}
                  name="Errors"
                  radius={[4, 4, 0, 0]}
                />
                <Bar isAnimationActive={false}
                  dataKey="hesitations"
                  fill={COLORS.hesitation}
                  name="Hesitations"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>

        {hasErrors && (
          <Card>
            <CardHeader>
              <CardTitle>Errors by Task</CardTitle>
            </CardHeader>
            <CardContent>
              <ExportableChart filename="session-errors-by-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                <BarChart
                  data={taskResults
                    .filter((tr) => tr.error_count > 0)
                    .map((tr) => ({
                      taskName: tr.template_tasks.name,
                      errorCount: tr.error_count,
                    }))}
                  margin={CHART_MARGIN}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis {...TASK_AXIS_PROPS} />
                  <YAxis allowDecimals={false} />
                  <Tooltip {...CHART_TOOLTIP_PROPS} />
                  <Bar isAnimationActive={false}
                    dataKey="errorCount"
                    fill={COLORS.error}
                    name="Errors"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer></ChartScroll></ExportableChart>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Row 4: Radar (Task Performance Overview) */}
      {radarData.length > 0 && radarData.some(
        (d) => d["Time Efficiency"] > 0 || d["Action Efficiency"] > 0 || d["SEQ Score"] > 0,
      ) && (
        <Card>
          <CardHeader>
            <CardTitle>Task Performance Radar</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="session-task-performance-radar"><ResponsiveContainer width="100%" height={400}>
              <RadarChart data={radarData}>
                <PolarGrid stroke="var(--color-border)" />
                <PolarAngleAxis dataKey="task" tick={<PolarTick />} />
                <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 9 }} />
                <Radar isAnimationActive={false}
                  name="Time Efficiency"
                  dataKey="Time Efficiency"
                  stroke={COLORS.primary}
                  fill={COLORS.primary}
                  fillOpacity={0.15}
                />
                <Radar isAnimationActive={false}
                  name="Action Efficiency"
                  dataKey="Action Efficiency"
                  stroke={COLORS.secondary}
                  fill={COLORS.secondary}
                  fillOpacity={0.15}
                />
                <Radar isAnimationActive={false}
                  name="SEQ Score"
                  dataKey="SEQ Score"
                  stroke={COLORS.quaternary}
                  fill={COLORS.quaternary}
                  fillOpacity={0.15}
                />
                <Radar isAnimationActive={false}
                  name="Error Free"
                  dataKey="Error Free"
                  stroke={COLORS.tertiary}
                  fill={COLORS.tertiary}
                  fillOpacity={0.1}
                />
                <Legend {...TOP_LEGEND_PROPS} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
              </RadarChart>
            </ResponsiveContainer></ExportableChart>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
