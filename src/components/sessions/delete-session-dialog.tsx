import type { RefObject } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDeleteSession } from "@/hooks/use-sessions";
import { useReviewAtStake, type ReviewAtStake } from "@/hooks/use-session-review";
import { DECISION_LABEL } from "@/lib/session-review";

/** What the review holds, as far as the reader may know (migration 068). */
function reviewSentence({ posts, decision }: ReviewAtStake): string {
  const held = posts === 1 ? "one post" : `${posts} posts`;
  return decision
    ? `The instructor decided "${DECISION_LABEL[decision]}", and the review has ${held}.`
    : `The review of this session has ${held}.`;
}

/**
 * Asks before deleting a session, and says so apart when an instructor's review
 * would go with it: it is the one part that somebody else wrote, and the
 * instructor is not told.
 */
export function DeleteSessionDialog({
  sessionId,
  participant,
  open,
  onOpenChange,
  returnFocus,
  onDeleted,
}: {
  sessionId: string | undefined;
  /** Named where the page behind lists more than one session. */
  participant?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The menu that opened the dialog is closed by now, so focus goes here. */
  returnFocus: RefObject<HTMLButtonElement | null>;
  onDeleted?: () => void;
}) {
  const deleteSession = useDeleteSession();
  const review = useReviewAtStake(sessionId, open);
  const checking = review.isFetching;
  const atStake = !checking && !!review.data?.posts;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={(e) => {
          if (!returnFocus.current) return;
          e.preventDefault();
          returnFocus.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Delete Session</DialogTitle>
          <DialogDescription>
            This will permanently delete{" "}
            {participant ? `the session of ${participant}` : "this session"} and
            all its data (task results, answers, logs, reflections and the
            session review). This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {/* There from the start, so a screen reader hears what arrives in it. */}
        <div role="status" className="text-sm">
          {checking && (
            <p className="text-muted-foreground">Looking for an instructor's review...</p>
          )}
          {!checking && review.isError && (
            <p className="text-destructive">
              Could not check whether this session has an instructor's review. If
              it has one, it is deleted too.
            </p>
          )}
          {atStake && review.data && (
            <div className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div className="space-y-1">
                <p className="font-medium">This session has a review</p>
                <p>
                  {reviewSentence(review.data)} Deleting the session deletes it for
                  everyone, and the instructor is not told. If in doubt, ask them
                  first.
                </p>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!sessionId || checking || deleteSession.isPending}
            onClick={async () => {
              if (!sessionId) return;
              try {
                await deleteSession.mutateAsync(sessionId);
                toast.success("Session deleted");
                onOpenChange(false);
                onDeleted?.();
              } catch {
                toast.error("Failed to delete session");
              }
            }}
          >
            {deleteSession.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Deleting...
              </>
            ) : atStake ? (
              "Delete session and review"
            ) : (
              "Delete"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
