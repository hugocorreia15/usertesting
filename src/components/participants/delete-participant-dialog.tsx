import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useDeleteParticipant, useSessionsAtStake } from "@/hooks/use-participants";

/** Asks before deleting a participant, and says how many sessions go too. */
export function DeleteParticipantDialog({
  participant,
  open,
  onOpenChange,
}: {
  participant: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const deleteParticipant = useDeleteParticipant();
  const sessions = useSessionsAtStake(participant?.id, open);
  const checking = sessions.isFetching;
  const count = checking ? 0 : (sessions.data ?? 0);
  const held = count === 1 ? "1 session" : `${count} sessions`;

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete participant"
      description={`This will permanently delete "${participant?.name ?? "this participant"}". This action cannot be undone.`}
      confirmLabel={count > 0 ? `Delete participant and ${held}` : "Delete"}
      confirmDisabled={!participant || checking}
      onConfirm={() => {
        if (!participant) return;
        deleteParticipant.mutate(participant.id, {
          onSuccess: () => toast.success("Participant deleted"),
          onError: () => toast.error("Failed to delete"),
        });
      }}
    >
      {/* There from the start, so a screen reader hears what arrives in it. */}
      <div role="status" className="text-sm">
        {checking && (
          <p className="text-muted-foreground">Looking for this participant's sessions...</p>
        )}
        {!checking && sessions.isError && (
          <p className="text-destructive">
            Could not check whether this participant has sessions. If there are
            any, they are deleted too.
          </p>
        )}
        {count > 0 && (
          <div className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="space-y-1">
              <p className="font-medium">This participant has {held}</p>
              <p>
                Everything recorded in {count === 1 ? "it" : "them"} is deleted
                too: results, answers, recordings, reflections and reviews. To
                keep the results without the name, open a completed session and
                use Anonymize.
              </p>
            </div>
          </div>
        )}
      </div>
    </ConfirmDialog>
  );
}
