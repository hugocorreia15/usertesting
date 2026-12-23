import { useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Eye,
  Loader2,
  MoreHorizontal,
  PenLine,
  Play,
  Scale,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAnonymizeSession, useDeleteSession } from "@/hooks/use-sessions";
import type { TestSessionWithRelations } from "@/types";

interface DialogProps {
  sessionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The menu that opened the dialog is closed by now, so focus goes here. */
  returnFocus: RefObject<HTMLButtonElement | null>;
}

function focusOnClose(returnFocus: RefObject<HTMLElement | null>) {
  return (e: Event) => {
    if (!returnFocus.current) return;
    e.preventDefault();
    returnFocus.current.focus();
  };
}

/**
 * Whether the reader last moved with a pointer rather than with Tab.
 * `:focus-visible` cannot tell: it stays true through the focus that a menu and
 * a dialog move by script, even when the mouse opened them.
 */
function useByPointer() {
  const byPointer = useRef(false);
  useEffect(() => {
    const pointer = () => {
      byPointer.current = true;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Tab") byPointer.current = false;
    };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, []);
  return byPointer;
}

// Retroactive anonymization: identity lives on the participants row,
// so this affects ALL of the participant's sessions. Irreversible.
export function AnonymizeSessionDialog({
  sessionId,
  open,
  onOpenChange,
  returnFocus,
}: DialogProps) {
  const anonymizeSession = useAnonymizeSession();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={focusOnClose(returnFocus)}>
        <DialogHeader>
          <DialogTitle>Anonymize this participant?</DialogTitle>
          <DialogDescription>
            This replaces the participant's name with a random identifier
            and removes their email, notes and custom field values across
            ALL of their sessions. Demographics (age, gender, occupation,
            tech proficiency) and all metrics are kept, with the answers to
            every questionnaire, including ones you wrote. This action cannot
            be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={anonymizeSession.isPending}
            onClick={async () => {
              try {
                await anonymizeSession.mutateAsync(sessionId);
                toast.success("Participant anonymized");
                onOpenChange(false);
              } catch (err) {
                toast.error(
                  err instanceof Error
                    ? err.message
                    : "Failed to anonymize participant",
                );
              }
            }}
          >
            {anonymizeSession.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Anonymizing...
              </>
            ) : (
              "Anonymize"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteSessionDialog({
  sessionId,
  open,
  onOpenChange,
  returnFocus,
  onDeleted,
}: DialogProps & { onDeleted: () => void }) {
  const deleteSession = useDeleteSession();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={focusOnClose(returnFocus)}>
        <DialogHeader>
          <DialogTitle>Delete Session</DialogTitle>
          <DialogDescription>
            This will permanently delete this session and all its data (task
            results, answers, logs, reflections and the session review). This
            action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={deleteSession.isPending}
            onClick={async () => {
              try {
                await deleteSession.mutateAsync(sessionId);
                toast.success("Session deleted");
                onOpenChange(false);
                onDeleted();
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
            ) : (
              "Delete"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SessionActions({
  session,
  userId,
  onDeleted,
}: {
  session: TestSessionWithRelations;
  userId: string | undefined;
  onDeleted: () => void;
}) {
  const sessionId = session.id;
  const [anonymizing, setAnonymizing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const byPointer = useByPointer();

  return (
    <div className="flex flex-wrap gap-2">
      {session.status === "in_progress" && (
        <Button
          variant="outline"
          asChild
          tooltip="Watch this session live, read-only, and add timestamped notes"
        >
          <Link to="/sessions/$sessionId/observe" params={{ sessionId }}>
            <Eye className="mr-2 h-4 w-4" />
            Observe
          </Link>
        </Button>
      )}
      <Button
        variant="outline"
        asChild
        tooltip="Score the tasks yourself, without changing the recorded data, to see how far two raters agree"
      >
        <Link to="/sessions/$sessionId/corate" params={{ sessionId }}>
          <Scale className="mr-2 h-4 w-4" />
          Co-rate
        </Link>
      </Button>
      {session.status !== "completed" && session.user_id === userId && (
        <Button
          asChild
          tooltip="Run the session: time each task and log actions, errors and hesitations"
        >
          <Link to="/sessions/$sessionId/live" params={{ sessionId }}>
            <Play className="mr-2 h-4 w-4" />
            Live Mode
          </Link>
        </Button>
      )}
      <Button
        asChild
        variant="outline"
        tooltip="Correct the recorded results by hand, for example a miscounted error"
      >
        <Link to="/sessions/$sessionId/edit" params={{ sessionId }}>
          <PenLine className="mr-2 h-4 w-4" />
          Edit Data
        </Link>
      </Button>
      {/* Both are the owner's alone on the server, so nobody else gets the menu. */}
      {session.user_id === userId && (
        <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButton}
              variant="outline"
              size="icon"
              tooltip="More actions"
              // A menu or dialog closed with the mouse hands focus back, which
              // would open the tooltip again. Keyboard focus still shows it.
              onFocus={(e) => {
                if (byPointer.current) e.preventDefault();
              }}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {session.status === "completed" &&
              session.participants?.is_anonymous !== true && (
                <DropdownMenuItem onSelect={() => setAnonymizing(true)}>
                  <ShieldOff />
                  Anonymize
                </DropdownMenuItem>
              )}
            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
              <Trash2 />
              Delete session
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {/* Outside the menu, and always mounted: anonymizing takes its item away
            while the dialog is still closing. */}
        <AnonymizeSessionDialog
          sessionId={sessionId}
          open={anonymizing}
          onOpenChange={setAnonymizing}
          returnFocus={menuButton}
        />
        <DeleteSessionDialog
          sessionId={sessionId}
          open={deleting}
          onOpenChange={setDeleting}
          returnFocus={menuButton}
          onDeleted={onDeleted}
        />
        </>
      )}
    </div>
  );
}
