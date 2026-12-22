import type { OrganizationWithRelations, Template } from "@/types";

/** Said where someone meets a template that they can read and cannot run. */
export const CANNOT_RUN_TEMPLATE =
  "You cannot run this template. It can be run by its owner, the members of its organization and the students working on it, or by anybody when it is public.";

/**
 * Whether this person may create sessions and links for a template, as far as
 * the client can tell. The database decides (`can_run_template`, migration 067).
 * False only when it is sure to refuse: a template can also be read by someone
 * who only took part in its study. A student's assignments are not read here,
 * so for a student of the organization the answer is yes.
 */
export function mayRunTemplate(
  template: Pick<Template, "user_id" | "org_id" | "is_public">,
  userId: string | undefined,
  orgs: OrganizationWithRelations[] | undefined,
): boolean {
  if (!userId || template.is_public || template.user_id === userId) return true;
  if (!template.org_id) return false;
  if (!orgs) return true;
  const org = orgs.find((o) => o.id === template.org_id);
  return !!org?.organization_members.some((m) => m.user_id === userId);
}
