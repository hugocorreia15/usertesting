import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useTemplates } from "@/hooks/use-templates";
import { useTemplateAnalytics } from "@/hooks/use-analytics";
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
import { COLORS, PIE_COLORS, CHART_TOOLTIP_STYLE } from "@/lib/chart-constants";
import {
  TASK_AXIS_PROPS,
  CHART_MARGIN,
  TOP_LEGEND_PROPS,
  ChartScroll,
} from "@/components/charts/chart-axis";
import { ExportableChart } from "@/components/charts/exportable-chart";

export const Route = createFileRoute("/analytics/")({
  component: AnalyticsPage,
});

function AnalyticsPage() {
  const { data: templates, isLoading: templatesLoading } = useTemplates();
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | undefined>();
  const { data: analytics, isLoading: analyticsLoading } =
    useTemplateAnalytics(selectedTemplateId);

  // Default to first template
  useEffect(() => {
    if (templates && templates.length > 0 && !selectedTemplateId) {
      setSelectedTemplateId(templates[0].id);
    }
  }, [templates, selectedTemplateId]);

  const isLoading = templatesLoading || analyticsLoading;

  return (
    <PageWrapper help="analytics"
      title="Analytics"
      description="Visualize usability test results across sessions"
    >
      {/* Template selector */}
      <div className="max-w-sm">
        <Select
          value={selectedTemplateId ?? ""}
          onValueChange={setSelectedTemplateId}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select a template" />
          </SelectTrigger>
          <SelectContent>
            {templates?.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!selectedTemplateId && (
        <EmptyState
          variant="templates"
          title="Select a template"
          description="Choose a template above to view analytics for its completed sessions."
        />
      )}

      {isLoading && selectedTemplateId && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      )}

      {analytics && analytics.summary.totalSessions === 0 && (
        <EmptyState
          variant="sessions"
          title="No completed sessions"
          description="Complete some test sessions for this template to see analytics."
        />
      )}

      {analytics && analytics.summary.totalSessions > 0 && (
        <>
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
              <ExportableChart filename="analytics-task-completion"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                <BarChart data={analytics.taskCompletion} margin={CHART_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis {...TASK_AXIS_PROPS} />
                  <YAxis allowDecimals={false} />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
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
                <ExportableChart filename="analytics-time-per-task-seconds"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
                <ExportableChart filename="analytics-actions-per-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
                  <ExportableChart filename="analytics-errors-by-type"><ResponsiveContainer width="100%" height={300}>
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
                <ExportableChart filename="analytics-errors-by-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
        </>
      )}
    </PageWrapper>
  );
}
