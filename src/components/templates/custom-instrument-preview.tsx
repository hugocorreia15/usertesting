import { useId, useState } from "react";
import { InstrumentForm } from "@/components/live/instrument-form";
import { cn } from "@/lib/utils";
import {
  customKey,
  formatScore,
  normalizeDefinition,
  scoreCustom,
  scoredValue,
  toInstrumentDef,
  validateDefinition,
  type CustomScore,
} from "@/lib/custom-instruments";
import type {
  CustomInstrument,
  CustomInstrumentDefinition,
  QuestionnaireScoring,
} from "@/types/database";

/** What a questionnaire is called while it has no name. */
export const UNTITLED = "Untitled questionnaire";

/** Stands in for a database id. It is never saved. */
const PREVIEW_ID = "preview";

const FRAME =
  "mx-auto w-full max-w-[22rem] overflow-hidden rounded-xl border bg-background lg:flex lg:min-h-0 lg:flex-col";

function scoreLine(score: CustomScore, scoring: QuestionnaireScoring): string {
  const overall = `${scoring === "sum" ? "total" : "average"} ${formatScore(score.overall, scoring)}`;
  const parts = score.subscales.map((s) => `${s.name} ${formatScore(s.score, scoring)}`);
  return `With these answers: ${overall}.${parts.length > 0 ? ` ${parts.join(", ")}.` : ""}`;
}

/** What the participant sees, to answer: it shows what reversing and scoring do. */
export function CustomInstrumentPreview({
  definition,
  skipTo,
}: {
  definition: CustomInstrumentDefinition;
  /** The id of the control after the preview, for a keyboard to go past every rating. */
  skipTo?: string;
}) {
  const headingId = useId();
  const d = normalizeDefinition(definition);
  // A half-typed scale has no row of buttons to draw, and the form would throw.
  const scaleIssue = validateDefinition(d).find((issue) => issue.where === "scale");

  return (
    // Relative, for what only a screen reader gets: it is placed absolutely.
    // Beside the fields it is short enough to end above the form's save bar from
    // the moment the card's head is at the top: the ratings scroll, the score stays.
    <section
      aria-labelledby={headingId}
      className="relative space-y-2 lg:flex lg:max-h-[calc(100dvh-16rem)] lg:flex-col"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 pr-1">
        <h3 id={headingId} className="text-sm font-medium">
          What the participant sees
        </h3>
        {skipTo && !scaleIssue && (
          <a
            href={`#${skipTo}`}
            // Without the address: the router would take that for a visit.
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(skipTo)?.focus();
            }}
            className="sr-only rounded-sm text-sm text-primary underline underline-offset-4 outline-hidden focus:not-sr-only focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Skip the preview
          </a>
        )}
      </div>
      {scaleIssue ? (
        <p className={cn(FRAME, "p-4 text-sm text-muted-foreground")}>{scaleIssue.message}</p>
      ) : (
        <AnswerableForm definition={d} />
      )}
    </section>
  );
}

/** What an item says, without its number: that is its place. */
const contents = (d: CustomInstrumentDefinition) =>
  d.items.map(({ number: _, ...content }) => JSON.stringify(content));

/**
 * True when the answers no longer belong to the items in their places: another
 * scale, another number of items, or the same items in another order. A change
 * of words is none of these. A move is known by the items being the same ones,
 * which an edit of one item never leaves them.
 */
function startsAgain(before: CustomInstrumentDefinition, after: CustomInstrumentDefinition): boolean {
  if (before.scale_min !== after.scale_min || before.scale_max !== after.scale_max) return true;
  const [a, b] = [contents(before), contents(after)];
  if (a.length !== b.length) return true;
  return a.join() !== b.join() && a.sort().join() === b.sort().join();
}

function AnswerableForm({ definition }: { definition: CustomInstrumentDefinition }) {
  // `definition` is a new object at every render, so its text is compared.
  const text = JSON.stringify(definition);
  const [state, setState] = useState<{
    text: string;
    /** Goes up each time the form starts again. */
    run: number;
    values: Record<number, number>;
    /** The item last answered, or last marked reversed: what to read out. */
    last: number | null;
  }>({ text, run: 0, values: {}, last: null });
  let current = state;
  if (state.text !== text) {
    const before: CustomInstrumentDefinition = JSON.parse(state.text);
    if (startsAgain(before, definition)) {
      current = { text, run: state.run + 1, values: {}, last: null };
    } else {
      const marked = definition.items.find((i, at) => i.reversed && !before.items[at].reversed);
      current = { ...state, text, last: marked?.number ?? state.last };
    }
    setState(current);
  }
  const { run, values, last } = current;

  /** What an answer to a reversed item counts as, or null for any other. */
  const countsAs = (number: number): number | null => {
    const item = definition.items[number - 1];
    const raw = values[number];
    return item.reversed && raw != null ? scoredValue(definition, item, raw) : null;
  };
  const lastCountsAs = last == null ? null : countsAs(last);

  const instrument: CustomInstrument = {
    ...definition,
    name: definition.name || UNTITLED,
    id: PREVIEW_ID,
    template_id: "",
    sort_order: 0,
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "",
  };
  const score = scoreCustom(
    instrument,
    Object.entries(values).map(([number, value]) => ({
      instrument: customKey(PREVIEW_ID),
      item_number: Number(number),
      score: value,
    })),
  );

  return (
    <div className={FRAME}>
      {/* A plain block: in a grid or a flex column the form would shrink. */}
      {/* On a phone the cards around this one take room the participant has, so
          it is given back here: five buttons then stay in one row. */}
      <div className="p-2 max-lg:[&_[data-slot=card-content]]:px-3 lg:min-h-0 lg:overflow-y-auto lg:p-3">
        <InstrumentForm
          key={run}
          def={toInstrumentDef(instrument)}
          hideSubmit
          onSubmit={() => {}}
          headingAs="h4"
          onValuesChange={(next) =>
            setState((s) => ({
              ...s,
              values: next,
              last: definition.items.find((i) => next[i.number] !== s.values[i.number])?.number ?? s.last,
            }))
          }
          itemNote={(number) => {
            const value = countsAs(number);
            return (
              value != null && (
                <p className="text-center text-xs font-medium">{`Counts as ${value}`}</p>
              )
            );
          }}
        />
      </div>
      {/* Both are always there, so that a screen reader reads them out when their
          text changes, and not the form with them. */}
      <p role="status" className="sr-only">
        {lastCountsAs != null && `Item ${last} counts as ${lastCountsAs}`}
      </p>
      <p
        role="status"
        className={cn(
          "break-words text-sm font-medium tabular-nums",
          // Many subscales scroll here too, or they would leave no room for the ratings.
          score && "border-t bg-card px-4 py-3 lg:max-h-40 lg:shrink-0 lg:overflow-y-auto",
        )}
      >
        {score && scoreLine(score, definition.scoring)}
      </p>
    </div>
  );
}
