import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useTemplateAnalytics } from "@/hooks/use-analytics";
import { COLORS, PIE_COLORS, CHART_TOOLTIP_STYLE } from "@/lib/chart-constants";
import {
  TASK_AXIS_PROPS,
  CHART_MARGIN,
  TOP_LEGEND_PROPS,
  ChartScroll,
} from "@/components/charts/chart-axis";
import { ExportableChart } from "@/components/charts/exportable-chart";
import { ProtocolReviewCard } from "@/components/templates/protocol-review-card";
import { ReviewGateCard } from "@/components/templates/review-gate-card";
import { InspectionListCard } from "@/components/inspection/inspection-list-card";
import type { OrgRole } from "@/lib/review-gate";
import type { TemplateWithRelations } from "@/types";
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
  ResponsiveContainer,
} from "recharts";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Users,
  Star,
} from "lucide-react";

interface TemplateOverviewTabProps {
  templateId: string;
  template?: TemplateWithRelations;
  orgRole?: OrgRole;
  canEdit?: boolean;
}

export function TemplateOverviewTab({
  templateId,
  template,
  orgRole = "none",
  canEdit = false,
}: TemplateOverviewTabProps) {
  const { data: analytics, isLoading } = useTemplateAnalytics(templateId);

  // The review is most useful before any session exists, so it renders
  // ahead of the analytics rather than inside their empty state.
  const review = template ? (
    <>
      <InspectionListCard template={template} role={orgRole} canEdit={canEdit} />
      <ReviewGateCard template={template} role={orgRole} canEdit={canEdit} />
      <ProtocolReviewCard template={template} />
    </>
  ) : null;

  if (isLoading) {
    return (
      <div className="space-y-6">
        {review}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!analytics || analytics.summary.totalSessions === 0) {
    return (
      <div className="space-y-6">
        {review}
        <EmptyState
          variant="sessions"
          title="No completed sessions"
          description="Complete some test sessions for this template to see analytics."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {review}
      {/* Summary stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card data-animate-card className="bg-transparent backdrop-blur-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Completed Sessions
            </CardTitle>
            <Users className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {analytics.summary.totalSessions}
            </p>
          </CardContent>
        </Card>
        <Card data-animate-card className="bg-transparent backdrop-blur-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Avg Completion Rate
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-teal-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {analytics.summary.avgCompletionRate}%
            </p>
          </CardContent>
        </Card>
        <Card data-animate-card className="bg-transparent backdrop-blur-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Avg Task Time
            </CardTitle>
            <Clock className="h-4 w-4 text-violet-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {analytics.summary.avgTaskTime == null ? "Not timed" : `${analytics.summary.avgTaskTime}s`}
            </p>
          </CardContent>
        </Card>
        <Card data-animate-card className="bg-transparent backdrop-blur-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Errors
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {analytics.summary.totalErrors}
            </p>
          </CardContent>
        </Card>
        <Card data-animate-card className="bg-transparent backdrop-blur-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Avg SUS Score
            </CardTitle>
            <Star className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {analytics.summary.avgSusScore != null
                ? analytics.summary.avgSusScore
                : "—"}
            </p>
            {analytics.summary.susCi && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                95% CI [{analytics.summary.susCi.low.toFixed(1)},{" "}
                {analytics.summary.susCi.high.toFixed(1)}] · n=
                {analytics.summary.susCi.n}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Task Completion Chart */}
      <Card className="bg-transparent backdrop-blur-md">
        <CardHeader>
          <CardTitle>Task Completion</CardTitle>
        </CardHeader>
        <CardContent>
          <ExportableChart filename="template-task-completion"><ChartScroll><ResponsiveContainer width="100%" height={300}>
            <BarChart data={analytics.taskCompletion} margin={CHART_MARGIN}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis {...TASK_AXIS_PROPS} />
              <YAxis allowDecimals={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend {...TOP_LEGEND_PROPS} />
              <Bar
                dataKey="success"
                stackId="a"
                fill={COLORS.success}
                name="Success"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="partial"
                stackId="a"
                fill={COLORS.partial}
                name="Partial"
              />
              <Bar
                dataKey="failure"
                stackId="a"
                fill={COLORS.failure}
                name="Failure"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer></ChartScroll></ExportableChart>
        </CardContent>
      </Card>

      {/* Time & Efficiency */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="bg-transparent backdrop-blur-md">
          <CardHeader>
            <CardTitle>Time per Task (seconds)</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="template-time-per-task-seconds"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={analytics.timeEfficiency} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend {...TOP_LEGEND_PROPS} />
                <Bar
                  dataKey="avgTime"
                  fill={COLORS.primary}
                  name="Avg Time"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="optimalTime"
                  fill={COLORS.secondary}
                  name="Optimal Time"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>

        <Card className="bg-transparent backdrop-blur-md">
          <CardHeader>
            <CardTitle>Actions per Task</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="template-actions-per-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={analytics.timeEfficiency} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend {...TOP_LEGEND_PROPS} />
                <Bar
                  dataKey="avgActions"
                  fill={COLORS.tertiary}
                  name="Avg Actions"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="optimalActions"
                  fill={COLORS.secondary}
                  name="Optimal Actions"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>
      </div>

      {/* Error Analysis */}
      <div className="grid gap-4 lg:grid-cols-2">
        {analytics.errorsByType.length > 0 && (
          <Card className="bg-transparent backdrop-blur-md">
            <CardHeader>
              <CardTitle>Errors by Type</CardTitle>
            </CardHeader>
            <CardContent>
              <ExportableChart filename="template-errors-by-type"><ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={analytics.errorsByType}
                    cx="50%"
                    cy="50%"
                    outerRadius={100}
                    dataKey="count"
                    nameKey="name"
                    label={(props: any) =>
                      `${props.name} (${((props.percent ?? 0) * 100).toFixed(0)}%)`
                    }
                    labelLine
                  >
                    {analytics.errorsByType.map((_, i) => (
                      <Cell
                        key={i}
                        fill={PIE_COLORS[i % PIE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer></ExportableChart>
            </CardContent>
          </Card>
        )}

        <Card className="bg-transparent backdrop-blur-md">
          <CardHeader>
            <CardTitle>Errors by Task</CardTitle>
          </CardHeader>
          <CardContent>
            <ExportableChart filename="template-errors-by-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
              <BarChart data={analytics.errorsByTask} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis {...TASK_AXIS_PROPS} />
                <YAxis allowDecimals={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar
                  dataKey="errorCount"
                  fill={COLORS.failure}
                  name="Errors"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer></ChartScroll></ExportableChart>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
