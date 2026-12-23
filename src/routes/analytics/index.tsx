import { AnalyticsSummary } from "@/components/charts/analytics-summary";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { ArrowLeftRight } from "lucide-react";
import { QuestionnaireSummaryTable } from "@/components/charts/questionnaire-summary";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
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
import { COLORS, PIE_COLORS, CHART_TOOLTIP_PROPS } from "@/lib/chart-constants";
import {
  TASK_AXIS_PROPS,
  CHART_MARGIN,
  TOP_LEGEND_PROPS,
  SliceLabel,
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
      <div className="flex flex-wrap items-center gap-2">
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
        <Button asChild variant="outline">
          <Link to="/analytics/compare" search={{ before: selectedTemplateId }}>
            <ArrowLeftRight className="mr-2 h-4 w-4" />
            Compare two versions
          </Link>
        </Button>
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
          <AnalyticsSummary summary={analytics.summary} />
          <QuestionnaireSummaryTable rows={analytics.questionnaires} />

          {/* Task Completion Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Task Completion</CardTitle>
            </CardHeader>
            <CardContent>
              <ExportableChart filename="analytics-task-completion"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                <BarChart data={analytics.taskCompletion} margin={CHART_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis {...TASK_AXIS_PROPS} />
                  <YAxis allowDecimals={false} />
                  <Tooltip {...CHART_TOOLTIP_PROPS} />
                  <Legend {...TOP_LEGEND_PROPS} />
                  <Bar isAnimationActive={false}
                    dataKey="success"
                    stackId="a"
                    fill={COLORS.success}
                    name="Success"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar isAnimationActive={false}
                    dataKey="partial"
                    stackId="a"
                    fill={COLORS.partial}
                    name="Partial"
                  />
                  <Bar isAnimationActive={false}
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
            <Card>
              <CardHeader>
                <CardTitle>Time per Task (seconds)</CardTitle>
              </CardHeader>
              <CardContent>
                <ExportableChart filename="analytics-time-per-task-seconds"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                  <BarChart data={analytics.timeEfficiency} margin={CHART_MARGIN}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis {...TASK_AXIS_PROPS} />
                    <YAxis />
                    <Tooltip {...CHART_TOOLTIP_PROPS} />
                    <Legend {...TOP_LEGEND_PROPS} />
                    <Bar isAnimationActive={false}
                      dataKey="avgTime"
                      fill={COLORS.primary}
                      name="Avg Time"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar isAnimationActive={false}
                      dataKey="optimalTime"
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
                <CardTitle>Actions per Task</CardTitle>
              </CardHeader>
              <CardContent>
                <ExportableChart filename="analytics-actions-per-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                  <BarChart data={analytics.timeEfficiency} margin={CHART_MARGIN}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis {...TASK_AXIS_PROPS} />
                    <YAxis />
                    <Tooltip {...CHART_TOOLTIP_PROPS} />
                    <Legend {...TOP_LEGEND_PROPS} />
                    <Bar isAnimationActive={false}
                      dataKey="avgActions"
                      fill={COLORS.tertiary}
                      name="Avg Actions"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar isAnimationActive={false}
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
              <Card>
                <CardHeader>
                  <CardTitle>Errors by Type</CardTitle>
                </CardHeader>
                <CardContent>
                  <ExportableChart filename="analytics-errors-by-type"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie isAnimationActive={false}
                        data={analytics.errorsByType}
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        dataKey="count"
                        nameKey="name"
                        label={<SliceLabel show="percent" />}
                      >
                        {analytics.errorsByType.map((_, i) => (
                          <Cell
                            key={i}
                            fill={PIE_COLORS[i % PIE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip {...CHART_TOOLTIP_PROPS} />
                    </PieChart>
                  </ResponsiveContainer></ChartScroll></ExportableChart>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Errors by Task</CardTitle>
              </CardHeader>
              <CardContent>
                <ExportableChart filename="analytics-errors-by-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
                  <BarChart data={analytics.errorsByTask} margin={CHART_MARGIN}>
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
          </div>
        </>
      )}
    </PageWrapper>
  );
}
