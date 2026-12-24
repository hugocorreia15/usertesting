import { useBlocker } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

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
