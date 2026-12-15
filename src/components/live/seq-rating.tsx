import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SEQ_SCALE } from "@/lib/constants";
import { ChevronLeft } from "lucide-react";

interface SeqRatingProps {
  open: boolean;
  /** The rating is on its way: it stays open until the task is saved. */
  saving?: boolean;
  onSelect: (rating: number) => void;
  /** The outcome was pressed by mistake: nothing is saved and the task goes on. */
  onBack: () => void;
}

export function SeqRating({ open, saving = false, onSelect, onBack }: SeqRatingProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onBack()}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Single Ease Question</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Overall, how easy or difficult was this task?
        </p>
        <div className="flex justify-between gap-2 py-4">
          {SEQ_SCALE.map((n) => (
            <Button
              key={n}
              aria-label={`${n} of 7`}
              variant="outline"
              className="h-12 w-12 text-lg transition-all duration-200 hover:text-primary hover:border-accent hover:bg-primary/5"
              disabled={saving}
              onClick={() => onSelect(n)}
            >
              {n}
            </Button>
          ))}
        </div>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Very difficult</span>
          <span>Very easy</span>
        </div>
        <Button variant="ghost" size="sm" className="self-start" disabled={saving} onClick={onBack}>
          <ChevronLeft className="h-4 w-4" />
          Back to the task
        </Button>
      </DialogContent>
    </Dialog>
  );
}
