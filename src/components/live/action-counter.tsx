import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Minus, Plus } from "lucide-react";

interface ActionCounterProps {
  count: number;
  optimalActions: number | null;
  onIncrement: () => void;
  onDecrement: () => void;
}

export function ActionCounter({
  count,
  optimalActions,
  onIncrement,
  onDecrement,
}: ActionCounterProps) {
  const deviation =
    optimalActions != null ? count - optimalActions : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Actions</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-center gap-4">
          <Button aria-label="Remove one action"
            variant="outline"
            size="icon"
            onClick={onDecrement}
            disabled={count <= 0}
            className="h-12 w-12"
          >
            <Minus className="h-5 w-5" />
          </Button>
          <span
            className="min-w-[3ch] text-center font-mono text-4xl font-bold tabular-nums"
          >
            {count}
          </span>
          <Button aria-label="Add one action"
            variant="outline"
            size="icon"
            onClick={onIncrement}
            className="h-12 w-12"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
        {deviation != null && (
          <p
            className={`mt-2 text-center text-sm ${
              deviation > 0
                ? "text-destructive"
                : deviation === 0
                  ? "text-good"
                  : "text-muted-foreground"
            }`}
          >
            {deviation > 0 ? `+${deviation}` : deviation} from optimal
          </p>
        )}
      </CardContent>
    </Card>
  );
}
