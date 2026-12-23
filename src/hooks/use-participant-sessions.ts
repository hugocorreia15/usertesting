import { useCallback, useEffect, useMemo, useRef } from "react";
import { activeOnly } from "@/lib/active-protocol";
import { customIdOf } from "@/lib/custom-instruments";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { TestSessionWithRelations } from "@/types";
import {
  definitionsOutdated,
  mergeParticipantSession,
  type ParticipantStaticData,
  type ParticipantLiveData,
  type ParticipantLiveSession,
} from "@/lib/participant-live";

export function useParticipantSessions() {
  return useQuery({
    queryKey: ["participant-sessions"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Find participant record linked to this auth user
      const { data: participant } = await supabase
        .from("participants")
        .select("id")
        .eq("auth_user_id", user.id)
        .maybeSingle();
      if (!participant) return [];

      const { data, error } = await supabase
        .from("test_sessions")
        .select("*, templates(name), participants(name)")
        .eq("participant_id", participant.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

export function useParticipantSession(sessionId: string | undefined) {
  return useQuery({
    queryKey: ["participant-sessions", sessionId],
    enabled: !!sessionId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_sessions")
        .select(
          `*, templates(*, template_tasks(*), template_questions(*)),
           participants(*),
           task_results(*, template_tasks(*)),
           interview_answers(*), sus_answers(*)`,
        )
        .eq("id", sessionId!)
        .single();
      if (error) throw error;
      // An archived question is part of the study's record, not of the
      // protocol being run, so it must never reach a participant.
      const row = data as { templates?: { template_questions?: unknown[] } };
      if (row.templates?.template_questions) {
        row.templates.template_questions = activeOnly(
          row.templates.template_questions as { archived_at?: string | null }[],
        );
      }
      return data as TestSessionWithRelations & {
        templates: TestSessionWithRelations["templates"] & {
          template_tasks: Array<{ id: string; name: string; description: string | null; sort_order: number }>;
          template_questions: Array<{ id: string; question_text: string; sort_order: number }>;
        };
      };
    },
  });
}

// ── Resolve a join code to a session ID (anon-safe) ──

export function useSessionByJoinCode(code: string | undefined) {
  return useQuery({
    queryKey: ["session-by-join-code", code],
    enabled: !!code,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_sessions")
        .select("id, status, join_code, templates(name), user_id")
        .eq("join_code", code!)
        .maybeSingle();
      if (error) throw error;
      return data as {
        id: string;
        status: string;
        join_code: string;
        templates: { name: string };
        user_id: string;
      } | null;
    },
  });
}

// ── Participant live (anon-safe, realtime) ──
// Split into a STATIC query (template/task definitions), read once and again
// only when it is known to be out of date, and a LIGHT live query re-fetched
// on realtime ticks; merged back into the
// historical shape by src/lib/participant-live.ts. The old combined
// 4-level select was the load-test bottleneck (statement timeouts at
// ~15 concurrent participants).

export type {
  ParticipantLiveTaskResult,
  ParticipantLiveSession,
} from "@/lib/participant-live";

const LIVE_POLL_MS = 2500;

// custom_instruments keeps its archived rows: the queue needs them to know
// that whoever answered an earlier version has answered.
async function fetchParticipantStatic(sessionId: string) {
  const { data, error } = await supabase
    .from("test_sessions")
    .select(
      `id, status,
       templates(instruments, custom_instruments(*), template_questions(id, question_text, sort_order)),
       task_results(id, template_tasks(id, name, description, task_questions(*)))`,
    )
    .eq("id", sessionId)
    .single();
  if (error) throw error;

  const row = data as {
    templates?: { template_questions?: { archived_at?: string | null }[] };
    task_results?: {
      template_tasks?: { task_questions?: { archived_at?: string | null }[] } | null;
    }[];
  };
  if (row.templates?.template_questions) {
    row.templates.template_questions = activeOnly(row.templates.template_questions);
  }
  for (const tr of row.task_results ?? []) {
    if (tr.template_tasks?.task_questions) {
      tr.template_tasks.task_questions = activeOnly(tr.template_tasks.task_questions);
    }
  }

  return data as unknown as ParticipantStaticData;
}

async function fetchParticipantLive(sessionId: string) {
  const { data, error } = await supabase
    .from("test_sessions")
    .select(
      `id, status, user_id, join_code, template_id, current_task_index,
       instrument_answers(id, instrument, item_number, score),
       task_results(id, sort_order, seq_rating, completion_status, reset_at,
         task_question_answers(*)),
       interview_answers(id, question_id, answer_text),
       sus_answers(id, question_number, score)`,
    )
    .eq("id", sessionId)
    .single();
  if (error) throw error;
  return data as unknown as ParticipantLiveData;
}

export function useParticipantLiveSession(sessionId: string | null) {
  const qc = useQueryClient();
  const queryKey = ["participant-live", sessionId];
  const staticKey = ["participant-static", sessionId];

  // Supabase Realtime: re-fetch when session or task_results change
  useEffect(() => {
    if (!sessionId) return;

    const channel = supabase
      .channel(`participant-${sessionId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "test_sessions",
          filter: `id=eq.${sessionId}`,
        },
        () => {
          qc.invalidateQueries({ queryKey });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "task_results",
          filter: `session_id=eq.${sessionId}`,
        },
        () => {
          qc.invalidateQueries({ queryKey });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [sessionId, qc]);

  // Static half: never polled. It is read again only when something shows it
  // to be out of date, and then until that read works.
  const staticQuery = useQuery({
    queryKey: staticKey,
    enabled: !!sessionId,
    staleTime: Infinity,
    gcTime: 1000 * 60 * 60,
    refetchInterval: (query) => (query.state.isInvalidated ? LIVE_POLL_MS : false),
    queryFn: () => fetchParticipantStatic(sessionId!),
  });

  const liveQuery = useQuery({
    queryKey,
    enabled: !!sessionId,
    queryFn: () => fetchParticipantLive(sessionId!),
    // The realtime subscription above does not reach an anonymous participant.
    // Their access is granted by the join code, which arrives as a request
    // header (migration 048), and a realtime websocket carries no request
    // headers, so the policy sees no code and no change is ever delivered.
    // The participant only found out the evaluator had closed a task by
    // reloading the page.
    //
    // So the live half is polled until the session is completed. After that
    // every remaining step (the last task's questions, the interview, the
    // questionnaires) is driven by the participant's own submissions, and each
    // of those refetches this query itself.
    refetchInterval: (query) =>
      (query.state.data as { status?: string } | undefined)?.status === "completed"
        ? false
        : LIVE_POLL_MS,
  });

  // The running session is not shown with the fields as they were before it
  // started: the last good session, still waiting, stays until they are read.
  const outdated = definitionsOutdated(staticQuery.data, liveQuery.data);
  const merged = useMemo(() => {
    if (!staticQuery.data || !liveQuery.data || outdated) return undefined;
    return mergeParticipantSession(staticQuery.data, liveQuery.data);
  }, [staticQuery.data, liveQuery.data, outdated]);

  const reloadDefinitions = useCallback(
    () => qc.invalidateQueries({ queryKey: ["participant-static", sessionId] }),
    [qc, sessionId],
  );

  // A null merge means a task result had no static definition (the
  // session was rebuilt), so the static half is out of date as well.
  useEffect(() => {
    if (merged === null || outdated) void reloadDefinitions();
  }, [merged, outdated, reloadDefinitions]);

  // Keep the last session that merged cleanly. Returning undefined while the
  // static half is refetched unmounted the participant's whole view, which
  // discarded any answers they had already typed into the open task form.
  const lastGood = useRef<ParticipantLiveSession | undefined>(undefined);
  useEffect(() => {
    if (merged) lastGood.current = merged;
  }, [merged]);

  // Reads the live half again and rejects if that fails. invalidateQueries is
  // no use here: offline it resolves at once without reading, and the caller
  // would then drop answers the server never confirmed.
  const { refetch } = liveQuery;
  const refresh = useCallback(async () => {
    await refetch({ throwOnError: true });
  }, [refetch]);

  return {
    data: merged ?? lastGood.current,
    isLoading: staticQuery.isLoading || liveQuery.isLoading,
    refresh,
    /**
     * Reads the fields and questions again, keeping the session on screen.
     * Resolves when that read has ended, also when it failed.
     */
    reloadDefinitions,
  };
}

export function useSubmitParticipantAnswers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: {
        task_result_id: string;
        answers: {
          question_id: string;
          answer_text?: string | null;
          selected_options?: string[] | null;
          rating_value?: number | null;
          media_url?: string | null;
          number_value?: number | null;
        }[];
      },
    ) => {
      // One statement for the whole task. Upserting per question meant a
      // round trip each on the participant's phone, and each write also woke the
      // realtime subscription, so a five-question task refetched the session
      // five times while the participant was still waiting on it.
      const { error } = await supabase.from("task_question_answers").upsert(
        input.answers.map((answer) => ({
          task_result_id: input.task_result_id,
          question_id: answer.question_id,
          answer_text: answer.answer_text ?? null,
          selected_options: answer.selected_options ?? null,
          rating_value: answer.rating_value ?? null,
          media_url: answer.media_url ?? null,
          // Only a number question has one; the other rows keep their columns.
          ...(answer.number_value !== undefined && { number_value: answer.number_value }),
        })),
        { onConflict: "task_result_id,question_id" },
      );
      if (error) throw error;
    },
    // Mutations do not retry by default; a single dropped request on mobile
    // data otherwise looked to the participant like the button did nothing.
    retry: 1,
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["participant-live"] }),
  });
}

export function useSubmitInstrumentAnswers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      session_id: string;
      instrument: string;
      /** For an own questionnaire: the revision that was on the screen, as it was read. */
      revision?: number;
      answers: { item_number: number; score: number }[];
    }) => {
      const customId = customIdOf(input.instrument);
      const { error } = await supabase.from("instrument_answers").insert(
        input.answers.map((a) => ({
          session_id: input.session_id,
          instrument: input.instrument,
          ...(customId && {
            custom_instrument_id: customId,
            custom_revision: input.revision,
          }),
          item_number: a.item_number,
          score: a.score,
        })),
      );
      if (error) throw error;
    },
    onSuccess: () => {
      // The evaluator's pages read the same answers when they entered them.
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      // Not waited for: the answers are saved, and the participant moves on.
      void qc.invalidateQueries({ queryKey: ["participant-live"] });
    },
  });
}

export function useCreateParticipantSusAnswers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: { session_id: string; answers: { question_number: number; score: number }[] },
    ) => {
      const { error } = await supabase
        .from("sus_answers")
        // The evaluator can type an item by hand meanwhile. That one stays, and
        // it does not keep the others from being stored.
        .upsert(
          input.answers.map((a) => ({
            session_id: input.session_id,
            question_number: a.question_number,
            score: a.score,
          })),
          { onConflict: "session_id,question_number", ignoreDuplicates: true },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      // Not waited for: the answers are saved, and the participant moves on.
      void qc.invalidateQueries({ queryKey: ["participant-live"] });
    },
  });
}

export function useUpdateParticipantInterviewAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: { session_id: string; question_id: string; answer_text: string },
    ) => {
      // Try to update the skeleton row created at join time. If it's not
      // there (older session, or skeleton insert previously failed under
      // RLS), .update().eq() silently affects 0 rows — answers would be
      // lost. Detect that and insert instead.
      const { data: updated, error: uErr } = await supabase
        .from("interview_answers")
        .update({ answer_text: input.answer_text })
        .eq("session_id", input.session_id)
        .eq("question_id", input.question_id)
        .select("id");
      if (uErr) throw uErr;
      if (!updated || updated.length === 0) {
        const { error: iErr } = await supabase
          .from("interview_answers")
          .insert({
            session_id: input.session_id,
            question_id: input.question_id,
            answer_text: input.answer_text,
          });
        if (iErr) throw iErr;
      }
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["participant-live"] }),
  });
}
