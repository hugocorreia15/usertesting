import { lazy, Suspense } from "react";
import { Button } from "@/components/ui/button";
import type { SkaterGameProps } from "@/components/layout/skater-game-scene";

/** The same message without the game, for when the game is not there. */
function PlainMessage({ title, message, onRetry }: SkaterGameProps) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="text-muted-foreground">{message}</p>
      <Button onClick={onRetry ?? (() => window.location.assign("/"))}>
        {onRetry ? "Try again" : "Go to the dashboard"}
      </Button>
    </div>
  );
}

// The game brings an animation library that nothing else needs, so it loads
// only when something went wrong. Being offline is one such moment, and then
// the game cannot load either.
const Scene = lazy(() =>
  import("@/components/layout/skater-game-scene").catch(() => ({ default: PlainMessage })),
);

export function SkaterGame(props: SkaterGameProps) {
  return (
    <Suspense fallback={<PlainMessage {...props} />}>
      <Scene {...props} />
    </Suspense>
  );
}
