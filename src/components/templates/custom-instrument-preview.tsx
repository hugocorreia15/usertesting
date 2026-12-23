import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

interface Answered {
  /** The wording these answers were given to. */
  wording: string;
  values: Record<number, number>;
  /** The items' cards belong to InstrumentForm, so "Counts as" is put into them. */
  cards: Element[];
}

const NOTHING: Omit<Answered, "wording"> = { values: {}, cards: [] };

function AnswerableForm({ definition }: { definition: CustomInstrumentDefinition }) {
  const formRef = useRef<HTMLDivElement>(null);
  // The form starts again with the wording, so no answer stays under new words.
  // Only the form: the frame around it keeps its place while an item is typed.
  const wording = JSON.stringify([
    definition.scale_min,
    definition.scale_max,
    definition.low_anchor,
    definition.high_anchor,
    definition.items,
  ]);
  const [answered, setAnswered] = useState<Answered>({ wording, ...NOTHING });
  // Cleared, not only left out, so that undoing a change does not bring them back.
  if (answered.wording !== wording) setAnswered({ wording, ...NOTHING });
  const { values, cards } = answered.wording === wording ? answered : NOTHING;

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
      <div
        ref={formRef}
        className="p-2 max-lg:[&_[data-slot=card-content]]:px-3 lg:max-h-[calc(100dvh-18rem)] lg:overflow-y-auto lg:p-3"
      >
        <InstrumentForm
          key={wording}
          def={toInstrumentDef(instrument)}
          hideSubmit
          onSubmit={() => {}}
          onValuesChange={(next) => {
            const cards = formRef.current?.querySelectorAll('[data-slot="card-content"]') ?? [];
            setAnswered({ wording, values: next, cards: [...cards] });
          }}
        />
        {definition.items.map((item, index) => {
          const raw = values[item.number];
          if (!item.reversed || raw == null || !cards[index]) return null;
          return createPortal(
            <p className="text-center text-xs font-medium">
              {`Counts as ${scoredValue(definition, item, raw)}`}
            </p>,
            cards[index],
            String(item.number),
          );
        })}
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
