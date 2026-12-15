import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface NoTimeDialogProps {
  open: boolean;
  onBack: () => void;
  onWithoutTime: () => void;
}

/** Asked when an outcome is chosen while the clock still shows zero. */
export function NoTimeDialog({ open, onBack, onWithoutTime }: NoTimeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onBack()}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>The clock was not started</DialogTitle>
          <DialogDescription>
            This task has no time. You can go back and start the clock, or close the task without a
            time: it stays blank in the results and out of the averages. A time can be written in later
            through Edit Data.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onWithoutTime}>
            Close without a time
          </Button>
          <Button onClick={onBack}>Back to the task</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
