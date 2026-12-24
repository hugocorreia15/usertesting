import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { readAllOf } from "@/lib/read-all";
import type { ReflectionAnswers } from "@/lib/reflection";
import type { SessionReflection } from "@/types";

/**
 * Session reflections (migration 053).
 *
 * The list this returns is whatever row-level security lets the viewer see:
 * always their own; a teammate's only after submitting their own; and, for an
 * organization owner, submitted ones, never drafts (migration 070). A submitted
 * reflection is read while the session is in the organization where it was
 * first saved. One first saved while the session was in no organization, or in
 * one since deleted, is read by the owner of the organization the session is in
 * now. The hook does not filter, because filtering here would suggest the rule
 * lives in the client. It does not.
 */

const key = (sessionId: string) => ["reflections", sessionId] as const;

export function useSessionReflections(sessionId: string | undefined) {
  return useQuery({
    queryKey: key(sessionId ?? ""),
    enabled: !!sessionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("session_reflections")
        .select("*")
        .eq("session_id", sessionId!)
        .order("submitted_at", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as SessionReflection[];
    },
  });
}

/** Create or update your own draft. The database refuses once submitted. */
export function useSaveReflection() {
  const qc = useQueryClient();
  return useMutation({
    // Offline, fail at once instead of pausing: the form waits for an answer.
    networkMode: "always",
    mutationFn: async (input: {
      sessionId: string;
      userId: string;
      existingId: string | null;
      answers: ReflectionAnswers;
    }) => {
      if (input.existingId) {
        const { error } = await supabase
          .from("session_reflections")
          .update(input.answers)
          .eq("id", input.existingId);
        if (error) throw error;
        return;
      }
      const { error } = await supabase.from("session_reflections").insert({
        session_id: input.sessionId,
        user_id: input.userId,
        ...input.answers,
      });
      if (error) throw error;
    },
    // On failure too: the write may have landed and only its answer been lost.
    onSettled: (_data, _error, v) => qc.invalidateQueries({ queryKey: key(v.sessionId) }),
  });
}

export function useSubmitReflection() {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (sessionId: string) => {
      const { error } = await supabase.rpc("submit_session_reflection", {
        sid: sessionId,
      });
      if (error) throw error;
    },
    onSettled: (_data, _error, sessionId) =>
      qc.invalidateQueries({ queryKey: key(sessionId) }),
  });
}

/** For exports: every reflection the viewer may read across these sessions. */
export async function fetchReflectionsForSessions(
  sessionIds: string[],
): Promise<SessionReflection[]> {
  return readAllOf<SessionReflection>(sessionIds, (ids, from, to) =>
    supabase
      .from("session_reflections")
      .select("*")
      .in("session_id", ids)
      .order("id")
      .range(from, to),
  );
}
