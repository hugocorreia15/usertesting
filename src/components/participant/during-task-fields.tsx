import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLang } from "@/lib/i18n";
import { numberValue, pressKey, type KeypadKey } from "@/lib/number-answer";
import type { StepValue } from "@/hooks/use-during-answers";
import type { TaskQuestion } from "@/types";
import { NumberKeypad } from "./number-keypad";

const EMPTY: StepValue = { text: "", notUnderstood: false };

const isEmpty = (v: StepValue | undefined) => !v || (v.text === "" && !v.notUnderstood);

/**
 * The numbers asked for while a task runs, with the keypad beside them.
 *
 * Which field is selected only changes when the participant says so: "15" and
 * "1½" take several taps, so moving on by itself would cut a number short.
 * Selection is local to this component, which the view keys by task result, so
 * a new task starts at its own first empty field.
 */
export function DuringTaskFields({
  questions,
  values,
  onChange,
  onLeaveField,
  status,
  header,
  resetAt = null,
}: {
  questions: TaskQuestion[];
  values: Record<string, StepValue>;
  onChange: (questionId: string, value: StepValue) => void;
  onLeaveField: () => void;
  status: "saved" | "saving" | "offline";
  /** The task's name and description, placed above the keypad beside the list. */
  header?: ReactNode;
  /** The task's reset time: when it changes, the evaluator reset the task. */
  resetAt?: string | null;
}) {
  const { dict } = useLang();
  const [picked, setSelected] = useState<string | null>(
    () => questions.find((q) => isEmpty(values[q.id]))?.id ?? null,
  );
  // A field can leave the task while it is selected, when the template was
  // edited. Nothing is selected then, so no key writes where nobody can see it.
  const selected = questions.some((q) => q.id === picked) ? picked : null;
  // True from selecting a field until the first key, so a digit replaces the
  // old value but a fraction can still be added to it.
  const [fresh, setFresh] = useState(true);
  const rows = useRef(new Map<string, HTMLElement>());

  // A reset empties the values a moment after reset_at changes, so the first
  // render with a new time still has the old numbers. Wait for them to go, and
  // give up if the participant has already pressed a key since.
  const [seenReset, setSeenReset] = useState(resetAt);
  const [afterReset, setAfterReset] = useState(false);
  if (resetAt !== seenReset) {
    setSeenReset(resetAt);
    setAfterReset(true);
  }
  const allEmpty = questions.every((q) => isEmpty(values[q.id]));
  useEffect(() => {
    if (!afterReset || !allEmpty) return;
    setAfterReset(false);
    setSelected(questions[0]?.id ?? null);
    setFresh(true);
  }, [afterReset, allEmpty, questions]);

  // After layout settles: on opening, the join page is still making room.
  // Also when its value changes, because the row can grow ("I didn't catch it"
  // on a wrapped label) and would end up partly hidden.
  const selectedValue = selected ? values[selected] : undefined;
  const selectedShown = selectedValue?.notUnderstood ? "?" : (selectedValue?.text ?? "");
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() =>
      rows.current.get(selected)?.scrollIntoView?.({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [selected, selectedShown]);

  const select = (id: string | null) => {
    if (id !== selected && selected) onLeaveField();
    setSelected(id);
    setFresh(true);
  };

  const onKey = (k: KeypadKey) => {
    if (!selected) return;
    setAfterReset(false);
    const current = values[selected] ?? EMPTY;
    onChange(selected, { text: pressKey(current.text, k, fresh), notUnderstood: false });
    setFresh(false);
  };

  const onNext = () => {
    if (!selected) return;
    const i = questions.findIndex((q) => q.id === selected);
    select(questions[i + 1]?.id ?? null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 md:grid md:grid-cols-2 md:grid-rows-[minmax(0,1fr)_auto] md:gap-x-6 md:gap-y-2">
      {/* On a phone the task text scrolls with the list, to leave the keypad
          its room; from md up this wrapper vanishes and the two take their
          own cells of the grid. */}
      <div className="min-h-0 flex-1 overflow-y-auto p-1 md:contents">
        {/* Gives way first when the screen is short: the keypad never shrinks. */}
        <div className="pb-3 md:col-start-2 md:row-start-1 md:min-h-0 md:overflow-y-auto md:pb-0">
          {header}
        </div>

        <ul className="space-y-2 md:col-start-1 md:row-span-2 md:row-start-1 md:min-h-0 md:overflow-y-auto md:p-1">
          {questions.map((q) => {
            const value = values[q.id];
            const isSelected = q.id === selected;
            const shown = value?.notUnderstood ? dict.live.notUnderstood : (value?.text ?? "");
            return (
              <li key={q.id}>
                <button
                  type="button"
                  ref={(el) => {
                    if (el) rows.current.set(q.id, el);
                    else rows.current.delete(q.id);
                  }}
                  aria-pressed={isSelected}
                  aria-label={`${q.question_text}: ${shown || dict.live.stepBlank}`}
                  onClick={() => select(q.id)}
                  className={cn(
                    "flex min-h-14 w-full touch-manipulation select-none items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2 text-left text-xl outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    isSelected && "border-primary bg-secondary ring-2 ring-primary",
                  )}
                >
                  <span className="min-w-0 break-words font-medium">{q.question_text}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span
                      className={cn(
                        "min-w-16 text-right text-2xl font-semibold tabular-nums",
                        value?.notUnderstood && "text-xl font-normal italic text-muted-foreground",
                      )}
                    >
                      {shown}
                    </span>
                    {/* A mark besides the border, so the selection does not rely on colour. */}
                    <ChevronLeft
                      aria-hidden="true"
                      className={cn("size-6 text-primary", !isSelected && "invisible")}
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex shrink-0 flex-col gap-2 md:col-start-2 md:row-start-2">
        <NumberKeypad
          disabled={!selected}
          onKey={onKey}
          onNotUnderstood={() => {
            if (!selected) return;
            setAfterReset(false);
            onChange(selected, { text: "", notUnderstood: true });
          }}
          onNext={onNext}
        />
        {/* A fixed height that holds the longest message in both languages on
            two lines, so the keys never move between two taps. Only the
            offline message is announced: every tap would be noise. */}
        <div className="h-[3.25rem] text-center text-xl leading-[1.3]">
          <div role="status" className="text-red-700 dark:text-red-300">
            {status === "offline" ? dict.live.stepsOffline : null}
          </div>
          {status !== "offline" && (
            <p className="text-muted-foreground">
              {/* Nothing is saved before there is something to save. */}
              {status === "saving"
                ? dict.live.stepsSaving
                : allEmpty
                  ? null
                  : dict.live.stepsSaved}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A number asked after the task, inside its form. Tapping the field opens the
 * same keypad below it, without the keys that only make sense mid-task.
 */
export function NumberAnswerField({
  label,
  text,
  onChange,
}: {
  label: string;
  text: string;
  onChange: (text: string, value: number | null) => void;
}) {
  const { dict } = useLang();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(true);

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label}: ${text || dict.live.stepBlank}`}
        onClick={() => {
          setOpen((o) => !o);
          setFresh(true);
        }}
        className={cn(
          "flex min-h-14 w-full touch-manipulation select-none items-center justify-end rounded-lg border bg-card px-4 py-2 text-2xl font-semibold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          open && "border-primary bg-secondary ring-2 ring-primary",
        )}
      >
        {text}
      </button>
      {open && (
        <div className="max-w-sm">
          <NumberKeypad
            onKey={(k) => {
              const next = pressKey(text, k, fresh);
              setFresh(false);
              onChange(next, numberValue(next));
            }}
          />
        </div>
      )}
    </div>
  );
}
