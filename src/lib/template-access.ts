import type { Template } from "@/types";

/** Said where someone meets a template that they can read and cannot run. */
export const CANNOT_RUN_TEMPLATE =
  "You cannot run this template. It can be run by its owner, the members of its organization and the students working on it, or by anybody when it is public.";

/**
 * Whether this person may create sessions and links for a template, as far as
 * the client can tell. The database decides (`can_run_template`, migration 067).
 * False only when it is sure to refuse: not theirs, not public and in no
 * organization, so they can read it only because they took part in its study.
 * In an organization, an assignment or a group can give access that this page
 * does not read, with or without a membership row.
 */
export function mayRunTemplate(
  template: Pick<Template, "user_id" | "org_id" | "is_public">,
  userId: string | undefined,
): boolean {
  return !userId || template.is_public || template.user_id === userId || !!template.org_id;
}
