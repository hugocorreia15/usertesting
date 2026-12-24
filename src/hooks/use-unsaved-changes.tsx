import { useBlocker } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** How many pages hold changes that are not saved. */
let holding = 0;

/** For signing out, which ends the session before any page is left. */
export const hasUnsavedChanges = () => holding > 0;

/** Where the app itself sends somebody whose session ended: nothing could be saved. */
const NOT_ASKED = ["/login", "/complete-profile"];

export function UnsavedChangesDialog({
  open,
  onStay,
  onLeave,
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}): ReactNode {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onStay();
      }}
      title="Leave without saving?"
      description="You have changes on this page that are not saved. They are lost if you leave."
      cancelLabel="Stay"
      confirmLabel="Leave without saving"
      onConfirm={onLeave}
    />
  );
}

/**
 * Asks before the page is left with changes that are not saved, by a link, the
 * back button or closing the tab, where the browser asks in its own words.
 * Returns the dialog, to be put anywhere in the page.
 */
export function useUnsavedChanges(unsaved: boolean): ReactNode {
  useEffect(() => {
    if (!unsaved) return;
    holding++;
    return () => void holding--;
  }, [unsaved]);
  const blocker = useBlocker({
    // Another search of the same page, such as a tab in the address, leaves nothing.
    shouldBlockFn: ({ current, next }) =>
      unsaved && next.pathname !== current.pathname && !NOT_ASKED.includes(next.pathname),
    enableBeforeUnload: () => unsaved,
    withResolver: true,
  });
  return (
    <UnsavedChangesDialog
      open={blocker.status === "blocked"}
      onStay={() => blocker.reset?.()}
      onLeave={() => blocker.proceed?.()}
    />
  );
}
