import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { setParticipantCodes, supabase } from "@/lib/supabase";
import type { SessionInvitation, TemplateParticipantField } from "@/types";
import type { InvitationAcceptedAnswer, InvitationAnswerCount } from "@/types/database";
import { orderSessionTasks, type TaskOrderStrategy } from "@/lib/task-order";
import {
  ConsentTextChangedError,
  consentTextChanged,
  hasConsentText,
  isConsentTextChangedError,
} from "@/lib/consent-record";
import {
  acceptedAnswerRows,
  mergeScreeningValues,
  parseScreeningOutcome,
  ScreeningCheckFailedError,
  ScreeningRefusedError,
  ScreeningSaveError,
  screeningCandidates,
  screeningProblems,
  takesPlaceFirst,
  type ScreeningDraft,
  type ScreeningOutcome,
} from "@/lib/screening";
import { newUuid } from "@/lib/uuid";

async function getCurrentUserId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return user.id;
}

export function useMyInvitations({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["invitations"],
    enabled,
    queryFn: async () => {
      const userId = await getCurrentUserId();
      const { data, error } = await supabase
        .from("session_invitations")
        .select("*, templates(name)")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as (SessionInvitation & { templates: { name: string } })[];
    },
  });
}

/**
 * The links of one study, newest first, with what each accepts. Only the ones
 * the signed-in user created: nobody else may read them (migration 050).
 */
export function useTemplateInvitations(templateId: string | undefined) {
  return useQuery({
    queryKey: ["invitations", "template", templateId],
    enabled: !!templateId,
    queryFn: async () => {
      const userId = await getCurrentUserId();
      const { data, error } = await supabase
        .from("session_invitations")
        .select("*, invitation_accepted_answers(*)")
        .eq("template_id", templateId!)
        // Not only row-level security: a code supplied in this tab would let
        // somebody else's link be read too (048).
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as (SessionInvitation & {
        invitation_accepted_answers: InvitationAcceptedAnswer[];
      })[];
    },
  });
}

/**
 * How many places were taken with each accepted answer. A number each: the
 * claims themselves are read by no client (migration 071).
 */
export function useInvitationClaims(invitationId: string | undefined) {
  return useQuery({
    queryKey: ["invitation-claims", invitationId],
    enabled: !!invitationId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("invitation_answer_counts", {
        p_invitation_id: invitationId!,
      });
      if (error) throw error;
      return data as InvitationAnswerCount[];
    },
  });
}

type TemplateInvitations = NonNullable<ReturnType<typeof useTemplateInvitations>["data"]>;

/**
 * Puts what a write is known to have changed into the lists already loaded, so
 * that they stay right if reading them again fails. A read already on its way
 * may have been answered before the write, so it is dropped first.
 */
async function patchTemplateInvitations(
  qc: QueryClient,
  patch: (link: TemplateInvitations[number]) => TemplateInvitations[number],
) {
  const lists = { queryKey: ["invitations", "template"] };
  await qc.cancelQueries(lists);
  qc.setQueriesData<TemplateInvitations>(lists, (links) => links?.map(patch));
}

const refreshSharedLinks = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: ["invitations"] }),
    qc.invalidateQueries({ queryKey: ["invitation-claims"] }),
  ]);

// The hooks of these two writes say that they failed: a callback given to
// mutate() is dropped when its component goes, as on a change of tab.

/** Changes a limit in place: a row made again would start counting from zero. */
export function useUpdateAnswerCap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, cap }: { id: string; cap: number | null }) => {
      const { data, error } = await supabase
        .from("invitation_accepted_answers")
        .update({ cap })
        .eq("id", id)
        .select("id, cap");
      if (error) throw error;
      // An update that row-level security lets nothing of is no error.
      if (!data?.length) throw new Error("No limit was changed");
      return data[0] as Pick<InvitationAcceptedAnswer, "id" | "cap">;
    },
    onSuccess: (saved) =>
      patchTemplateInvitations(qc, (link) => ({
        ...link,
        invitation_accepted_answers: link.invitation_accepted_answers.map((a) =>
          a.id === saved.id ? { ...a, cap: saved.cap } : a,
        ),
      })),
    onError: () => toast.error("The limit was not saved. Try again."),
    onSettled: () => refreshSharedLinks(qc),
  });
}

interface CreateInvitationInput {
  template_id: string;
  evaluator_name: string;
  selected_task_ids: string[];
  collected_fields: string[];
  task_order_strategy?: TaskOrderStrategy;
  max_responses?: number;
  expires_at?: string;
  /** Given, even empty, for a shared link and only for one. */
  screening?: ScreeningDraft;
}

/**
 * The fields to check the questions against, and the questions in the
 * template's order. Read fresh, and before anything is written: a link that
 * asks something it has no accepted answer for turns everybody away.
 */
async function readScreening(templateId: string, draft: ScreeningDraft, outdated: () => void) {
  const { data, error } = await supabase
    .from("template_participant_fields")
    .select("*")
    .eq("template_id", templateId);
  if (error) throw error;
  const fields = data as TemplateParticipantField[];
  const { errors } = screeningProblems(draft, fields);
  if (errors.length > 0) {
    // So that the page shows the options as they are now.
    outdated();
    throw new ScreeningSaveError(`No link was created. ${errors.join(" ")}`);
  }
  const fieldIds = screeningCandidates(fields)
    .filter((f) => draft.some((q) => q.fieldId === f.id))
    .map((f) => f.id);
  return { fields, fieldIds };
}

/**
 * Writes what a new link accepts. If that fails the link is deleted again: it
 * would turn everybody away.
 */
async function saveAcceptedAnswers(
  invitationId: string,
  draft: ScreeningDraft,
  fields: TemplateParticipantField[],
) {
  const { error } = await supabase
    .from("invitation_accepted_answers")
    .insert(acceptedAnswerRows(draft, fields, invitationId));
  if (!error) return;
  const { error: notDeleted } = await supabase
    .from("session_invitations")
    .delete()
    .eq("id", invitationId);
  throw new ScreeningSaveError(
    notDeleted
      ? "The link was saved without its accepted answers and could not be removed. It turns everyone away, so no address is shown for it. Try again to make a new one."
      : "The accepted answers could not be saved, so no link was created. Try again.",
  );
}

export function useCreateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateInvitationInput) => {
      if (input.screening && input.max_responses === 1) {
        throw new ScreeningSaveError("For one person, use a personal link.");
      }
      const userId = await getCurrentUserId();
      const code = crypto.randomUUID().slice(0, 8);
      const draft = input.screening ?? [];
      const screening =
        draft.length > 0
          ? await readScreening(input.template_id, draft, () => {
              qc.invalidateQueries({ queryKey: ["templates", input.template_id] });
            })
          : null;
      const { data, error } = await supabase
        .from("session_invitations")
        .insert({
          code,
          template_id: input.template_id,
          user_id: userId,
          evaluator_name: input.evaluator_name,
          selected_task_ids: input.selected_task_ids,
          collected_fields: input.collected_fields,
          task_order_strategy: input.task_order_strategy ?? "fixed",
          max_responses: input.max_responses ?? null,
          expires_at: input.expires_at ?? null,
          // In the same insert as the link: see migration 071.
          ...(screening && { screening_field_ids: screening.fieldIds }),
        })
        .select()
        .single();
      if (error) throw error;
      const invitation = data as SessionInvitation;
      if (screening) await saveAcceptedAnswers(invitation.id, draft, screening.fields);
      return invitation;
    },
    // Also after a failure, which can leave a link behind.
    onSettled: () => qc.invalidateQueries({ queryKey: ["invitations"] }),
  });
}

export function useInvitationByCode(code: string | undefined) {
  return useQuery({
    queryKey: ["invitations", "code", code],
    enabled: !!code,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("session_invitations")
        .select(
          "*, templates(*, template_tasks(*), template_participant_fields(*))",
        )
        .eq("code", code!)
        .eq("is_active", true)
        .single();
      if (error) throw error;
      return data as SessionInvitation & {
        templates: import("@/types").TemplateWithRelations;
      };
    },
  });
}

/**
 * Asks whether somebody with these answers (field id to answer) may join, and
 * with takePlace also takes the place, once per attempt id (migration 071).
 * A refusal is returned; only having no answer at all throws
 * ScreeningCheckFailedError.
 */
export async function screenInvitation(input: {
  code: string;
  answers: Record<string, string>;
  attempt: string;
  takePlace: boolean;
}): Promise<ScreeningOutcome> {
  try {
    const { data, error } = await supabase.rpc("screen_invitation", {
      invitation_code: input.code,
      answers: input.answers,
      attempt: input.attempt,
      take_place: input.takePlace,
    });
    if (error) throw error;
    return parseScreeningOutcome(data);
  } catch (cause) {
    throw new ScreeningCheckFailedError(cause);
  }
}

/** The check after the screening questions. It takes no place. */
export function useScreenInvitation() {
  return useMutation({
    // Offline, React Query would hold the request and the page would wait
    // without a word. Sent anyway, it fails and the page says so.
    networkMode: "always",
    mutationFn: (input: { code: string; answers: Record<string, string>; attempt: string }) =>
      screenInvitation({ ...input, takePlace: false }),
  });
}

interface JoinSessionInput {
  invitation: SessionInvitation;
  participant: {
    name: string;
    email?: string;
    age?: number;
    gender?: string;
    occupation?: string;
    tech_proficiency?: "low" | "medium" | "high";
    notes?: string;
  };
  custom_field_values?: { field_id: string; value: string }[];
  /**
   * The template's consent_text exactly as the page received it, when the
   * participant read it and ticked the box; null when no consent card was
   * shown. Never a time: the database stamps that (migration 066).
   */
  consent_text_shown?: string | null;
  /**
   * Needed on a link that takes its place first (takesPlaceFirst). The page
   * makes the attempt id, a UUID: the same one for every retry with the same answers,
   * so that a retry takes no second place, and a new one when an answer
   * changes. `answers` are the screening answers, field id to answer.
   */
  place?: { attempt: string; answers?: Record<string, string> };
  /**
   * Called just before the first row about the participant is written. A
   * failure after this may have left something behind.
   */
  onWriting?: () => void;
}

export function useJoinSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: JoinSessionInput) => {
      const { invitation, participant, custom_field_values } = input;
      const shown = input.consent_text_shown ?? null;
      let fieldValues = custom_field_values ?? [];

      // A screened or capped link: take the place before anything else. The
      // database refuses here or not at all, and leaves it to us to write
      // nothing after a refusal.
      const placeFirst = takesPlaceFirst(invitation);
      if (placeFirst) {
        const { attempt, answers = {} } = input.place ?? {};
        if (!attempt) {
          throw new ScreeningCheckFailedError(new Error("No attempt id to take a place with"));
        }
        const outcome = await screenInvitation({
          code: invitation.code,
          answers,
          attempt,
          takePlace: true,
        });
        if (outcome !== "admitted") throw new ScreeningRefusedError(outcome);
        fieldValues = mergeScreeningValues(
          fieldValues,
          answers,
          invitation.screening_field_ids ?? [],
        );
      }

      // 0. The study's consent text may have been edited while the page was
      //    open. Check it before anything of the participant's is written, so
      //    a refusal leaves nothing behind; the database still refuses a
      //    mismatch that slips in between (migration 066).
      const { data: tpl, error: tErr } = await supabase
        .from("templates")
        .select("consent_text")
        .eq("id", invitation.template_id)
        .maybeSingle();
      if (tErr) throw tErr;
      if (consentTextChanged(shown, tpl?.consent_text ?? null)) {
        throw new ConsentTextChangedError();
      }

      const collectsName = invitation.collected_fields.includes("name");
      const isAnonymous = !collectsName;
      const participantName = collectsName
        ? participant.name
        : `Participant-${newUuid().slice(0, 6)}`;

      // 1. Create participant under the evaluator's user_id.
      // The id is generated here rather than read back: `.select()` after the
      // insert would need an anon SELECT policy on participants, and the one
      // that used to exist (migration 023) exposed every participant's name,
      // e-mail and notes to anonymous clients.
      const newParticipantId = newUuid();
      input.onWriting?.();
      const { error: pErr } = await supabase.from("participants").insert({
        ...participant,
        id: newParticipantId,
        name: participantName,
        user_id: invitation.user_id,
        is_anonymous: isAnonymous,
      });
      if (pErr) throw pErr;

      // 1b. Persist custom template-defined participant field values
      const filledCustom = fieldValues.filter(
        (v) => v.value.trim() !== "",
      );
      if (filledCustom.length > 0) {
        const { error: cfErr } = await supabase
          .from("participant_field_values")
          .insert(
            filledCustom.map((v) => ({
              participant_id: newParticipantId,
              field_id: v.field_id,
              value: v.value,
            })),
          );
        if (cfErr) throw cfErr;
      }

      // 2. Create test session with unique join code
      const strategy = invitation.task_order_strategy ?? "fixed";
      const joinCode = newUuid().slice(0, 8);
      // The session's own code becomes the possession proof for every write
      // that follows (session, task skeleton, interview skeleton).
      setParticipantCodes({ invite: invitation.code, join: joinCode });
      const { data: session, error: sErr } = await supabase
        .from("test_sessions")
        .insert({
          template_id: invitation.template_id,
          participant_id: newParticipantId,
          evaluator_name: invitation.evaluator_name,
          user_id: invitation.user_id,
          status: "planned",
          join_code: joinCode,
          task_order_strategy: strategy,
          // The text as it was shown, raw, so the database can compare it
          // with the study's; the database keeps its own copy and the time.
          ...(hasConsentText(shown)
            ? { consent_method: "join_form", consent_text: shown }
            : {}),
        })
        .select()
        .single();
      if (sErr) {
        throw isConsentTextChangedError(sErr) ? new ConsentTextChangedError() : sErr;
      }

      // 3. Create task_results skeleton in the strategy's order.
      // Latin-square rotation is indexed by how many participants have
      // already responded; practice tasks stay pinned first.
      if (invitation.selected_task_ids.length > 0) {
        const { data: taskFlags } = await supabase
          .from("template_tasks")
          .select("id, is_practice")
          .in("id", invitation.selected_task_ids);
        const practiceById = new Map(
          (taskFlags ?? []).map((t) => [t.id, t.is_practice]),
        );
        const orderedIds = orderSessionTasks(
          invitation.selected_task_ids.map((id) => ({
            id,
            is_practice: practiceById.get(id) ?? false,
          })),
          strategy,
          invitation.response_count,
        );
        const { error: trErr } = await supabase.from("task_results").insert(
          orderedIds.map((taskId, index) => ({
            session_id: session.id,
            task_id: taskId,
            sort_order: index,
          })),
        );
        if (trErr) throw trErr;
      }

      // 4. Create interview_answers skeleton
      const { data: questions } = await supabase
        .from("template_questions")
        .select("id")
        .eq("template_id", invitation.template_id)
        .order("sort_order");

      if (questions && questions.length > 0) {
        const { error: iaErr } = await supabase
          .from("interview_answers")
          .insert(
            questions.map((q) => ({
              session_id: session.id,
              question_id: q.id,
            })),
          );
        if (iaErr) throw iaErr;
      }

      // 5. Consume the invitation atomically (increments the counter and
      // deactivates at max_responses server-side; safe under concurrent
      // joins and independent of the caller's auth state). A link that takes
      // its place first was counted by screen_invitation, and stays active.
      if (!placeFirst) {
        const { error: uErr } = await supabase.rpc("consume_invitation", {
          invitation_code: invitation.code,
        });
        if (uErr) throw uErr;
      }

      return session;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invitations"] });
      qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
}

export function useDeactivateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from("session_invitations")
        .update({ is_active: false })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      // An update that row-level security lets nothing of is no error.
      if (!data?.length) throw new Error("No link was closed");
    },
    onSuccess: (_, id) =>
      patchTemplateInvitations(qc, (link) =>
        link.id === id ? { ...link, is_active: false } : link,
      ),
    onError: () => toast.error("The link was not closed. Try again."),
    // Also after a failure: with the reply lost, the link may be closed.
    onSettled: () => refreshSharedLinks(qc),
  });
}
