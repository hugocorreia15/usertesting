import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { hasMeasuredTime } from "@/lib/metrics";
import { calculateSusScore } from "@/lib/sus";
import {
  susConfidenceInterval95,
  type ConfidenceInterval,
} from "@/lib/stats";
import {
  scorersFor,
  summarizeQuestionnaires,
  type QuestionnaireSummary,
} from "@/lib/questionnaires";
import type {
  TemplateWithRelations,
  TestSessionWithRelations,
} from "@/types";

export interface TaskCompletionDatum {
  taskName: string;
  success: number;
  partial: number;
  failure: number;
}

export interface TimeEfficiencyDatum {
  taskName: string;
  avgTime: number;
  optimalTime: number | null;
  avgActions: number;
  optimalActions: number | null;
}

export interface ErrorByTypeDatum {
  name: string;
  count: number;
}

export interface ErrorByTaskDatum {
  taskName: string;
  errorCount: number;
}

export interface AnalyticsSummary {
  totalSessions: number;
  avgCompletionRate: number;
  /** Null when no task was timed, which is not the same as zero seconds. */
  avgTaskTime: number | null;
  totalErrors: number;
  avgSusScore: number | null;
  susCi: ConfidenceInterval | null;
}

export interface AnalyticsData {
  summary: AnalyticsSummary;
  taskCompletion: TaskCompletionDatum[];
  timeEfficiency: TimeEfficiencyDatum[];
  errorsByType: ErrorByTypeDatum[];
  errorsByTask: ErrorByTaskDatum[];
  questionnaires: QuestionnaireSummary[];
}

export function computeAnalytics(
  template: TemplateWithRelations,
  sessions: TestSessionWithRelations[],
): AnalyticsData {
  // Practice (warm-up) tasks are excluded from every chart and aggregate.
  const tasks = [...template.template_tasks]
    .filter((t) => !t.is_practice)
    .sort((a, b) => a.sort_order - b.sort_order);
  const practiceTaskIds = new Set(
    template.template_tasks.filter((t) => t.is_practice).map((t) => t.id),
  );
  const errorTypes = template.template_error_types;

  // Task completion data
  const taskCompletion: TaskCompletionDatum[] = tasks.map((task) => {
    const results = sessions.flatMap((s) =>
      s.task_results.filter((r) => r.task_id === task.id),
    );
    return {
      taskName: task.name,
      success: results.filter((r) => r.completion_status === "success").length,
      partial: results.filter((r) => r.completion_status === "partial").length,
      failure: results.filter((r) => r.completion_status === "failure").length,
    };
  });

  // Time & efficiency data
  const timeEfficiency: TimeEfficiencyDatum[] = tasks.map((task) => {
    const results = sessions.flatMap((s) =>
      s.task_results.filter((r) => r.task_id === task.id),
    );
    const timed = results.filter(hasMeasuredTime);
    const avgTime =
      timed.length > 0
        ? timed.reduce((sum, r) => sum + Number(r.time_seconds), 0) / timed.length
        : 0;
    const resultsWithActions = results.filter((r) => r.action_count != null);
    const avgActions =
      resultsWithActions.length > 0
        ? resultsWithActions.reduce((sum, r) => sum + r.action_count!, 0) /
          resultsWithActions.length
        : 0;
    return {
      taskName: task.name,
      avgTime: Math.round(avgTime * 10) / 10,
      optimalTime: task.optimal_time_seconds,
      avgActions: Math.round(avgActions * 10) / 10,
      optimalActions: task.optimal_actions,
    };
  });

  // Errors by type
  const errorTypeCount = new Map<string, number>();
  for (const session of sessions) {
    for (const result of session.task_results) {
      for (const error of result.error_logs) {
        const typeId = error.error_type_id;
        if (typeId) {
          errorTypeCount.set(typeId, (errorTypeCount.get(typeId) || 0) + 1);
        }
      }
    }
  }
  const errorsByType: ErrorByTypeDatum[] = errorTypes
    .map((et) => ({
      name: `${et.code}: ${et.label}`,
      count: errorTypeCount.get(et.id) || 0,
    }))
    .filter((d) => d.count > 0);

  // Errors by task
  const errorsByTask: ErrorByTaskDatum[] = tasks.map((task) => {
    const totalErrors = sessions.reduce((sum, s) => {
      const result = s.task_results.find((r) => r.task_id === task.id);
      return sum + (result ? result.error_count : 0);
    }, 0);
    return { taskName: task.name, errorCount: totalErrors };
  });

  // Summary
  const allResults = sessions
    .flatMap((s) => s.task_results)
    .filter((r) => !practiceTaskIds.has(r.task_id));
  const completedResults = allResults.filter(
    (r) => r.completion_status === "success",
  );
  const resultsWithStatus = allResults.filter(
    (r) => r.completion_status != null,
  );
  const avgCompletionRate =
    resultsWithStatus.length > 0
      ? Math.round((completedResults.length / resultsWithStatus.length) * 100)
      : 0;
  const resultsWithTime = allResults.filter(hasMeasuredTime);
  const avgTaskTime =
    resultsWithTime.length > 0
      ? Math.round(
          (resultsWithTime.reduce((s, r) => s + Number(r.time_seconds), 0) /
            resultsWithTime.length) *
            10,
        ) / 10
      : null;
  const totalErrors = allResults.reduce((s, r) => s + r.error_count, 0);

  // SUS scores
  const susScores = sessions
    .map((s) => calculateSusScore(s.sus_answers || []))
    .filter((s): s is number => s != null);
  const avgSusScore =
    susScores.length > 0
      ? Math.round(
          (susScores.reduce((a, b) => a + b, 0) / susScores.length) * 10,
        ) / 10
      : null;
  const susCi = susConfidenceInterval95(susScores);

  // The other questionnaires. Every version, not the protocol in force: an
  // archived one that was answered keeps its row.
  const questionnaires = summarizeQuestionnaires(
    scorersFor(
      template.instruments,
      template.custom_instruments ?? [],
      sessions.flatMap((s) => s.instrument_answers ?? []),
    ),
    sessions,
  );

  return {
    summary: {
      totalSessions: sessions.length,
      avgCompletionRate,
      avgTaskTime,
      totalErrors,
      avgSusScore,
      susCi,
    },
    taskCompletion,
    timeEfficiency,
    errorsByType,
    errorsByTask,
    questionnaires,
  };
}

export function useTemplateAnalytics(templateId: string | undefined) {
  return useQuery({
    queryKey: ["analytics", templateId],
    enabled: !!templateId,
    queryFn: async () => {
      const { data: template, error: tErr } = await supabase
        .from("templates")
        .select(
          "*, template_tasks(*), template_error_types(*), template_questions(*), custom_instruments(*)",
        )
        .eq("id", templateId!)
        .single();
      if (tErr) throw tErr;

      const { data: sessions, error: sErr } = await supabase
        .from("test_sessions")
        .select(
          "*, templates(*), participants(*), task_results(*, template_tasks(*), error_logs(*), hesitation_logs(*)), interview_answers(*), sus_answers(*), instrument_answers(*)",
        )
        .eq("template_id", templateId!)
        .eq("status", "completed")
        .eq("is_pilot", false);
      if (sErr) throw sErr;

      return computeAnalytics(
        template as TemplateWithRelations,
        sessions as TestSessionWithRelations[],
      );
    },
  });
}
