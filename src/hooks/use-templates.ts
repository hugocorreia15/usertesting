import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { planSync } from "@/lib/sync-plan";
import { planArchive, type ArchivePlan } from "@/lib/archive-plan";
import { activeOnly, activeProtocol } from "@/lib/active-protocol";
import {
  definitionChanged,
  followVersions,
  lastVersion,
  normalizeDefinition,
} from "@/lib/custom-instruments";
import { supabase } from "@/lib/supabase";
import type { ParticipantFieldType } from "@/lib/participant-fields";
import { newUuid } from "@/lib/uuid";
import type { CustomInstrument, CustomInstrumentDefinition } from "@/types/database";
import type {
  Template,
  TemplateWithRelations,
  TemplateTaskWithQuestions,
  TemplateCode,
  TaskGroup,
  TemplateTask,
  TemplateErrorType,
  TemplateQuestion,
  TaskQuestion,
  AnswerTiming,
} from "@/types";

async function getCurrentUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return user.id;
}

/**
 * Templates for the list page, with the counts the cards show.
 *
 * The counts come back as aggregates on the same request rather than as one
 * query per card, so a list of twenty studies is still one round trip.
 */
export type TemplateListRow = Template & {
  /** Names only, for the preview. Archived ones included. */
  custom_instruments?: { name: string; archived_at: string | null; sort_order: number }[];
  template_tasks: { count: number }[];
  test_sessions: { count: number }[];
  inspections: { count: number }[];
};

export function useTemplates() {
  return useQuery({
    queryKey: ["templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("templates")
        .select(
          "*, template_tasks(count), test_sessions(count), inspections(count), custom_instruments(name, archived_at, sort_order)",
        )
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as TemplateListRow[];
    },
  });
}

/** The counts, defaulted, since an empty relation comes back as an empty array. */
export function templateCounts(row: TemplateListRow) {
  return {
    tasks: row.template_tasks?.[0]?.count ?? 0,
    sessions: row.test_sessions?.[0]?.count ?? 0,
    inspections: row.inspections?.[0]?.count ?? 0,
  };
}

export function useMyTemplates() {
  return useQuery({
    queryKey: ["templates", "mine"],
    queryFn: async () => {
      const userId = await getCurrentUserId();
      const { data, error } = await supabase
        .from("templates")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Template[];
    },
  });
}

export function useTemplate(id: string | undefined) {
  return useQuery({
    queryKey: ["templates", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("templates")
        .select(
          "*, task_groups(*), template_tasks(*, task_questions(*)), template_error_types(*), template_questions(*), template_participant_fields(*), template_codes(*, answer_codes(*)), custom_instruments(*)",
        )
        .eq("id", id!)
        .single();
      if (error) throw error;
      // Archived questions and error types belong to the study's record, not
      // to the protocol as it stands, so the editor and the cockpit never see
      // them. Reports read them separately.
      const template = activeProtocol(data as TemplateWithRelations);
      template.task_groups.sort((a, b) => a.sort_order - b.sort_order);
      template.template_tasks.sort((a, b) => a.sort_order - b.sort_order);
      template.template_questions.sort((a, b) => a.sort_order - b.sort_order);
      return template;
    },
  });
}

// ── Input types ──────────────────────────────────────

export interface GroupInput {
  id: string;
  name: string;
  sort_order: number;
}

// answer_timing is optional on TaskQuestion for rows older than migration 065;
// a save must always state it, so it is required here.
export type TaskQuestionInput = Omit<TaskQuestion, "id" | "task_id" | "created_at" | "answer_timing"> & {
  answer_timing: AnswerTiming;
  /** Present for a question already in the template; absent for a new one. */
  id?: string;
};

export type ErrorTypeInput = Omit<TemplateErrorType, "id" | "template_id" | "created_at"> & {
  id?: string;
};
export type InterviewQuestionInput = Omit<
  TemplateQuestion,
  "id" | "template_id" | "created_at"
> & { id?: string };

/** A questionnaire the evaluator wrote. The id is as in the other inputs. */
export type CustomInstrumentInput = CustomInstrumentDefinition & { id?: string; sort_order: number };

export interface TaskInput {
  id: string;
  group_id: string | null;
  name: string;
  description: string | null;
  optimal_time_seconds: number | null;
  optimal_actions: number | null;
  is_practice?: boolean;
  sort_order: number;
  task_questions?: TaskQuestionInput[];
}

export interface ParticipantFieldInput {
  id?: string;
  label: string;
  field_type: ParticipantFieldType;
  options: string[] | null;
  rating_min?: number;
  rating_max?: number;
  sort_order: number;
}

export interface CreateTemplateInput {
  name: string;
  description?: string;
  repo_url?: string;
  consent_text?: string;
  is_public?: boolean;
  groups: GroupInput[];
  tasks: TaskInput[];
  error_types: ErrorTypeInput[];
  questions: InterviewQuestionInput[];
  participant_fields: ParticipantFieldInput[];
  instruments?: string[];
  /** Left out, the template's questionnaires stay as they are. An empty list removes them. */
  custom_instruments?: CustomInstrumentInput[];
}

// ── Create ──────────────────────────────────────

/** An unfinished template may have stayed behind; its message says which. */
class UnfinishedTemplate extends Error {}

export const duplicateFailure = (error: unknown) =>
  error instanceof UnfinishedTemplate
    ? `Failed to duplicate template: ${error.message}`
    : "Failed to duplicate template";

/**
 * Writes a new template under `id`, whose parts go in one request each. When
 * one fails, what was written is removed, so that no unfinished template stays
 * in the list and the same form can be sent again. If that fails too, the
 * error says which template to remove.
 */
async function allOrNothing<T>(id: string, name: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    // Also after the first request: it may have arrived and only its reply not.
    const { error: left } = await supabase.from("templates").delete().eq("id", id);
    if (!left) throw error;
    const why = (error as { message?: string } | null)?.message ?? "Unknown error";
    throw new UnfinishedTemplate(
      `${why}. An unfinished template called "${name}" may be in your list: delete it before you try again.`,
    );
  }
}

export function useCreateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateTemplateInput) => {
      const userId = await getCurrentUserId();
      const templateId = newUuid();
      return allOrNothing(templateId, input.name, async () => {
        // 1. Insert template
        const { data: template, error: tErr } = await supabase
          .from("templates")
          .insert({
            id: templateId,
            name: input.name,
            description: input.description || null,
            repo_url: input.repo_url || null,
            consent_text: input.consent_text || null,
            user_id: userId,
            is_public: input.is_public ?? false,
            instruments: input.instruments ?? [],
          })
          .select()
          .single();
        if (tErr) throw tErr;

        // 2. Insert groups
        if (input.groups.length > 0) {
          const { error } = await supabase.from("task_groups").insert(
            input.groups.map((g) => ({
              id: g.id,
              template_id: template.id,
              name: g.name,
              sort_order: g.sort_order,
            })),
          );
          if (error) throw error;
        }

        // 3. Insert tasks
        if (input.tasks.length > 0) {
          const { data: insertedTasks, error } = await supabase
            .from("template_tasks")
            .insert(
              input.tasks.map(({ task_questions, id, ...t }) => ({
                id,
                ...t,
                template_id: template.id,
              })),
            )
            .select();
          if (error) throw error;

          // 4. Insert task questions
          const allQuestions = (insertedTasks ?? []).flatMap((inserted) => {
            const source = input.tasks.find((t) => t.id === inserted.id);
            return (source?.task_questions ?? []).map((q) => ({
              ...q,
              task_id: inserted.id,
            }));
          });
          if (allQuestions.length > 0) {
            const { error: qErr } = await supabase.from("task_questions").insert(allQuestions);
            if (qErr) throw qErr;
          }
        }

        // 5. Insert error types
        if (input.error_types.length > 0) {
          const { error } = await supabase
            .from("template_error_types")
            .insert(input.error_types.map((e) => ({ ...e, template_id: template.id })));
          if (error) throw error;
        }

        // 6. Insert questions
        if (input.questions.length > 0) {
          const { error } = await supabase
            .from("template_questions")
            .insert(input.questions.map((q) => ({ ...q, template_id: template.id })));
          if (error) throw error;
        }

        // 7. Insert participant fields
        if (input.participant_fields.length > 0) {
          const { error } = await supabase
            .from("template_participant_fields")
            .insert(
              input.participant_fields.map(({ id: _id, ...f }) => ({
                ...f,
                template_id: template.id,
              })),
            );
          if (error) throw error;
        }

        // 8. Insert the evaluator's questionnaires
        const questionnaires = input.custom_instruments ?? [];
        if (questionnaires.length > 0) {
          const ids = await idsForInsert("custom_instruments", questionnaires);
          const { error } = await supabase.from("custom_instruments").insert(
            questionnaires.map((q, i) => ({
              ...normalizeDefinition(q),
              id: ids[i],
              sort_order: q.sort_order,
              template_id: template.id,
            })),
          );
          if (error) throw error;
        }

        return template as Template;
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["templates"] }),
  });
}

// ── Update (upsert) ──────────────────────────────────────

interface UpdateTemplateInput extends CreateTemplateInput {
  id: string;
}

/** Of the update of a template, whose variables carry the template's id. */
export const UPDATE_TEMPLATE_KEY = ["update-template"];

export function useUpdateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: UPDATE_TEMPLATE_KEY,
    mutationFn: async (input: UpdateTemplateInput) => {
      // 1. Update template metadata
      const { error: tErr } = await supabase
        .from("templates")
        .update({
          name: input.name,
          description: input.description || null,
          repo_url: input.repo_url || null,
          consent_text: input.consent_text || null,
          is_public: input.is_public ?? false,
          instruments: input.instruments ?? [],
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id);
      if (tErr) throw tErr;

      // How much participant data each question and error type holds. What is
      // answered is versioned rather than rewritten, and archived rather than
      // deleted, so the save has to know before it touches anything.
      const answerCounts = await fetchAnswerCounts(input.id);

      // 2. Sync groups (upsert + delete removed)
      await syncGroups(input.id, input.groups);

      // 3. Sync tasks, and their questions
      await syncTasks(input.id, input.tasks, answerCounts);

      // 4. Error types: answered ones are archived, not deleted
      await syncErrorTypes(input.id, input.error_types, answerCounts);

      // 5. Interview questions: same rule
      await syncQuestions(input.id, input.questions, answerCounts);

      // 6. The evaluator's questionnaires: same rule
      const renamed =
        input.custom_instruments === undefined
          ? new Map<string, string>()
          : await syncCustomInstruments(input.id, input.custom_instruments, answerCounts);

      // 7. Sync participant fields (upsert + delete removed, to
      //    preserve participant_field_values FK references)
      await syncParticipantFields(input.id, input.participant_fields);

      return renamed;
    },
    // Also after a failure, which may have saved a part. Not waited for, or a
    // read that hangs would hold back the outcome: the edit tab does not open a
    // form while the read is under way.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
    },
  });
}

async function syncGroups(templateId: string, groups: GroupInput[]) {
  if (groups.length > 0) {
    const { error } = await supabase.from("task_groups").upsert(
      groups.map((g) => ({
        id: g.id,
        template_id: templateId,
        name: g.name,
        sort_order: g.sort_order,
      })),
    );
    if (error) throw error;
  }

  // Delete groups no longer in the list
  const keepIds = groups.map((g) => g.id);
  const { data: existing } = await supabase
    .from("task_groups")
    .select("id")
    .eq("template_id", templateId);
  const toDelete = (existing ?? []).filter((g) => !keepIds.includes(g.id)).map((g) => g.id);
  if (toDelete.length > 0) {
    const { error } = await supabase.from("task_groups").delete().in("id", toDelete);
    if (error) throw error;
  }
}

/**
 * How many participant records each question and error type holds.
 *
 * One call, because the save needs it for all three tables and an editor that
 * has been open a while may be working from stale counts.
 */
async function fetchAnswerCounts(
  templateId: string,
): Promise<ReadonlyMap<string, number>> {
  const { data, error } = await supabase.rpc("template_answer_counts", {
    tid: templateId,
  });
  if (error) throw error;
  return new Map(
    ((data ?? []) as { ref_id: string; n: number }[]).map((r) => [
      r.ref_id,
      Number(r.n),
    ]),
  );
}

async function syncTasks(
  templateId: string,
  tasks: TaskInput[],
  answerCounts: ReadonlyMap<string, number>,
) {
  // Get existing task IDs
  const { data: existing } = await supabase
    .from("template_tasks")
    .select("id")
    .eq("template_id", templateId);
  const existingIds = new Set((existing ?? []).map((t) => t.id));

  // Separate existing vs new tasks
  const toUpdate = tasks.filter((t) => existingIds.has(t.id));
  const toInsert = tasks.filter((t) => !existingIds.has(t.id));
  const newIds = new Set(tasks.map((t) => t.id));
  const toDeleteIds = [...existingIds].filter((id) => !newIds.has(id));

  // Update existing tasks
  for (const task of toUpdate) {
    const { task_questions, id, ...fields } = task;
    const { error } = await supabase
      .from("template_tasks")
      .update({ ...fields, template_id: templateId })
      .eq("id", id);
    if (error) throw error;
  }

  // Insert new tasks
  if (toInsert.length > 0) {
    const { error } = await supabase.from("template_tasks").insert(
      toInsert.map(({ task_questions, ...t }) => ({ ...t, template_id: templateId })),
    );
    if (error) throw error;
  }

  // Delete removed tasks
  if (toDeleteIds.length > 0) {
    const { error } = await supabase.from("template_tasks").delete().in("id", toDeleteIds);
    if (error) throw error;
  }

  // Sync task questions for all tasks
  for (const task of tasks) {
    await syncTaskQuestions(task.id, task.task_questions ?? [], answerCounts);
  }
}

/**
 * Reconcile a task's questions, keeping the ones that are still there.
 *
 * This used to delete every question and reinsert it, with a comment calling
 * that safe because task_question_answers cascades on question_id. The cascade
 * is exactly why it was not: every answer any participant had ever given to
 * that question was deleted along with it, on every save.
 */

const UUID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AnsweredTable =
  | "task_questions"
  | "template_questions"
  | "template_error_types"
  | "custom_instruments";

/**
 * The ids to insert new rows under, in the same order.
 *
 * The editor makes an id for each row it adds and keeps it while the form is
 * open. Storing the row under another one made the next save from that form
 * delete and recreate it, and a tablet that had read the template in between
 * then answered a field that was gone. So the editor's id is kept, unless a
 * row has it already: a reworded question that was answered is archived under
 * its id, and the form goes on sending it.
 *
 * Every row gets an id, because in a batch where only some have one PostgREST
 * fills the others with null.
 */
async function idsForInsert(
  table: AnsweredTable,
  rows: readonly { id?: string | null }[],
): Promise<string[]> {
  const usable = rows.flatMap((r) => (r.id && UUID_FORM.test(r.id) ? [r.id] : []));
  const taken = new Set<string>();
  if (usable.length > 0) {
    // Archived rows count too, so no filter on archived_at.
    const { data, error } = await supabase.from(table).select("id").in("id", usable);
    if (error) throw error;
    for (const row of data ?? []) taken.add(row.id as string);
  }
  return rows.map(({ id }) => {
    if (!id || !usable.includes(id) || taken.has(id)) return crypto.randomUUID();
    taken.add(id);
    return id;
  });
}

/**
 * Apply an archive plan to one child table.
 *
 * Shared by three of the tables whose rows participants answer, so the rule that
 * an answered row is never rewritten or deleted lives in one place rather than
 * three times over. Questionnaires have applyQuestionnairePlan.
 */
async function applyArchivePlan<T extends { id?: string | null }>(
  table: Exclude<AnsweredTable, "custom_instruments">,
  plan: ArchivePlan<T>,
  parent: Record<string, string>,
) {
  for (const row of plan.toUpdate) {
    const { id, ...fields } = row;
    const { error } = await supabase
      .from(table)
      .update({ ...fields, ...parent })
      .eq("id", id!);
    if (error) throw error;
  }

  if (plan.toInsert.length > 0) {
    const ids = await idsForInsert(table, plan.toInsert);
    const { error } = await supabase
      .from(table)
      .insert(plan.toInsert.map((r, i) => ({ ...r, ...parent, id: ids[i] })));
    if (error) throw error;
  }

  // The successor is written first so the archived row can point at it.
  for (const { id, replacement } of plan.toSupersede) {
    const { id: _drop, ...fields } = replacement;
    const { data, error } = await supabase
      .from(table)
      .insert({ ...fields, ...parent })
      .select("id")
      .single();
    if (error) throw error;

    const { error: archErr } = await supabase
      .from(table)
      .update({ archived_at: new Date().toISOString(), superseded_by: data.id })
      .eq("id", id);
    if (archErr) throw archErr;
  }

  if (plan.toArchiveIds.length > 0) {
    const { error } = await supabase
      .from(table)
      .update({ archived_at: new Date().toISOString() })
      .in("id", plan.toArchiveIds);
    if (error) throw error;
  }

  // Only rows holding nothing are actually removed.
  if (plan.toDeleteIds.length > 0) {
    const { error } = await supabase.from(table).delete().in("id", plan.toDeleteIds);
    if (error) throw error;
  }
}

type QuestionShape = Pick<
  TaskQuestion,
  "question_text" | "question_type" | "options" | "rating_min" | "rating_max" | "answer_timing"
>;

/**
 * Whether what participants are asked differs. A missing timing reads as "after"
 * so saving an old template unchanged never archives a question.
 */
export function taskQuestionChanged(
  before: Partial<QuestionShape>,
  after: Partial<QuestionShape>,
): boolean {
  return (
    before.question_text !== after.question_text ||
    before.question_type !== after.question_type ||
    JSON.stringify(before.options ?? null) !== JSON.stringify(after.options ?? null) ||
    (before.rating_min ?? null) !== (after.rating_min ?? null) ||
    (before.rating_max ?? null) !== (after.rating_max ?? null) ||
    (before.answer_timing ?? "after") !== (after.answer_timing ?? "after")
  );
}

async function syncTaskQuestions(
  taskId: string,
  questions: TaskQuestionInput[],
  answerCounts: ReadonlyMap<string, number>,
) {
  const { data: existing, error } = await supabase
    .from("task_questions")
    .select("id, question_text, question_type, options, rating_min, rating_max, answer_timing")
    .eq("task_id", taskId)
    .is("archived_at", null);
  // Read as "nothing stored", a failure would insert every question again.
  if (error) throw error;

  const stored = new Map((existing ?? []).map((q) => [q.id as string, q]));

  const plan = planArchive(
    [...stored.keys()],
    questions,
    answerCounts,
    // Only the wording and the shape matter. Reordering a question is not a
    // change to what was asked, so it must not version an answered one.
    (row, id) => {
      const before = stored.get(id);
      return before ? taskQuestionChanged(before, row) : false;
    },
  );

  await applyArchivePlan("task_questions", plan, { task_id: taskId });
}

/** error_logs cascades on error_type_id, so a removed type would take its logs. */
async function syncErrorTypes(
  templateId: string,
  errorTypes: ErrorTypeInput[],
  answerCounts: ReadonlyMap<string, number>,
) {
  const { data: existing, error } = await supabase
    .from("template_error_types")
    .select("id, code, label")
    .eq("template_id", templateId)
    .is("archived_at", null);
  if (error) throw error;

  const stored = new Map((existing ?? []).map((e) => [e.id as string, e]));

  const plan = planArchive(
    [...stored.keys()],
    errorTypes,
    answerCounts,
    (row, id) => {
      const before = stored.get(id);
      return !!before && (before.code !== row.code || before.label !== row.label);
    },
  );

  await applyArchivePlan("template_error_types", plan, { template_id: templateId });
}

/** interview_answers cascades on question_id, so a removal would take them. */
async function syncQuestions(
  templateId: string,
  questions: InterviewQuestionInput[],
  answerCounts: ReadonlyMap<string, number>,
) {
  const { data: existing, error } = await supabase
    .from("template_questions")
    .select("id, question_text")
    .eq("template_id", templateId)
    .is("archived_at", null);
  if (error) throw error;

  const stored = new Map((existing ?? []).map((q) => [q.id as string, q]));

  const plan = planArchive(
    [...stored.keys()],
    questions,
    answerCounts,
    (row, id) => stored.get(id)?.question_text !== row.question_text,
  );

  await applyArchivePlan("template_questions", plan, { template_id: templateId });
}

type StoredQuestionnaire = Omit<
  CustomInstrument,
  "template_id" | "sort_order" | "revision" | "created_at"
>;
type QuestionnaireRow = { id?: string; sort_order: number } & Partial<CustomInstrumentDefinition>;

/**
 * applyArchivePlan for questionnaires, which two people may be editing at once.
 *
 * Every write to a row that was active when it was read checks that it still
 * is. Otherwise the second of two people to reword an answered questionnaire
 * would leave two versions of it being asked, one of them linked to nothing.
 *
 * Returns the new id of each row that was saved under another than it came with.
 */
async function applyQuestionnairePlan(
  templateId: string,
  plan: ArchivePlan<QuestionnaireRow>,
  stored: ReadonlyMap<string, StoredQuestionnaire>,
) {
  const parent = { template_id: templateId };
  const renamed = new Map<string, string>();
  // A new version left behind would be asked next to the version in force. If it
  // cannot be removed either, the first reason is the one to show.
  const discard = (id: string) => supabase.from("custom_instruments").delete().eq("id", id);
  const changedElsewhere = (id: string) =>
    new Error(
      `Somebody else changed "${stored.get(id)?.name.trim()}" while you had it open. Reload the page to see their version.`,
    );

  for (const { id, ...fields } of plan.toUpdate) {
    const { data, error } = await supabase
      .from("custom_instruments")
      .update({ ...fields, ...parent })
      .eq("id", id!)
      .is("archived_at", null)
      .select("id");
    if (error) throw error;
    if (!data?.length) throw changedElsewhere(id!);
  }

  if (plan.toInsert.length > 0) {
    const ids = await idsForInsert("custom_instruments", plan.toInsert);
    const { error } = await supabase
      .from("custom_instruments")
      .insert(plan.toInsert.map((r, i) => ({ ...r, ...parent, id: ids[i] })));
    if (error) throw error;

    for (const [i, { id }] of plan.toInsert.entries()) {
      if (id && id !== ids[i]) renamed.set(id, ids[i]);
    }

    // A row that came with an archived id continues that questionnaire. Linked
    // to it, the next save from the same form finds this row again. No row is
    // hit when somebody else has brought it back and linked theirs meanwhile.
    for (const [i, { id }] of plan.toInsert.entries()) {
      const last = id ? lastVersion(id, stored) : null;
      if (!last?.archived_at) continue;
      const { data: linked, error: linkErr } = await supabase
        .from("custom_instruments")
        .update({ superseded_by: ids[i] })
        .eq("id", last.id)
        .is("superseded_by", null)
        .select("id");
      if (linkErr || !linked?.length) {
        await discard(ids[i]);
        throw linkErr ?? changedElsewhere(last.id);
      }
    }
  }

  // The successor is written first so the archived row can point at it.
  for (const { id, replacement } of plan.toSupersede) {
    const { id: _drop, ...fields } = replacement;
    // The id is made here, so that the row can be removed even when the reply
    // to its insert is lost.
    const successor = newUuid();
    const { error } = await supabase
      .from("custom_instruments")
      .insert({ ...fields, ...parent, id: successor });
    if (error) {
      await discard(successor);
      throw error;
    }

    const { data: archived, error: archErr } = await supabase
      .from("custom_instruments")
      .update({ archived_at: new Date().toISOString(), superseded_by: successor })
      .eq("id", id)
      .is("archived_at", null)
      .select("id");
    if (archErr || !archived?.length) {
      // Only the reply may be lost. The old version then already points at the
      // new one, which must stay: it is the only one in force.
      const { data: original, error: readErr } = await supabase
        .from("custom_instruments")
        .select("superseded_by")
        .eq("id", id)
        .maybeSingle();
      // Not knowing, the new one stays too: two in force are better than none.
      // Only another save of the same open form puts that right. A form opened
      // later shows both and keeps both.
      if (readErr) {
        throw new Error(
          `The connection was lost while "${fields.name}" was being saved. Save again, or it may be asked twice.`,
        );
      }
      if (original?.superseded_by !== successor) {
        await discard(successor);
        throw archErr ?? changedElsewhere(id);
      }
    }
    renamed.set(id, successor);
  }

  if (plan.toArchiveIds.length > 0) {
    // One that somebody else has already archived keeps its date.
    const { error } = await supabase
      .from("custom_instruments")
      .update({ archived_at: new Date().toISOString() })
      .in("id", plan.toArchiveIds)
      .is("archived_at", null);
    if (error) throw error;
  }

  if (plan.toDeleteIds.length > 0) {
    const { error } = await supabase
      .from("custom_instruments")
      .delete()
      .in("id", plan.toDeleteIds);
    // The database keeps an answered one. The answer came after the counts.
    if (error?.code === "23503") {
      throw new Error(
        "Somebody has just answered a questionnaire you removed. Save again to archive it.",
      );
    }
    if (error) throw error;
  }
  return renamed;
}

/**
 * An answered questionnaire is replaced by a new version, never reworded.
 *
 * The form keeps the id a questionnaire had when it was opened, so a second
 * save may still name a version that the first one archived. Archived rows are
 * read as well, to find the version in force. Only active rows go into the
 * plan: a row left with an archived id is saved as a new questionnaire.
 */
async function syncCustomInstruments(
  templateId: string,
  rows: CustomInstrumentInput[],
  answerCounts: ReadonlyMap<string, number>,
) {
  const { data, error } = await supabase
    .from("custom_instruments")
    .select(
      "id, archived_at, superseded_by, name, instructions, source, language, scale_min, scale_max, low_anchor, high_anchor, scoring, items",
    )
    .eq("template_id", templateId);
  if (error) throw error;

  const stored = (data ?? []) as StoredQuestionnaire[];
  const inForce = new Map(activeOnly(stored).map((q) => [q.id, q]));

  // Unchanged wording is not sent at all. The database compares it letter by
  // letter, so trimming what was stored with a stray space would count as a
  // change, and be refused once the questionnaire is answered.
  const unchanged = new Set<string>();
  const followed = followVersions(rows, stored);
  const incoming = followed.map((row): QuestionnaireRow => {
    const place = { id: row.id, sort_order: row.sort_order };
    const before = row.id ? inForce.get(row.id) : undefined;
    if (before && !definitionChanged(before, row)) {
      unchanged.add(before.id);
      return place;
    }
    return { ...place, ...normalizeDefinition(row) };
  });

  const plan = planArchive(
    [...inForce.keys()],
    incoming,
    answerCounts,
    (_row, id) => !unchanged.has(id),
  );

  const renamed = await applyQuestionnairePlan(
    templateId,
    plan,
    new Map(stored.map((q) => [q.id, q])),
  );

  // By the id the form sent, which followVersions may already have moved on.
  return new Map(
    rows.flatMap(({ id }, i): [string, string][] => {
      const at = followed[i].id;
      const now = at && (renamed.get(at) ?? at);
      return id && now && now !== id ? [[id, now]] : [];
    }),
  );
}

async function syncParticipantFields(
  templateId: string,
  fields: ParticipantFieldInput[],
) {
  if (fields.length > 0) {
    const { error } = await supabase
      .from("template_participant_fields")
      .upsert(
        fields.map((f) => ({
          id: f.id,
          template_id: templateId,
          label: f.label,
          field_type: f.field_type,
          options: f.options,
          rating_min: f.rating_min ?? 1,
          rating_max: f.rating_max ?? 5,
          sort_order: f.sort_order,
        })),
      );
    if (error) throw error;
  }

  // Delete fields no longer present (cascades to participant_field_values)
  const keepIds = fields.map((f) => f.id).filter(Boolean);
  const { data: existing } = await supabase
    .from("template_participant_fields")
    .select("id")
    .eq("template_id", templateId);
  const toDelete = (existing ?? [])
    .filter((f) => !keepIds.includes(f.id))
    .map((f) => f.id);
  if (toDelete.length > 0) {
    const { error } = await supabase
      .from("template_participant_fields")
      .delete()
      .in("id", toDelete);
    if (error) throw error;
  }
}

// ── Duplicate ──────────────────────────────────────

type TemplateSnapshot = Omit<TemplateWithRelations, "template_tasks" | "template_codes"> & {
  template_tasks: TemplateTaskWithQuestions[];
  template_codes: TemplateCode[];
};

export function useDuplicateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const userId = await getCurrentUserId();

      // 1. Fetch the full source template (code book without answer_codes —
      //    tags are session data and must not be copied)
      const { data, error } = await supabase
        .from("templates")
        .select(
          "*, task_groups(*), template_tasks(*, task_questions(*)), template_error_types(*), template_questions(*), template_participant_fields(*), template_codes(*), custom_instruments(*)",
        )
        .eq("id", id)
        .single();
      if (error) throw error;
      const source = data as TemplateSnapshot;

      const templateId = newUuid();
      const name = `${source.name} (copy)`;
      return allOrNothing(templateId, name, async () => {
        // 2. Insert the new template
        const { data: template, error: tErr } = await supabase
          .from("templates")
          .insert({
            id: templateId,
            name,
            description: source.description,
            // A copy without it looks finished and asks participants to agree to
            // nothing. Someone else's names their contacts, so that one is left out
            // and the template says the text is missing.
            consent_text: source.user_id === userId ? source.consent_text : null,
            user_id: userId,
            is_public: false,
            instruments: source.instruments ?? [],
          })
          .select()
          .single();
        if (tErr) throw tErr;
        const newTemplate = template as Template;

        // 3. Insert groups, mapping old → new ids
        const groupIdMap = new Map<string, string>();
        if (source.task_groups.length > 0) {
          const { data: newGroups, error: gErr } = await supabase
            .from("task_groups")
            .insert(
              source.task_groups.map((g) => ({
                template_id: newTemplate.id,
                name: g.name,
                sort_order: g.sort_order,
              })),
            )
            .select();
          if (gErr) throw gErr;
          source.task_groups.forEach((g, i) =>
            groupIdMap.set(g.id, (newGroups as TaskGroup[])[i].id),
          );
        }

        // 4. Insert tasks, mapping old → new ids
        const taskIdMap = new Map<string, string>();
        if (source.template_tasks.length > 0) {
          const { data: newTasks, error: tkErr } = await supabase
            .from("template_tasks")
            .insert(
              source.template_tasks.map((t) => ({
                template_id: newTemplate.id,
                group_id: t.group_id ? groupIdMap.get(t.group_id) ?? null : null,
                sort_order: t.sort_order,
                name: t.name,
                description: t.description,
                optimal_time_seconds: t.optimal_time_seconds,
                optimal_actions: t.optimal_actions,
                is_practice: t.is_practice,
              })),
            )
            .select();
          if (tkErr) throw tkErr;
          source.template_tasks.forEach((t, i) =>
            taskIdMap.set(t.id, (newTasks as TemplateTask[])[i].id),
          );
        }

        // The copy is a protocol to run, so what was archived stays behind:
        // copied, it would come back as a question still being asked.
        // 5. Insert task questions, remapped to the new tasks
        const allQuestions = source.template_tasks.flatMap((t) =>
          activeOnly(t.task_questions).map((q) => ({
            task_id: taskIdMap.get(t.id)!,
            sort_order: q.sort_order,
            question_text: q.question_text,
            question_type: q.question_type,
            answer_timing: q.answer_timing ?? "after",
            options: q.options,
            rating_min: q.rating_min,
            rating_max: q.rating_max,
          })),
        );
        if (allQuestions.length > 0) {
          const { error: qErr } = await supabase.from("task_questions").insert(allQuestions);
          if (qErr) throw qErr;
        }

        // 6. Insert error types
        const errorTypes = activeOnly(source.template_error_types);
        if (errorTypes.length > 0) {
          const { error: eErr } = await supabase.from("template_error_types").insert(
            errorTypes.map((e) => ({
              template_id: newTemplate.id,
              code: e.code,
              label: e.label,
            })),
          );
          if (eErr) throw eErr;
        }

        // 7. Insert interview questions
        const interviewQuestions = activeOnly(source.template_questions);
        if (interviewQuestions.length > 0) {
          const { error: iErr } = await supabase.from("template_questions").insert(
            interviewQuestions.map((q) => ({
              template_id: newTemplate.id,
              sort_order: q.sort_order,
              question_text: q.question_text,
            })),
          );
          if (iErr) throw iErr;
        }

        // 8. Insert the evaluator's questionnaires, also from someone else's
        //    template: unlike the consent text, they name nobody's contacts
        const questionnaires = activeOnly(source.custom_instruments);
        if (questionnaires.length > 0) {
          const { error: cqErr } = await supabase.from("custom_instruments").insert(
            questionnaires.map((q) => ({
              ...normalizeDefinition(q),
              template_id: newTemplate.id,
              sort_order: q.sort_order,
            })),
          );
          if (cqErr) throw cqErr;
        }

        // 9. Insert participant fields
        if (source.template_participant_fields.length > 0) {
          const { error: fErr } = await supabase.from("template_participant_fields").insert(
            source.template_participant_fields.map((f) => ({
              template_id: newTemplate.id,
              label: f.label,
              field_type: f.field_type,
              options: f.options,
              rating_min: f.rating_min ?? 1,
              rating_max: f.rating_max ?? 5,
              sort_order: f.sort_order,
            })),
          );
          if (fErr) throw fErr;
        }

        // 10. Insert code book (codes only — never answer_codes)
        if ((source.template_codes ?? []).length > 0) {
          const { error: cErr } = await supabase.from("template_codes").insert(
            source.template_codes.map((c) => ({
              template_id: newTemplate.id,
              code: c.code,
              description: c.description,
              color: c.color,
              sort_order: c.sort_order,
            })),
          );
          if (cErr) throw cErr;
        }

        return newTemplate.id;
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["templates"] }),
  });
}

export function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("templates").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["templates"] }),
  });
}
