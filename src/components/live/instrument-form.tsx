import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { InstrumentDef } from "@/lib/instruments";
import { useLang, format, localizeInstrument } from "@/lib/i18n";

/**
 * How the buttons and end labels of an n-point scale fit the room there is for
 * them, which is the form's container and not the window: a preview or a page
 * beside a sidebar is narrow on a wide screen. Buttons stay 44 px (n of them in
 * a row take 50n - 6 px). Narrower than that they sit in columns, with no
 * button alone on the last row. Up to 7 points the two end labels go beside the
 * row once it and two 96 px columns fit, and not on a phone (under 384 px).
 * Whole class names, so that Tailwind finds them.
 */
const SIDE_384 = {
  box: "@min-[384px]:flex @min-[384px]:flex-wrap @min-[384px]:items-center @min-[384px]:gap-2",
  low: "@min-[384px]:w-24 @min-[384px]:text-right",
  high: "@min-[384px]:w-24 @min-[384px]:text-left",
};

const SCALE_LAYOUT: Record<
  number,
  { buttons: string; button?: string; side?: { box: string; low: string; high: string } }
> = {
  2: { buttons: "flex", side: SIDE_384 },
  3: { buttons: "flex", side: SIDE_384 },
  4: {
    buttons: "flex",
    side: {
      box: "@min-[402px]:flex @min-[402px]:flex-wrap @min-[402px]:items-center @min-[402px]:gap-2",
      low: "@min-[402px]:w-24 @min-[402px]:text-right",
      high: "@min-[402px]:w-24 @min-[402px]:text-left",
    },
  },
  5: {
    buttons: "grid grid-cols-3 @min-[244px]:flex",
    button: "w-full @min-[244px]:w-11",
    side: {
      box: "@min-[452px]:flex @min-[452px]:flex-wrap @min-[452px]:items-center @min-[452px]:gap-2",
      low: "@min-[452px]:w-24 @min-[452px]:text-right",
      high: "@min-[452px]:w-24 @min-[452px]:text-left",
    },
  },
  6: {
    buttons: "grid grid-cols-3 @min-[294px]:flex",
    button: "w-full @min-[294px]:w-11",
    side: {
      box: "@min-[502px]:flex @min-[502px]:flex-wrap @min-[502px]:items-center @min-[502px]:gap-2",
      low: "@min-[502px]:w-24 @min-[502px]:text-right",
      high: "@min-[502px]:w-24 @min-[502px]:text-left",
    },
  },
  7: {
    buttons: "grid grid-cols-4 @min-[344px]:flex",
    button: "w-full @min-[344px]:w-11",
    side: {
      box: "@min-[552px]:flex @min-[552px]:flex-wrap @min-[552px]:items-center @min-[552px]:gap-2",
      low: "@min-[552px]:w-24 @min-[552px]:text-right",
      high: "@min-[552px]:w-24 @min-[552px]:text-left",
    },
  },
  8: {
    buttons: "grid grid-cols-4 @min-[394px]:flex",
    button: "w-full @min-[394px]:w-11",
  },
  9: {
    buttons: "grid grid-cols-3 @min-[244px]:grid-cols-5 @min-[444px]:flex",
    button: "w-full @min-[444px]:w-11",
  },
  10: {
    buttons: "grid grid-cols-4 @min-[244px]:grid-cols-5 @min-[494px]:flex",
    button: "w-full @min-[494px]:w-11",
  },
  11: {
    buttons: "grid grid-cols-4 @min-[294px]:grid-cols-6 @min-[544px]:flex",
    button: "w-full @min-[544px]:w-11",
  },
};

// Generic renderer for a questionnaire: NASA-TLX, UEQ-S or the evaluator's own.
// TLX items use a 0–100 stepped slider; scales of up to 11 points render as
// buttons with the two anchors.
export function InstrumentForm({
  def: rawDef,
  onSubmit,
  submitting,
  hideSubmit,
  onValuesChange,
  itemNote,
  headingAs: Heading = "h2",
}: {
  def: InstrumentDef;
  onSubmit: (answers: { item_number: number; score: number }[]) => void;
  submitting?: boolean;
  hideSubmit?: boolean;
  onValuesChange?: (values: Record<number, number>) => void;
  /** Drawn under an item's buttons, by item number. */
  itemNote?: (itemNumber: number) => ReactNode;
  /** The level of the name's heading, for a form that is part of a longer page. */
  headingAs?: "h2" | "h4";
}) {
  const [values, setValues] = useState<Record<number, number>>({});
  const { dict } = useLang();
  const def = localizeInstrument(rawDef, dict);
  const allAnswered = def.items.every((i) => values[i.number] != null);

  const set = (item: number, score: number) => {
    // releasing a slider repeats the value its last change reported
    if (values[item] === score) return;
    const next = { ...values, [item]: score };
    setValues(next);
    onValuesChange?.(next);
  };

  const isButtonScale = def.step === 1 && def.max - def.min <= 10;
  const points = def.max - def.min + 1;
  const layout = SCALE_LAYOUT[points];

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="text-center">
        <Heading lang={def.textLang} className="break-words text-xl font-semibold">
          {def.name}
        </Heading>
        {def.description && (
          <p lang={def.textLang} className="mt-1 break-words text-sm text-muted-foreground">
            {def.description}
          </p>
        )}
      </div>

      {def.items.map((item) => (
        <Card key={item.number}>
          <CardContent className="space-y-3 pt-4 pb-3">
            {item.prompt && (
              <CardTitle lang={def.textLang} className="break-words text-sm font-medium">
                {item.prompt}
              </CardTitle>
            )}

            {isButtonScale ? (
              // Where there is little room the two end labels share a line above
              // the buttons; the order in the page stays low, buttons, high.
              <div className="@container">
                <div className={cn("grid grid-cols-2 gap-x-4 gap-y-2", layout.side?.box)}>
                  <span
                    lang={def.textLang}
                    className={cn(
                      "col-start-1 row-start-1 min-w-0 break-words text-xs text-muted-foreground",
                      layout.side?.low,
                    )}
                  >
                    {item.lowAnchor}
                  </span>
                  <div className={cn("col-span-2 justify-center gap-1.5", layout.buttons)}>
                    {Array.from({ length: points }, (_, i) => def.min + i).map((score) => (
                      <Button
                        key={score}
                        type="button"
                        size="sm"
                        aria-label={format(dict.live.ratingOf, {
                          i: score,
                          max: def.max,
                        })}
                        aria-pressed={values[item.number] === score}
                        variant={
                          values[item.number] === score ? "default" : "outline"
                        }
                        className={cn("h-11 w-11 px-0", layout.button)}
                        onClick={() => set(item.number, score)}
                      >
                        {score}
                      </Button>
                    ))}
                  </div>
                  <span
                    lang={def.textLang}
                    className={cn(
                      "col-start-2 row-start-1 min-w-0 break-words text-right text-xs text-muted-foreground",
                      layout.side?.high,
                    )}
                  >
                    {item.highAnchor}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  type="range"
                  aria-label={item.prompt || `${item.lowAnchor} / ${item.highAnchor}`}
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  value={values[item.number] ?? (def.min + def.max) / 2}
                  onChange={(e) => set(item.number, Number(e.target.value))}
                  // releasing the thumb without moving still counts as an
                  // answer (e.g. deliberately choosing the midpoint)
                  onPointerUp={(e) =>
                    set(item.number, Number((e.target as HTMLInputElement).value))
                  }
                  className={cn(
                    "w-full accent-primary",
                    values[item.number] == null && "opacity-60",
                  )}
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span lang={def.textLang}>{item.lowAnchor}</span>
                  <span
                    className={cn(
                      "font-medium",
                      values[item.number] != null && "text-foreground",
                    )}
                  >
                    {values[item.number] != null
                      ? values[item.number]
                      : dict.instruments.slideToAnswer}
                  </span>
                  <span lang={def.textLang}>{item.highAnchor}</span>
                </div>
              </div>
            )}
            {itemNote?.(item.number)}
          </CardContent>
        </Card>
      ))}

      {!hideSubmit && (
        <div className="flex justify-end">
          <Button
            className="h-11"
            disabled={!allAnswered || submitting}
            onClick={() =>
              onSubmit(
                def.items.map((i) => ({
                  item_number: i.number,
                  score: values[i.number],
                })),
              )
            }
          >
            {submitting ? dict.common.submitting : dict.common.submit}
          </Button>
        </div>
      )}
    </div>
  );
}
