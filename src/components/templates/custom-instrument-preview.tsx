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

/** Stands in for a database id. It is never saved. */
const PREVIEW_ID = "preview";

const FRAME = "mx-auto w-full max-w-[22rem] overflow-hidden rounded-xl border bg-background";

function scoreLine(score: CustomScore, scoring: QuestionnaireScoring): string {
  const overall = `${scoring === "sum" ? "total" : "average"} ${formatScore(score.overall, scoring)}`;
  const parts = score.subscales.map((s) => `${s.name} ${formatScore(s.score, scoring)}`);
  return `With these answers: ${overall}.${parts.length > 0 ? ` ${parts.join(", ")}.` : ""}`;
}

/** What the participant sees, to answer: it shows what reversing and scoring do. */
export function CustomInstrumentPreview({
  definition,
}: {
  definition: CustomInstrumentDefinition;
}) {
  const headingId = useId();
  const d = normalizeDefinition(definition);
  // A half-typed scale has no row of buttons to draw, and the form would throw.
  const scaleIssue = validateDefinition(d).find((issue) => issue.where === "scale");

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h4 id={headingId} className="text-sm font-medium">
        What the participant sees
      </h4>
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
  }>({ text, run: 0, values: {} });
  let current = state;
  if (state.text !== text) {
    current = startsAgain(JSON.parse(state.text), definition)
      ? { text, run: state.run + 1, values: {} }
      : { ...state, text };
    setState(current);
  }
  const { run, values } = current;

  const instrument: CustomInstrument = {
    ...definition,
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
      <div className="p-2 max-lg:[&_[data-slot=card-content]]:px-3 lg:max-h-[calc(100dvh-18rem)] lg:overflow-y-auto lg:p-3">
        <InstrumentForm
          key={run}
          def={toInstrumentDef(instrument)}
          hideSubmit
          onSubmit={() => {}}
          onValuesChange={(next) => setState((s) => ({ ...s, values: next }))}
          itemNote={(number) => {
            const item = definition.items[number - 1];
            const raw = values[number];
            if (!item.reversed || raw == null) return null;
            return (
              <p className="text-center text-xs font-medium">
                {`Counts as ${scoredValue(definition, item, raw)}`}
              </p>
            );
          }}
        />
      </div>
      {/* Always there, so that a screen reader reads the score when it appears. */}
      <p
        role="status"
        className={cn("break-words text-sm font-medium tabular-nums", score && "border-t bg-card px-4 py-3")}
      >
        {score && scoreLine(score, definition.scoring)}
      </p>
    </div>
  );
}
