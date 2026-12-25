import { useEffect, useMemo, useRef } from "react";
import { onlineManager, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { readAll } from "@/lib/read-all";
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
import { ConsentTextChangedError, isConsentTextChangedError } from "@/lib/consent-record";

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

/** A session as far as its participant's name goes. */
export interface StudyParticipantSession {
  participant_id: string | null;
  participants: { name: string | null } | null;
}

/**
 * Every session's participant, to keep their names out of text that leaves
 * Avalux. Row security may hide sessions without saying so, so the database's
 * count of them all comes along: `total` is null when the reader is not told
 * it, or when it moved while the sessions were read. What is held is current
 * only while `fetchStatus` is idle and `isError` false.
 *
 * `written` is the text the names are to be kept out of. It is part of the key,
 * so that new text is never checked against names read before it arrived.
 */
export function useStudyParticipants(templateId: string, written: readonly string[]) {
  return useQuery({
    queryKey: ["study-participants", templateId, written],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const count = async () => {
        const { data, error } = await supabase.rpc("study_session_count", { tid: templateId });
        if (error) throw error;
        return data as number | null;
      };
      // Counted on both sides, so that a session created or deleted meanwhile
      // cannot make up for one that is hidden.
      const before = await count();
      const { data, error } = await supabase
        .from("test_sessions")
        .select("participant_id, participants(name)")
        .eq("template_id", templateId);
      if (error) throw error;
      const after = await count();
      return {
        sessions: data as unknown as StudyParticipantSession[],
        total: before === after ? after : null,
      };
    },
  });
}

/**
 * All that the session pages, the report and the exports read of a session but
 * its template. One constant, because a copy of it that left out the questions
 * and the answers made a report without them and no error.
 */
const SESSION_RELATIONS = `participants(*),
  task_results(*, template_tasks(*, task_questions(*)), error_logs(*, template_error_types(code, label)), hesitation_logs(*), task_question_answers(*)),
  interview_answers(*, template_questions(question_text)), sus_answers(*), instrument_answers(*)`;

/**
 * One session. The template's own questionnaires come with every version,
 * archived included: a session is shown in the words of the version it answered.
 */
const SESSION_WITH_RELATIONS = `*, templates(*, custom_instruments(*)), ${SESSION_RELATIONS}`;

/**
 * Every session of a template, newest first. The report numbers them in this
 * order. Each has the shape of a session read alone, but the questionnaires,
 * the same for all of them, are read once: the template page asks every 5 s.
 */
export async function fetchSessionsWithRelations(
  templateId: string,
): Promise<TestSessionWithRelations[]> {
  const [sessions, questionnaires] = await Promise.all([
    readAll<TestSessionWithRelations>((from, to) =>
      supabase
        .from("test_sessions")
        .select(`*, templates(*), ${SESSION_RELATIONS}`)
        .eq("template_id", templateId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    supabase.from("custom_instruments").select("*").eq("template_id", templateId),
  ]);
  // Without them an answered questionnaire would look like one with no wording.
  if (questionnaires.error) throw questionnaires.error;
  return sessions.map((s) =>
    s.templates
      ? { ...s, templates: { ...s.templates, custom_instruments: questionnaires.data } }
      : s,
  );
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

const duringIds = (tr: TestSessionWithRelations["task_results"][number]) =>
  new Set(
    (tr.template_tasks?.task_questions ?? [])
      .filter((q) => q.answer_timing === "during")
      .map((q) => q.id),
  );

/** Whether a participant's number can arrive long after its task: only with a join code. */
const expectsNumbers = (session: TestSessionWithRelations | undefined) =>
  !!session?.join_code && session.task_results.some((tr) => duringIds(tr).size > 0);

/**
 * The session for a page that shows or corrects its answers. Where a number can
 * arrive it is read again whenever the page opens. Any other session is read as
 * on every page, and so is one opened without a connection: a read that waits
 * for it would land in the middle of the work.
 */
const openedSessionQuery = (id: string | undefined) => ({
  ...sessionQuery(id),
  refetchOnMount: (query: { state: { data?: TestSessionWithRelations } }) =>
    expectsNumbers(query.state.data) && onlineManager.isOnline() ? ("always" as const) : true,
});

type Arrival = Pick<TaskQuestionAnswer, "id" | "received_at">;

/** Which answers there are and when each arrived, to compare two reads. */
const arrivals = (answers: readonly Arrival[]) =>
  answers
    .map((a) => `${a.id} ${a.received_at ?? ""}`)
    .sort()
    .join("\n");

/**
 * A session on a page that shows its answers. While it is open it is read again
 * whenever an answer arrives: a tablet that was offline can send one long after
 * the task. An evaluator who still saw "Blank" would fill it in, and a
 * correction refuses the participant's number from then on.
 *
 * The session itself is never polled, its nested select is too heavy for that. A
 * small query looks for arrivals, and only where there can be any.
 */
export function useOpenSession(id: string | undefined) {
  const session = useQuery(openedSessionQuery(id));
  const { data, dataUpdatedAt, refetch } = session;

  const expected = expectsNumbers(data);
  const resultIds = expected ? data!.task_results.map((tr) => tr.id).sort() : [];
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

/** The session with its answers to during-task questions as a later read has them. */
function withNumbers(session: TestSessionWithRelations, rows: TaskQuestionAnswer[]) {
  return {
    ...session,
    task_results: session.task_results.map((tr) => {
      const during = duringIds(tr);
      return {
        ...tr,
        task_question_answers: [
          ...(tr.task_question_answers ?? []).filter((a) => !during.has(a.question_id)),
          ...rows.filter((a) => a.task_result_id === tr.id && during.has(a.question_id)),
        ],
      };
    }),
  };
}

/**
 * A session on the page that corrects it. Only its number fields follow what is
 * stored. Every other field copies the stored value when it appears and compares
 * with the current one when it is left, so a newer answer read in between would
 * be overwritten by just looking at the field.
 *
 * So the page waits for the read on opening, and afterwards only the answers to
 * during-task questions are read again, every 10 s. They are laid over the
 * session shown here, not written to the kept one: it would pass for a fresh
 * session on the pages that show all of it.
 */
export function useSessionToEdit(id: string | undefined) {
  const read = useQuery(openedSessionQuery(id));
  const session = read.data;
  const expected = expectsNumbers(session);

  // Once shown, the page stays: "Loading..." would take what is being typed with
  // it. Done is with or without success, and a read that is paused for want of a
  // connection is not waited for.
  const shown = useRef<string | undefined>(undefined);
  const opening =
    shown.current !== id && expected && !read.isFetchedAfterMount && read.fetchStatus === "fetching";
  if (session && !opening) shown.current = id;

  const resultIds = expected
    ? session!.task_results.filter((tr) => duringIds(tr).size > 0).map((tr) => tr.id).sort()
    : [];
  const { data: numbers } = useQuery({
    queryKey: ["late-numbers", id, resultIds],
    enabled: expected && !opening,
    refetchInterval: 10_000,
    gcTime: 0,
    queryFn: async () => {
      const askedAt = Date.now();
      const { data: rows, error } = await supabase
        .from("task_question_answers")
        .select("*")
        .in("task_result_id", resultIds);
      if (error) throw error;
      return { askedAt, rows: (rows ?? []) as TaskQuestionAnswer[] };
    },
  });

  // Asked before the session was read, they can be older than a correction in it.
  const rows = numbers && numbers.askedAt >= read.dataUpdatedAt ? numbers.rows : undefined;
  const data = useMemo(() => (session && rows ? withNumbers(session, rows) : session), [session, rows]);

  return { data, isLoading: read.isLoading || opening };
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
    onSuccess: (_data, { id, ...updates }) => {
      qc.setQueryData<TestSessionWithRelations>(["sessions", id], (s) => s && { ...s, ...updates });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

type RecordedConsent = Pick<
  TestSession,
  "consent_accepted_at" | "consent_method" | "consent_text" | "consent_text_kept"
>;

/**
 * Records consent the participant gave on paper or out loud. It sends the
 * method and the study's text as the evaluator was shown it ("" when there was
 * none), and never a time: the database keeps its own copy of the text and
 * stamps the time with its clock (migration 066). A time read back and sent
 * again would be refused, because the server keeps microseconds.
 *
 * The database refuses when the study's text has changed since it was shown,
 * and treats the same record sent twice (a second press, a second tab) as a
 * no-op that returns the first one.
 */
export function useRecordConsent() {
  const qc = useQueryClient();
  return useMutation<RecordedConsent, Error, { sessionId: string; shownText: string }>({
    mutationFn: async ({ sessionId, shownText }) => {
      const { data, error } = await supabase
        .from("test_sessions")
        .update({ consent_method: "recorded_by_evaluator", consent_text: shownText })
        .eq("id", sessionId)
        .select("consent_accepted_at, consent_method, consent_text, consent_text_kept")
        .single();
      if (error) {
        throw isConsentTextChangedError(error) ? new ConsentTextChangedError() : error;
      }
      return data as RecordedConsent;
    },
    // What the database kept, not what was sent: its text and its time.
    onSuccess: (row, { sessionId }) => {
      qc.setQueryData<TestSessionWithRelations>(["sessions", sessionId], (s) => s && { ...s, ...row });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
    // After a refusal what is cached is stale: the study's text has changed,
    // or another tab recorded consent first, so the session is read again.
    // Only when the text changed does the caller wait for that read, so a
    // second try starts from the new text. Any other failure is told at once:
    // on a dropped connection the read would wait for the line to come back.
    onError: (e, { sessionId }) => {
      const read = qc.invalidateQueries({ queryKey: ["sessions", sessionId] });
      return e instanceof ConsentTextChangedError ? read : undefined;
    },
  });
}

/**
 * Offline, a save waits for the connection by default and nobody is told. A page
 * that says when a save fails asks for "always", so that it fails at once.
 */
type Offline = { networkMode?: "online" | "always" };

export function useUpdateTaskResult({ networkMode }: Offline = {}) {
  const qc = useQueryClient();
  return useMutation({
    networkMode,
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
    // Into the session already read, so that the cockpit goes on at once and
    // with the right state: on a slow line reading it all again takes seconds,
    // and whoever waits for this would wait for that too.
    onSuccess: (row) => {
      qc.setQueryData<TestSessionWithRelations>(["sessions", row.session_id], (s) =>
        s && {
          ...s,
          task_results: s.task_results.map((tr) => (tr.id === row.id ? { ...tr, ...row } : tr)),
        },
      );
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

export function useDeleteHesitationLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("hesitation_logs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

export function useUpdateInterviewAnswer({ networkMode }: Offline = {}) {
  const qc = useQueryClient();
  return useMutation({
    networkMode,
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

export function useUpsertSusAnswer({ networkMode }: Offline = {}) {
  const qc = useQueryClient();
  return useMutation({
    networkMode,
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

/**
 * A page that shows the saved answers waits until they were read again. The
 * cockpit only moves on, so there `waitForRead` is false: with several answers
 * on a slow line it would otherwise stand still for that long after each one.
 */
export function useUpsertTaskQuestionAnswer({ waitForRead = true } = {}) {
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
    onSuccess: () => {
      const read = qc.invalidateQueries({ queryKey: ["sessions"] });
      return waitForRead ? read : undefined;
    },
  });
}

// Media files live under <owner>/<sessionId>/<taskResultId>/<questionId>.<ext>
// in the private session-media bucket. Rows cascade-delete with the session,
// but storage files don't — remove them best-effort before deleting the row.
export async function deleteSessionMedia(sessionId: string) {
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
