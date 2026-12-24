import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { activeOnly } from "@/lib/active-protocol";
import { readAll } from "@/lib/read-all";
import { supabase } from "@/lib/supabase";
import type {
  ComparableResult,
  ComparableSession,
  ComparableTask,
  ComparisonSide,
} from "@/lib/compare-versions";
import type { CustomInstrument } from "@/types/database";
import type { InstrumentAnswerRow } from "@/lib/instruments";

/**
 * The template and only what comparing needs. Practice tasks come too; matching drops them.
 * Its own questionnaires come whole, so their wording and scoring can be told apart.
 */
const TEMPLATE_COLUMNS =
  "id, name, instruments, template_tasks(id, name, sort_order, is_practice), custom_instruments(*)";

/** What `SESSION_WITH_RELATIONS` in use-sessions.ts embeds, narrowed to the columns comparing reads. */
const SESSION_COLUMNS =
  "id, participant_id, task_results(task_id, completion_status, time_seconds, action_count, error_count, seq_rating), sus_answers(question_number, score), instrument_answers(instrument, item_number, score)";

/** template null: no row came back, because it does not exist or is not the reader's. */
export type LoadedSide = ComparisonSide | { template: null; sessions: []; pilotCount: 0 };

interface TemplateRow {
  id: string;
  name: string;
  instruments: string[] | null;
  template_tasks: ComparableTask[] | null;
  custom_instruments?: CustomInstrument[] | null;
}

interface SessionRow {
  id: string;
  participant_id: string;
  task_results?: ComparableResult[] | null;
  sus_answers?: ComparableSession["sus_answers"] | null;
  instrument_answers?: InstrumentAnswerRow[] | null;
}

/** By sort_order, then by id: sort_order is not unique, and pairing must not depend on row order. */
function byPosition(a: ComparableTask, b: ComparableTask): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * One version of a comparison, read as the Analytics page reads a template:
 * completed sessions that are not pilots, and the number of pilots left out.
 * A template that does not come back reads nothing else, so a side the viewer
 * may not see says the same whether it exists or not.
 */
export async function fetchComparisonSide(templateId: string): Promise<LoadedSide> {
  const { data: template, error } = await supabase
    .from("templates")
    .select(TEMPLATE_COLUMNS)
    .eq("id", templateId)
    .maybeSingle();
  if (error) throw error;
  if (!template) return { template: null, sessions: [], pilotCount: 0 };

  const [completed, pilots] = await Promise.all([
    readAll<SessionRow>((from, to) =>
      supabase
        .from("test_sessions")
        .select(SESSION_COLUMNS)
        .eq("template_id", templateId)
        .eq("status", "completed")
        .eq("is_pilot", false)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("test_sessions")
      .select("id", { count: "exact", head: true })
      .eq("template_id", templateId)
      .eq("status", "completed")
      .eq("is_pilot", true),
  ]);
  if (pilots.error) throw pilots.error;

  const row = template as TemplateRow;
  return {
    template: {
      id: row.id,
      name: row.name,
      instruments: row.instruments ?? [],
      template_tasks: [...(row.template_tasks ?? [])].sort(byPosition),
      ...(row.custom_instruments && {
        custom_instruments: activeOnly(row.custom_instruments),
      }),
    },
    sessions: completed.map((s) => ({
      id: s.id,
      participant_id: s.participant_id,
      task_results: s.task_results ?? [],
      sus_answers: s.sus_answers ?? [],
      instrument_answers: s.instrument_answers ?? [],
    })),
    pilotCount: pilots.count ?? 0,
  };
}

/** One side of `/analytics/compare`. No request until there is an id. */
export function useComparisonSide(templateId: string | undefined): UseQueryResult<LoadedSide> {
  return useQuery({
    queryKey: ["comparison-side", templateId],
    enabled: !!templateId,
    queryFn: () => fetchComparisonSide(templateId!),
  });
}
