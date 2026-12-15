import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type {
  TestSession,
  TestSessionWithRelations,
  TaskResult,
  ErrorLog,
  HesitationLog,
  InterviewAnswer,
  SusAnswer,
  TaskQuestionAnswer,
} from "@/types";
import { orderSessionTasks, type TaskOrderStrategy } from "@/lib/task-order";

async function getCurrentUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return user.id;
}

export function useSessions() {
  return useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_sessions")
        .select("*, templates(name), participants(name)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/** Poll for session changes so the list auto-updates when participants join. */
export function useSessionsRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    const interval = setInterval(() => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
    }, 5000);
    return () => clearInterval(interval);
  }, [qc]);
}

export function useSessionsByTemplate(templateId: string | undefined) {
  return useQuery({
    queryKey: ["sessions", "by-template", templateId],
    enabled: !!templateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("test_sessions")
        .select("*, templates(name), participants(name)")
        .eq("template_id", templateId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/**
 * All that the session pages, the report and the exports read of a session. One
 * constant, because a copy of it that left out the questions and the answers
 * made a report without them and no error.
 */
const SESSION_WITH_RELATIONS = `*, templates(*), participants(*),
  task_results(*, template_tasks(*, task_questions(*)), error_logs(*), hesitation_logs(*), task_question_answers(*)),
  interview_answers(*), sus_answers(*), instrument_answers(*)`;

/** Every session of a template, newest first. The report numbers them in this order. */
export async function fetchSessionsWithRelations(
  templateId: string,
): Promise<TestSessionWithRelations[]> {
  const { data, error } = await supabase
    .from("test_sessions")
    .select(SESSION_WITH_RELATIONS)
    .eq("template_id", templateId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as TestSessionWithRelations[];
}

export function useSessionsByTemplateWithRelations(
  templateId: string | undefined,
) {
  return useQuery({
    queryKey: ["sessions", "by-template-full", templateId],
    enabled: !!templateId,
    queryFn: () => fetchSessionsWithRelations(templateId!),
  });
}

const sessionQuery = (id: string | undefined) => ({
  queryKey: ["sessions", id],
  enabled: !!id,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("test_sessions")
      .select(SESSION_WITH_RELATIONS)
      .eq("id", id!)
      .single();
    if (error) throw error;
    return data as TestSessionWithRelations;
  },
});

export function useSession(id: string | undefined) {
  return useQuery(sessionQuery(id));
}

type Arrival = Pick<TaskQuestionAnswer, "id" | "received_at">;

/** Which answers there are and when each arrived, to compare two reads. */
const arrivals = (answers: readonly Arrival[]) =>
  answers
    .map((a) => `${a.id} ${a.received_at ?? ""}`)
    .sort()
    .join("\n");

/**
 * A session on a page that shows or corrects its answers. Read again whenever
 * the page opens, and while it is open whenever a participant's number arrives:
 * a tablet that was offline can send one long after the task. An evaluator who
 * still saw "Blank" would fill it in, and a correction refuses the participant's
 * number from then on.
 *
 * The session itself is never polled, its nested select is too heavy for that. A
 * small query looks for arrivals, and only where there can be any.
 */
export function useOpenSession(id: string | undefined) {
  const session = useQuery({ ...sessionQuery(id), refetchOnMount: "always" });
  const { data, dataUpdatedAt, refetch } = session;

  const results = data?.task_results ?? [];
  const expected =
    !!data?.join_code &&
    results.some((tr) =>
      tr.template_tasks?.task_questions?.some((q) => q.answer_timing === "during"),
    );
  const resultIds = expected ? results.map((tr) => tr.id).sort() : [];
  const late = useQuery({
    queryKey: ["late-answers", id, resultIds],
    enabled: expected,
    refetchInterval: 10_000,
    gcTime: 0,
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from("task_question_answers")
        .select("id, received_at")
        .in("task_result_id", resultIds);
      if (error) throw error;
      return (rows ?? []) as Arrival[];
    },
  });

  // One read for each change found, so the two can never keep each other going.
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    // A session read after the check already holds what the check found.
    if (!data || !late.data || late.dataUpdatedAt < dataUpdatedAt) return;
    const found = arrivals(late.data);
    const shown = arrivals(data.task_results.flatMap((tr) => tr.task_question_answers ?? []));
    if (found === shown || readFor.current === found) return;
    readFor.current = found;
    void refetch().then((read) => {
      // Failed, so the next check asks again.
      if (read.isError) readFor.current = null;
    });
  }, [data, dataUpdatedAt, late.data, late.dataUpdatedAt, refetch]);

  return session;
}

interface CreateSessionInput {
  template_id: string;
  participant_id: string;
  evaluator_name: string;
  status?: "planned" | "in_progress";
  selected_task_ids?: string[];
  task_order_strategy?: TaskOrderStrategy;
}

// Latin-square rotation index: how many sessions this template already
// has determines the rotation offset of the next one.
async function templateSessionCount(templateId: string): Promise<number> {
  const { count } = await supabase
    .from("test_sessions")
    .select("id", { count: "exact", head: true })
    .eq("template_id", templateId);
  return count ?? 0;
}

export function useCreateSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateSessionInput) => {
      const userId = await getCurrentUserId();
      const {
        selected_task_ids,
        task_order_strategy = "fixed",
        ...sessionFields
      } = input;

      const rotationIndex =
        task_order_strategy === "latin_square"
          ? await templateSessionCount(input.template_id)
          : 0;

      const { data, error } = await supabase
        .from("test_sessions")
        .insert({
          ...sessionFields,
          task_order_strategy,
          user_id: userId,
          status: input.status || "planned",
          started_at:
            input.status === "in_progress"
              ? new Date().toISOString()
              : null,
        })
        .select()
        .single();
      if (error) throw error;

      // Materialize the task order into the task_results skeleton.
      // Practice tasks stay pinned first regardless of strategy.
      const { data: templateTasks } = await supabase
        .from("template_tasks")
        .select("id, sort_order, is_practice")
        .eq("template_id", input.template_id)
        .order("sort_order");
      let baseTasks = templateTasks ?? [];
      if (selected_task_ids && selected_task_ids.length > 0) {
        const byId = new Map(baseTasks.map((t) => [t.id, t]));
        baseTasks = selected_task_ids
          .map((id) => byId.get(id) ?? { id, sort_order: 0, is_practice: false })
          .filter(Boolean);
      }

      const orderedIds = orderSessionTasks(
        baseTasks,
        task_order_strategy,
        rotationIndex,
      );
      if (orderedIds.length > 0) {
        const { error: trErr } = await supabase.from("task_results").insert(
          orderedIds.map((taskId, index) => ({
            session_id: data.id,
            task_id: taskId,
            sort_order: index,
          })),
        );
        if (trErr) throw trErr;
      }

      // Create interview_answers skeleton
      const { data: questions } = await supabase
        .from("template_questions")
        .select("id")
        .eq("template_id", input.template_id)
        .order("sort_order");

      if (questions && questions.length > 0) {
        const { error: iaErr } = await supabase
          .from("interview_answers")
          .insert(
            questions.map((q) => ({
              session_id: data.id,
              question_id: q.id,
            })),
          );
        if (iaErr) throw iaErr;
      }

      return data as TestSession;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useUpdateSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Partial<TestSession> & { id: string },
    ) => {
      const { id, ...updates } = input;
      const { error } = await supabase
        .from("test_sessions")
        .update(updates)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      qc.invalidateQueries({ queryKey: ["sessions", vars.id] });
    },
  });
}

export function useUpdateTaskResult() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Partial<TaskResult> & { id: string },
    ) => {
      const { id, ...updates } = input;
      const { data, error } = await supabase
        .from("task_results")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data as TaskResult;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// Reset a task result back to its initial (unattempted) state:
// clears metrics, deletes its answers and error/hesitation logs.
//
// The task is stamped first: the database refuses a participant's answer older
// than reset_at, so nothing from before the reset can arrive between the
// deletes and the stamp and survive.
export function useResetTaskResult() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (taskResultId: string) => {
      const { error } = await supabase
        .from("task_results")
        .update({
          completion_status: null,
          time_seconds: null,
          action_count: null,
          error_count: 0,
          hesitation_count: 0,
          seq_rating: null,
          // The server replaces this with its own time (migration 065).
          reset_at: new Date().toISOString(),
          during_question_ids: null,
        })
        .eq("id", taskResultId);
      if (error) throw error;

      const { error: aErr } = await supabase
        .from("task_question_answers")
        .delete()
        .eq("task_result_id", taskResultId);
      if (aErr) throw aErr;

      const { error: eErr } = await supabase
        .from("error_logs")
        .delete()
        .eq("task_result_id", taskResultId);
      if (eErr) throw eErr;

      const { error: hErr } = await supabase
        .from("hesitation_logs")
        .delete()
        .eq("task_result_id", taskResultId);
      if (hErr) throw hErr;
    },
    // Also after a failure: the first step has already stamped and cleared
    // the task, so what is cached is stale either way. The panel is read again
    // so it does not show old numbers until its next poll. Both are waited for:
    // until then the cockpit would go on with the task as it was.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["sessions"] }),
        qc.invalidateQueries({ queryKey: ["during-answers"] }),
      ]),
  });
}

export function useCreateErrorLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Omit<ErrorLog, "id" | "created_at">,
    ) => {
      const { data, error } = await supabase
        .from("error_logs")
        .insert(input)
        .select()
        .single();
      if (error) throw error;
      return data as ErrorLog;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// Deletions used by live-mode undo: remove a just-logged event.
export function useDeleteErrorLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("error_logs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useDeleteHesitationLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("hesitation_logs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useCreateHesitationLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Omit<HesitationLog, "id" | "created_at">,
    ) => {
      const { data, error } = await supabase
        .from("hesitation_logs")
        .insert(input)
        .select()
        .single();
      if (error) throw error;
      return data as HesitationLog;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useUpdateInterviewAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: { id: string; answer_text: string },
    ) => {
      const { error } = await supabase
        .from("interview_answers")
        .update({ answer_text: input.answer_text })
        .eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useCreateSusAnswers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: { session_id: string; answers: { question_number: number; score: number }[] },
    ) => {
      const { error } = await supabase
        .from("sus_answers")
        .insert(
          input.answers.map((a) => ({
            session_id: input.session_id,
            question_number: a.question_number,
            score: a.score,
          })),
        );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useUpsertSusAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: { session_id: string; question_number: number; score: number },
    ) => {
      const { error } = await supabase
        .from("sus_answers")
        .upsert(
          {
            session_id: input.session_id,
            question_number: input.question_number,
            score: input.score,
          },
          { onConflict: "session_id,question_number" },
        );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

/**
 * The numbers arriving for one task, for the cockpit's panel. Its own small
 * query: useSession's nested select is too heavy to repeat every 2 seconds.
 * A failed poll keeps the last data on screen.
 */
export function useDuringTaskAnswers(taskResultId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["during-answers", taskResultId],
    enabled: enabled && !!taskResultId,
    refetchInterval: 2000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_question_answers")
        .select("*")
        .eq("task_result_id", taskResultId!);
      if (error) throw error;
      return (data ?? []) as TaskQuestionAnswer[];
    },
  });
}

export function useUpsertTaskQuestionAnswer() {
  const qc = useQueryClient();
  return useMutation({
    // Offline, the default pauses the call and nobody is told. A correction
    // must fail, so the evaluator sees the message and can try again.
    networkMode: "always",
    mutationFn: async (input: {
      task_result_id: string;
      question_id: string;
      answer_text?: string | null;
      selected_options?: string[] | null;
      rating_value?: number | null;
      media_url?: string | null;
      number_value?: number | null;
      not_understood?: boolean;
      corrected_at?: string | null;
    }) => {
      const { error } = await supabase
        .from("task_question_answers")
        .upsert(
          {
            task_result_id: input.task_result_id,
            question_id: input.question_id,
            answer_text: input.answer_text ?? null,
            selected_options: input.selected_options ?? null,
            rating_value: input.rating_value ?? null,
            media_url: input.media_url ?? null,
            // Only when given, so a write that knows nothing about numbers
            // leaves them as they are.
            ...(input.number_value !== undefined && { number_value: input.number_value }),
            ...(input.not_understood !== undefined && { not_understood: input.not_understood }),
            ...(input.corrected_at !== undefined && { corrected_at: input.corrected_at }),
          },
          { onConflict: "task_result_id,question_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// Media files live under <owner>/<sessionId>/<taskResultId>/<questionId>.<ext>
// in the private session-media bucket. Rows cascade-delete with the session,
// but storage files don't — remove them best-effort before deleting the row.
async function deleteSessionMedia(sessionId: string) {
  try {
    const { data: session } = await supabase
      .from("test_sessions")
      .select("user_id")
      .eq("id", sessionId)
      .single();
    if (!session?.user_id) return;

    const base = `${session.user_id}/${sessionId}`;
    const bucket = supabase.storage.from("session-media");
    const { data: folders } = await bucket.list(base);
    const paths: string[] = [];
    for (const entry of folders ?? []) {
      if (entry.id) {
        paths.push(`${base}/${entry.name}`);
      } else {
        const { data: files } = await bucket.list(`${base}/${entry.name}`);
        for (const f of files ?? []) paths.push(`${base}/${entry.name}/${f.name}`);
      }
    }
    if (paths.length > 0) await bucket.remove(paths);
  } catch {
    // storage cleanup must never block session deletion
  }
}

export function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await deleteSessionMedia(id);
      const { error } = await supabase
        .from("test_sessions")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// Retroactive anonymization (036 RPC): replaces the participant's name
// with a random identifier and removes email, notes and custom field
// values. Identity lives on the participants row, so this affects ALL
// of the participant's sessions; demographics and metrics are kept.
// Irreversible.
export function useAnonymizeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const { error } = await supabase.rpc("anonymize_session", {
        p_session_id: sessionId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      qc.invalidateQueries({ queryKey: ["participants"] });
    },
  });
}
