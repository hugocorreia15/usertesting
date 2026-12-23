import { Link } from "@tanstack/react-router";
import { ArrowLeftRight } from "lucide-react";
import { AnalyticsSummary } from "@/components/charts/analytics-summary";
import { QuestionnaireSummaryTable } from "@/components/charts/questionnaire-summary";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useTemplateAnalytics } from "@/hooks/use-analytics";
import { COLORS, PIE_COLORS, CHART_TOOLTIP_PROPS } from "@/lib/chart-constants";
import {
  TASK_AXIS_PROPS,
  CHART_MARGIN,
  TOP_LEGEND_PROPS,
  SliceLabel,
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
      <div className="flex justify-end">
        <Button asChild variant="outline" size="sm">
          <Link to="/analytics/compare" search={{ before: templateId }}>
            <ArrowLeftRight className="mr-2 h-4 w-4" />
            Compare with another version
          </Link>
        </Button>
      </div>
      <AnalyticsSummary summary={analytics.summary} />
      <QuestionnaireSummaryTable rows={analytics.questionnaires} />

      {/* Task Completion Chart */}
      <Card>
        <CardHeader>
          <CardTitle>Task Completion</CardTitle>
        </CardHeader>
        <CardContent>
          <ExportableChart filename="template-task-completion"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
            <ExportableChart filename="template-time-per-task-seconds"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
            <ExportableChart filename="template-actions-per-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
              <ExportableChart filename="template-errors-by-type"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
            <ExportableChart filename="template-errors-by-task"><ChartScroll><ResponsiveContainer width="100%" height={300}>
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
    </div>
  );
}
