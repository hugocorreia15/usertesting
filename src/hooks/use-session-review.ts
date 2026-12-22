import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { reviewText } from "@/lib/session-review";
import type { SessionReviewDecision, SessionReviewMessage } from "@/types";

/**
 * Instructor review of a completed session (migration 068).
 *
 * The thread is whatever row-level security lets the viewer read: the
 * instructor always, everyone else only after submitting their own reflection.
 * Until then the count says that something is there, never what it says.
 */

const threadKey = (sessionId: string) => ["session-review", sessionId] as const;
const countKey = (sessionId: string) => ["session-review-count", sessionId] as const;

export function useSessionReview(sessionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: threadKey(sessionId ?? ""),
    enabled: enabled && !!sessionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("session_review_messages")
        .select("*")
        .eq("session_id", sessionId!)
        .order("seq", { ascending: true });
      if (error) throw error;
      return (data ?? []) as SessionReviewMessage[];
    },
  });
}

export function useSessionReviewCount(sessionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: countKey(sessionId ?? ""),
    enabled: enabled && !!sessionId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("session_review_count", { sid: sessionId! });
      if (error) throw error;
      return (data as number | null) ?? 0;
    },
  });
}

/** Whether the signed-in person ran this session or is on its project's team. */
export function useOnSessionTeam(sessionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["on-session-team", sessionId ?? ""],
    enabled: enabled && !!sessionId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("on_session_team", { sid: sessionId! });
      if (error) throw error;
      return data === true;
    },
  });
}

/** Adds one post. The database stamps the author and their role. */
export function usePostSessionReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      sessionId: string;
      body: string;
      decision: SessionReviewDecision | null;
      taskId: string | null;
      timerSeconds: number | null;
    }) => {
      const { data, error } = await supabase.rpc("post_session_review", {
        sid: input.sessionId,
        body_in: reviewText(input.body),
        decision_in: input.decision,
        task_in: input.taskId,
        timer_seconds_in: input.timerSeconds,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_, input) => {
      qc.invalidateQueries({ queryKey: threadKey(input.sessionId) });
      qc.invalidateQueries({ queryKey: countKey(input.sessionId) });
      qc.invalidateQueries({ queryKey: ["class-overview"] });
    },
  });
}

/** For exports: every post the viewer may read across these sessions. */
export async function fetchSessionReviewsForSessions(
  sessionIds: string[],
): Promise<SessionReviewMessage[]> {
  if (sessionIds.length === 0) return [];
  const { data, error } = await supabase
    .from("session_review_messages")
    .select("*")
    .in("session_id", sessionIds)
    .order("seq", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SessionReviewMessage[];
}
