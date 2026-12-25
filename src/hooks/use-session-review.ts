import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { readAllOf } from "@/lib/read-all";
import { currentDecision, reviewText } from "@/lib/session-review";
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

export interface ReviewAtStake {
  posts: number;
  /** Null when there is none, or when the viewer may not read the review yet. */
  decision: SessionReviewDecision | null;
}

/**
 * The review that deleting a session would take with it. Asked anew each time,
 * as the instructor may have written since the page was read. Someone who has
 * not reflected yet learns that there is a review and not what it decided.
 */
export function useReviewAtStake(sessionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["session-review-at-stake", sessionId ?? ""],
    enabled: enabled && !!sessionId,
    staleTime: 0,
    gcTime: 0,
    // Offline, fail at once: the dialog waits for this answer.
    networkMode: "always",
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<ReviewAtStake> => {
      const [count, thread] = await Promise.all([
        supabase.rpc("session_review_count", { sid: sessionId! }),
        supabase
          .from("session_review_messages")
          .select("*")
          .eq("session_id", sessionId!)
          .order("seq", { ascending: true }),
      ]);
      if (count.error) throw count.error;
      if (thread.error) throw thread.error;
      return {
        posts: (count.data as number | null) ?? 0,
        decision: currentDecision((thread.data ?? []) as SessionReviewMessage[])?.decision ?? null,
      };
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

/** The longest a post waits for its thread to be read again. */
const REREAD_LIMIT_MS = 10_000;

/**
 * Adds one post. The database stamps the author and their role, and a post is
 * permanent, so this stays pending until the thread has been read again: until
 * then the page does not show the post, and the person would give it twice. It
 * is read again after a failure too, because the answer can be lost after the
 * post was stored.
 */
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
    // Here and not in the component: it is said before the wait below, and to
    // someone who has left the page.
    onError: (error: { message?: string }) => {
      toast.error(error.message || "Could not post");
    },
    onSettled: async (_data, _error, input) => {
      void qc.invalidateQueries({ queryKey: countKey(input.sessionId) });
      void qc.invalidateQueries({ queryKey: ["class-overview"] });
      // Settles when the read fails as well. The limit is for a connection
      // that drops or never answers.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        qc.invalidateQueries({ queryKey: threadKey(input.sessionId) }),
        new Promise((resolve) => (timer = setTimeout(resolve, REREAD_LIMIT_MS))),
      ]);
      clearTimeout(timer);
    },
  });
}


/**
 * `columns` of every post the viewer may read across these sessions, in order
 * within a session.
 */
export async function readReviewPosts<T>(sessionIds: string[], columns: string): Promise<T[]> {
  return readAllOf<T>(sessionIds, (ids, from, to) =>
    supabase
      .from("session_review_messages")
      .select(columns)
      .in("session_id", ids)
      .order("seq", { ascending: true })
      .range(from, to),
  );
}

/** For exports: every column of those posts. */
export const fetchSessionReviewsForSessions = (sessionIds: string[]) =>
  readReviewPosts<SessionReviewMessage>(sessionIds, "*");
