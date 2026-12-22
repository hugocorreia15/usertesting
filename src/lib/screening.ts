/**
 * Screening questions and limits on shared links (migration 071): the rules the
 * client needs, with no requests. screen_invitation() is the authority on who
 * is admitted; these only decide what to show and what to save.
 */
import type {
  InvitationAnswerCount,
  SessionInvitation,
  TemplateParticipantField,
} from "@/types/database";

const OUTCOMES = ["admitted", "not_eligible", "group_full", "link_full", "closed"] as const;

export type ScreeningOutcome = (typeof OUTCOMES)[number];
export type RefusalOutcome = Exclude<ScreeningOutcome, "admitted">;

export class ScreeningRefusedError extends Error {
  readonly outcome: RefusalOutcome;

  constructor(outcome: RefusalOutcome) {
    super(`Screening refused: ${outcome}`);
    this.name = "ScreeningRefusedError";
    this.outcome = outcome;
  }
}

/**
 * screen_invitation gave no answer. The place may or may not have been taken.
 * The page words this for the participant; the reason is the cause.
 */
export class ScreeningCheckFailedError extends Error {
  // Declared by hand: the compiler's lib is ES2020, with no Error options.
  readonly cause: unknown;

  constructor(cause: unknown) {
    super("Screening check failed");
    this.name = "ScreeningCheckFailedError";
    this.cause = cause;
  }
}

/** A link's questions could not be saved. The message is for the evaluator. */
export class ScreeningSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScreeningSaveError";
  }
}

/** Throws on anything that is not an outcome, so that nothing is written. */
export function parseScreeningOutcome(raw: unknown): ScreeningOutcome {
  const outcome = OUTCOMES.find((o) => o === raw);
  if (!outcome) throw new Error("Unexpected answer from screen_invitation");
  return outcome;
}

/**
 * The options as distinct answers. An empty one cannot be picked in a select,
 * and a repeated one would break the unique key of the accepted answers.
 */
export const answersOf = (field: TemplateParticipantField): string[] =>
  [...new Set(field.options ?? [])].filter((o) => o !== "");

const canScreen = (field: TemplateParticipantField) =>
  field.field_type === "select" && answersOf(field).length >= 2;

export function screeningCandidates(
  fields: TemplateParticipantField[],
): TemplateParticipantField[] {
  return fields.filter(canScreen).sort((a, b) => a.sort_order - b.sort_order);
}

export interface ScreeningQuestionDraft {
  fieldId: string;
  /** Answer to limit, null for no limit. An absent answer is not accepted. */
  accepted: Record<string, number | null>;
}
export type ScreeningDraft = ScreeningQuestionDraft[];

/** The accepted answers the field still offers, in the field's option order. */
function acceptedOf(
  question: ScreeningQuestionDraft,
  field: TemplateParticipantField,
): { answer: string; cap: number | null }[] {
  if (field.field_type !== "select") return [];
  return answersOf(field)
    .filter((answer) => Object.prototype.hasOwnProperty.call(question.accepted, answer))
    .map((answer) => ({ answer, cap: question.accepted[answer] }));
}

/** The accepted answers the field no longer offers. */
export const goneAnswers = (
  question: ScreeningQuestionDraft,
  field: TemplateParticipantField,
): string[] => Object.keys(question.accepted).filter((a) => !answersOf(field).includes(a));

/** A question that is in the draft twice counts once, as it was first. */
const oncePerField = (draft: ScreeningDraft): ScreeningDraft =>
  draft.filter((q, i) => draft.findIndex((other) => other.fieldId === q.fieldId) === i);

/** The largest value of the int columns that hold limits. */
const MAX_LIMIT = 2_147_483_647;

const isLimit = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_LIMIT;

export function screeningProblems(
  draft: ScreeningDraft,
  fields: TemplateParticipantField[],
): { errors: string[]; notes: string[] } {
  const errors = new Set<string>();
  const notes: string[] = [];

  for (const question of oncePerField(draft)) {
    const field = fields.find((f) => f.id === question.fieldId);
    if (!field) {
      errors.add("A question you chose is no longer in this template. Stop asking it.");
      continue;
    }
    if (!canScreen(field)) {
      errors.add(
        `“${field.label}” is no longer a Single Choice question with at least two answers. Stop asking it.`,
      );
      continue;
    }
    const accepted = acceptedOf(question, field);
    if (accepted.length === 0) {
      errors.add(`Accept at least one answer to “${field.label}”, or stop asking it.`);
      continue;
    }
    for (const { cap } of accepted) {
      const error = limitError(cap);
      if (error) errors.add(error);
    }
    // Said, not dropped: the link would be made without a choice still in mind.
    for (const answer of goneAnswers(question, field)) {
      errors.add(`“${answer}” is no longer an answer to “${field.label}”.`);
    }
    if (accepted.length === answersOf(field).length && accepted.every(({ cap }) => cap === null)) {
      notes.push(
        `Every answer to “${field.label}” is accepted with no limit, so it only records the answer.`,
      );
    }
  }

  return { errors: [...errors], notes };
}

export function acceptedAnswerRows(
  draft: ScreeningDraft,
  fields: TemplateParticipantField[],
  invitationId: string,
): { invitation_id: string; field_id: string; answer: string; cap: number | null }[] {
  return oncePerField(draft).flatMap((question) => {
    const field = fields.find((f) => f.id === question.fieldId);
    if (!field) return [];
    return acceptedOf(question, field).map((row) => ({
      invitation_id: invitationId,
      field_id: field.id,
      ...row,
    }));
  });
}

/** What was typed into a limit box. Blank means no limit. */
export function parseLimit(input: string): number | null | "invalid" {
  const text = input.trim();
  if (text === "") return null;
  // Digits only: Number() would also read "1e3", "3.0" and "0x10".
  if (!/^\d+$/.test(text)) return "invalid";
  const limit = Number(text);
  return isLimit(limit) ? limit : "invalid";
}

/**
 * What a limit box holds, as a number for the draft. A draft has no "invalid",
 * so text that is no limit becomes a number that is none either: 0, or one past
 * the largest for a limit that is too large. limitError words both.
 */
export function capFromText(input: string): number | null {
  const limit = parseLimit(input);
  if (limit !== "invalid") return limit;
  return /^\d*[1-9]\d*$/.test(input.trim()) ? MAX_LIMIT + 1 : 0;
}

export function limitError(cap: number | null): string | null {
  if (cap === null || isLimit(cap)) return null;
  return cap > MAX_LIMIT
    ? "That limit is too large."
    : "A limit must be a whole number of 1 or more.";
}

/**
 * The total of a shared link. A link for one person is a personal link, so
 * one is refused here, though it is a fine limit for an answer.
 */
export function totalError(total: number | null): string | null {
  return total === 1 ? "For one person, use a personal link." : limitError(total);
}

export function fieldsAfterScreening<T extends { id: string }>(
  fields: T[],
  screeningFieldIds: string[],
): T[] {
  return fields.filter((f) => !screeningFieldIds.includes(f.id));
}

/** The values to save: the screening answers replace those of the same fields. */
export function mergeScreeningValues(
  custom: { field_id: string; value: string }[],
  answers: Record<string, string>,
  screeningFieldIds: string[],
): { field_id: string; value: string }[] {
  return [
    ...custom.filter((v) => !screeningFieldIds.includes(v.field_id)),
    ...[...new Set(screeningFieldIds)]
      .filter((id) => answers[id])
      .map((id) => ({ field_id: id, value: answers[id] })),
  ];
}

export function joinedPerAnswer(counts: InvitationAnswerCount[]): Map<string, number> {
  return new Map(counts.map((c) => [c.answer_id, c.joined]));
}

type LinkShape = Pick<SessionInvitation, "max_responses" | "screening_field_ids">;

const isScreened = (inv: Pick<SessionInvitation, "screening_field_ids">) =>
  (inv.screening_field_ids?.length ?? 0) > 0;

export function isSharedLink(inv: LinkShape): boolean {
  return inv.max_responses !== 1 || isScreened(inv);
}

/**
 * Whether joining takes the place before anything is written. Personal links
 * and shared links with no total and no questions join as they always have.
 */
export function takesPlaceFirst(inv: LinkShape): boolean {
  return isScreened(inv) || (inv.max_responses !== null && inv.max_responses !== 1);
}

export type JoinStep =
  | { kind: "details" }
  | { kind: "screening" }
  | { kind: "full" }
  | { kind: "unavailable" }
  | { kind: "refused"; outcome: RefusalOutcome };

export function joinStep({
  invitation,
  templateFields,
  admitted,
  refusal,
  holdsPlace,
}: {
  invitation: Pick<SessionInvitation, "screening_field_ids" | "max_responses" | "response_count">;
  templateFields: Pick<TemplateParticipantField, "id" | "field_type" | "options">[];
  admitted: boolean;
  refusal: RefusalOutcome | null;
  /**
   * A Join of theirs was sent, so their place may be taken and the count may
   * include them, whether or not an answer came back.
   */
  holdsPlace: boolean;
}): JoinStep {
  if (refusal) return { kind: "refused", outcome: refusal };

  // One answer is enough: the database still admits on it.
  const cannotBeAsked = (invitation.screening_field_ids ?? []).some(
    (id) =>
      !templateFields.some(
        (f) => f.id === id && f.field_type === "select" && f.options?.some((o) => o !== ""),
      ),
  );
  if (cannotBeAsked) return { kind: "unavailable" };

  // A full link of the old kind is already inactive, so it never gets here.
  if (
    !holdsPlace &&
    takesPlaceFirst(invitation) &&
    invitation.max_responses !== null &&
    invitation.response_count >= invitation.max_responses
  ) {
    return { kind: "full" };
  }

  return isScreened(invitation) && !admitted ? { kind: "screening" } : { kind: "details" };
}
