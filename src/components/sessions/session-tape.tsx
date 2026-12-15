import { describeTape, type SessionTape as Tape } from "@/lib/session-tape";
import { cn } from "@/lib/utils";

/**
 * A session as a tape, from its start to its end: a tall mark is an error, a
 * short one a hesitation. The same in words for who cannot see it.
 */
export function SessionTape({
  tape,
  className,
  onClick,
}: {
  tape: Tape | undefined;
  className?: string;
  onClick?: () => void;
}) {
  const words = tape && describeTape(tape);
  return (
    <span className={cn("flex h-[26px] items-center gap-2", className)} title={words} onClick={onClick}>
      <span aria-hidden="true" className="relative h-full flex-1">
        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
        {tape?.marks.map((mark, i) => (
          <span
            key={i}
            className={cn(
              "absolute top-1/2 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-[2px]",
              mark.kind === "error" ? "h-5 bg-mark-error" : "h-2.5 bg-mark-hesitation",
            )}
            style={{ left: `${mark.at}%` }}
          />
        ))}
      </span>
      {!!tape?.unplaced && (
        <span aria-hidden="true" className="text-[13px] tabular-nums text-muted-foreground">
          +{tape.unplaced}
        </span>
      )}
      <span className="sr-only">{words}</span>
    </span>
  );
}

/** What the marks mean. Goes once above a list of tapes. */
export function TapeKey() {
  return (
    <span className="flex items-center gap-4 text-[13px] text-muted-foreground">
      <span className="flex items-center gap-[7px]">
        <span aria-hidden="true" className="h-4 w-[3px] rounded-[2px] bg-mark-error" />
        error
      </span>
      <span className="flex items-center gap-[7px]">
        <span aria-hidden="true" className="h-2 w-[3px] rounded-[2px] bg-mark-hesitation" />
        hesitation
      </span>
    </span>
  );
}
