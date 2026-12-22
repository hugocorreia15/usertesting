import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Loader2, ShieldOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAnonymizeSession, useDeleteSession } from "@/hooks/use-sessions";

// Retroactive anonymization: identity lives on the participants row,
// so this affects ALL of the participant's sessions. Irreversible.
export function AnonymizeSessionDialog({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const anonymizeSession = useAnonymizeSession();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          tooltip="Remove this participant's name, email, notes and custom fields from all their sessions. Metrics are kept. Cannot be undone."
        >
          <ShieldOff className="mr-2 h-4 w-4" />
          Anonymize
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Anonymize this participant?</DialogTitle>
          <DialogDescription>
            This replaces the participant's name with a random identifier
            and removes their email, notes and custom field values across
            ALL of their sessions. Demographics (age, gender, occupation,
            tech proficiency) and all metrics are kept. This action cannot
            be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={anonymizeSession.isPending}
            onClick={async () => {
              try {
                await anonymizeSession.mutateAsync(sessionId);
                toast.success("Participant anonymized");
                setOpen(false);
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
  onDeleted,
}: {
  sessionId: string;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const deleteSession = useDeleteSession();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button tooltip="Delete this session and everything recorded in it" variant="destructive" size="icon">
          <Trash2 className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete Session</DialogTitle>
          <DialogDescription>
            This will permanently delete this session and all its data (task
            results, answers, logs). This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={deleteSession.isPending}
            onClick={async () => {
              try {
                await deleteSession.mutateAsync(sessionId);
                toast.success("Session deleted");
                setOpen(false);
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
