/**
 * First steps for the signed-in account: reads its templates, sessions, links
 * and organizations, hands them to the planner (`src/lib/first-steps.ts`), and
 * keeps "Hide these steps" in this browser, per account.
 *
 * Links and organizations are read only while the steps can still show, and
 * a failed read of either counts as none, so the dashboard never waits on them.
 */

import { useCallback, useMemo, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { templateCounts, useTemplates, type TemplateListRow } from "@/hooks/use-templates";
import { useSessions } from "@/hooks/use-sessions";
import { useMyInvitations } from "@/hooks/use-invitations";
import { useMyOrgs } from "@/hooks/use-orgs";
import { participantName } from "@/lib/participant-name";
import {
  hiddenKey,
  planFirstSteps,
  type FirstStepsPlan,
  type StepInvitation,
  type StepMembership,
  type StepSession,
  type StepTemplate,
} from "@/lib/first-steps";
import type { SessionInvitation, TestSession } from "@/types";

export interface FirstSteps {
  /** Undefined while sessions or templates are loading; null once an own session is completed. */
  plan: FirstStepsPlan | null | undefined;
  /**
   * The plan is still on its way: for a signed-in user, the templates or the
   * sessions are pending, or an enabled links or organizations read is loading.
   * False once a read fails, so a page waiting on it reaches its error or empty
   * state instead of waiting for good.
   */
  loading: boolean;
  /** Hidden on the dashboard by this account, on this browser. The list pages ignore it. */
  hidden: boolean;
  hide: () => void;
  show: () => void;
}

/** A row of `useSessions`: the session with its template's and participant's names. */
type SessionRow = TestSession & {
  templates?: { name: string } | null;
  participants?: { name?: string | null } | null;
};
type InvitationRow = SessionInvitation & { templates?: { name: string } | null };

/**
 * Completed, of one's own, and not a pilot: the planner's own test for "the
 * steps are over". The query gate uses the same one, so a student who finished
 * a pilot still has their organizations read.
 */
function isOwnCompleted(s: SessionRow, userId: string): boolean {
  return s.user_id === userId && !s.is_pilot && s.status === "completed";
}

/**
 * A link of one's own that someone can still open: not switched off, not past
 * its date, and not used up. The query already asks for one's own only; checking
 * again keeps another account's cached rows out, as for sessions.
 */
function isOpen(inv: InvitationRow, userId: string, now: number): boolean {
  return (
    inv.user_id === userId &&
    inv.is_active &&
    (inv.expires_at === null || Date.parse(inv.expires_at) > now) &&
    (inv.max_responses === null || inv.response_count < inv.max_responses)
  );
}

function toStepTemplate(row: TemplateListRow): StepTemplate {
  return {
    id: row.id,
    name: row.name,
    user_id: row.user_id,
    org_id: row.org_id,
    review_mode: row.review_mode,
    review_status: row.review_status,
    created_at: row.created_at,
    tasks: templateCounts(row).tasks,
  };
}

function toStepSession(row: SessionRow): StepSession {
  return {
    id: row.id,
    template_id: row.template_id,
    user_id: row.user_id,
    status: row.status,
    created_at: row.created_at,
    participantName: participantName(row),
    templateName: row.templates?.name ?? null,
    is_pilot: row.is_pilot === true,
  };
}

function toStepInvitation(row: InvitationRow): StepInvitation {
  return {
    id: row.id,
    template_id: row.template_id,
    created_at: row.created_at,
    templateName: row.templates?.name ?? null,
  };
}

function readHidden(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    return localStorage.getItem(hiddenKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function useFirstSteps(): FirstSteps {
  const { user } = useAuth();
  const userId = user?.id;
  const templates = useTemplates();
  const sessions = useSessions();
  const sessionRows = sessions.data as SessionRow[] | undefined;

  // Needed only once the sessions are known and none of one's own is completed.
  const enabled =
    userId !== undefined &&
    sessionRows !== undefined &&
    !sessionRows.some((s) => isOwnCompleted(s, userId));
  const invitations = useMyInvitations({ enabled });
  const orgs = useMyOrgs({ enabled });

  const plan = useMemo((): FirstStepsPlan | null | undefined => {
    if (userId === undefined || sessionRows === undefined || templates.data === undefined) {
      return undefined;
    }
    // R12: a student would see the evaluator steps for a moment, and a link
    // the session step for done, if the plan did not wait for these two.
    if (invitations.isLoading || orgs.isLoading) return undefined;

    const now = Date.now();
    const memberships: StepMembership[] = (orgs.data ?? []).flatMap((org) => {
      const mine = org.organization_members?.find((m) => m.user_id === userId);
      return mine ? [{ orgId: org.id, orgName: org.name, role: mine.role }] : [];
    });
    return planFirstSteps({
      userId,
      templates: templates.data.map(toStepTemplate),
      sessions: sessionRows.map(toStepSession),
      invitations: ((invitations.data ?? []) as InvitationRow[])
        .filter((inv) => isOpen(inv, userId, now))
        .map(toStepInvitation),
      memberships,
    });
  }, [
    userId,
    sessionRows,
    templates.data,
    invitations.data,
    invitations.isLoading,
    orgs.data,
    orgs.isLoading,
  ]);

  // What storage held when this account was first seen here; a choice made
  // since then wins, also when storage refused to keep it.
  const stored = useMemo(() => readHidden(userId), [userId]);
  const [choice, setChoice] = useState<{ userId: string; hidden: boolean } | null>(null);
  const hidden =
    userId !== undefined && choice !== null && choice.userId === userId ? choice.hidden : stored;

  const hide = useCallback(() => {
    if (userId === undefined) return;
    setChoice({ userId, hidden: true });
    try {
      localStorage.setItem(hiddenKey(userId), "1");
    } catch {}
  }, [userId]);

  const show = useCallback(() => {
    if (userId === undefined) return;
    setChoice({ userId, hidden: false });
    try {
      localStorage.removeItem(hiddenKey(userId));
    } catch {}
  }, [userId]);

  // isLoading is false for a disabled query, so links and organizations no
  // longer count once the steps are over.
  const loading =
    userId !== undefined &&
    (templates.isPending || sessions.isPending || invitations.isLoading || orgs.isLoading);

  return { plan, loading, hidden, hide, show };
}
