import { cn } from "@/lib/utils";
import { useLang } from "@/lib/i18n";
import type { KeypadKey } from "@/lib/number-answer";

// Plain buttons rather than the shared Button: the tablet user may be older and
// hurried, so every key is at least 64 px, and touch-action stops two quick
// taps from zooming the page instead of pressing twice.
const key =
  "flex h-16 min-w-16 touch-manipulation select-none items-center justify-center rounded-lg border bg-background text-2xl font-semibold shadow-xs outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-accent disabled:cursor-not-allowed disabled:opacity-40 dark:bg-input/30";

const DIGITS: KeypadKey[][] = [
  ["1", "2", "3", "½"],
  ["4", "5", "6", "¼"],
  ["7", "8", "9", "¾"],
];

export function NumberKeypad({
  onKey,
  onNotUnderstood,
  onNext,
  disabled = false,
}: {
  onKey: (key: KeypadKey) => void;
  onNotUnderstood?: () => void;
  onNext?: () => void;
  /** Nothing is selected, so a key would have nowhere to go. */
  disabled?: boolean;
}) {
  const { dict } = useLang();

  return (
    <div className="grid grid-cols-4 gap-2">
      {DIGITS.flat().map((k) => (
        <button key={k} type="button" disabled={disabled} className={key} onClick={() => onKey(k)}>
          {k}
        </button>
      ))}
      <button
        type="button"
        disabled={disabled}
        className={key}
        aria-label={dict.live.deleteKey}
        onClick={() => onKey("delete")}
      >
        <span aria-hidden="true">⌫</span>
      </button>
      <button
        type="button"
        disabled={disabled}
        className={cn(key, !onNotUnderstood && "col-span-3")}
        onClick={() => onKey("0")}
      >
        0
      </button>
      {onNotUnderstood && (
        <button
          type="button"
          disabled={disabled}
          className={cn(key, "col-span-2 px-2 text-xl leading-tight")}
          onClick={onNotUnderstood}
        >
          {dict.live.notUnderstood}
        </button>
      )}
      {onNext && (
        <button
          type="button"
          disabled={disabled}
          className={cn(
            key,
            "col-span-4 border-primary bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80 dark:bg-primary",
          )}
          onClick={onNext}
        >
          {dict.live.nextField}
        </button>
      )}
    </div>
  );
}
