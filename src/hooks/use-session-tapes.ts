import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { buildTape, type SessionTape, type TapeTask } from "@/lib/session-tape";
import { calculateSusScore } from "@/lib/sus";

type Answers = { question_number: number; score: number }[];

/** Sessions asked for at a time: their ids travel in the address. */
const AT_A_TIME = 50;

/**
 * What the lists show of each session besides its names: the tape, how far it
 * got and its SUS. Read apart from the sessions, which the list reads again
 * every five seconds.
 */
export function useSessionTapes(ids: string[]) {
  return useQuery({
    queryKey: ["session-tapes", ids],
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const parts = Array.from({ length: Math.ceil(ids.length / AT_A_TIME) }, (_, i) =>
        ids.slice(i * AT_A_TIME, (i + 1) * AT_A_TIME),
      );
      const answers = await Promise.all(
        parts.map((part) =>
          supabase
            .from("test_sessions")
            .select(
              `id, sus_answers(question_number, score),
               task_results(sort_order, time_seconds, completion_status, template_tasks(name),
                 error_logs(timestamp_seconds), hesitation_logs(timestamp_seconds))`,
            )
            .in("id", part),
        ),
      );
      const tapes: Record<string, SessionTape> = {};
      for (const { data, error } of answers) {
        if (error) throw error;
        for (const row of data) {
          tapes[row.id] = buildTape(row.task_results as unknown as TapeTask[], row.sus_answers as Answers);
        }
      }
      return tapes;
    },
  });
}

/** The mean SUS of the completed sessions that answered it, pilots left out. */
export function useAverageSus() {
  return useQuery({
    queryKey: ["average-sus"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_sessions")
        .select("id, sus_answers(question_number, score)")
        .eq("status", "completed")
        .eq("is_pilot", false);
      if (error) throw error;
      const scores = data
        .map((row) => calculateSusScore(row.sus_answers as Answers))
        .filter((s): s is number => s !== null);
      if (scores.length === 0) return null;
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      return { score: Math.round(mean * 10) / 10, sessions: scores.length };
    },
  });
}
