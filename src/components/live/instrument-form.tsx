import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { InstrumentDef } from "@/lib/instruments";
import { useLang, format, localizeInstrument } from "@/lib/i18n";

/**
 * Columns for 8 to 11 buttons on a narrow screen, by the room there is, so that
 * no button is under 44 px and none is left alone on the last row.
 */
const WIDE_COLUMNS: Record<number, string> = {
  8: "grid-cols-4",
  9: "grid-cols-3 @min-[244px]:grid-cols-5",
  10: "grid-cols-4 @min-[244px]:grid-cols-5",
  11: "grid-cols-4 @min-[294px]:grid-cols-6",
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
}: {
  def: InstrumentDef;
  onSubmit: (answers: { item_number: number; score: number }[]) => void;
  submitting?: boolean;
  hideSubmit?: boolean;
  onValuesChange?: (values: Record<number, number>) => void;
}) {
  const [values, setValues] = useState<Record<number, number>>({});
  const { dict } = useLang();
  const def = localizeInstrument(rawDef, dict);
  const allAnswered = def.items.every((i) => values[i.number] != null);

  const set = (item: number, score: number) => {
    const next = { ...values, [item]: score };
    setValues(next);
    onValuesChange?.(next);
  };

  const isButtonScale = def.step === 1 && def.max - def.min <= 10;
  const points = def.max - def.min + 1;
  // Beyond 7 buttons the end labels do not fit beside them on every screen from
  // `sm` up, so those scales keep the labels above at all widths.
  const isWide = points > 7;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="text-center">
        <h2 lang={def.textLang} className="text-xl font-semibold">
          {def.name}
        </h2>
        <p lang={def.textLang} className="mt-1 text-sm text-muted-foreground">
          {def.description}
        </p>
      </div>

      {def.items.map((item) => (
        <Card key={item.number}>
          <CardContent className="space-y-3 pt-4 pb-3">
            {item.prompt && (
              <CardTitle lang={def.textLang} className="text-sm font-medium">
                {item.prompt}
              </CardTitle>
            )}

            {isButtonScale ? (
              // On a narrow screen the two end labels share a line above the
              // buttons; the order in the page stays low, buttons, high.
              <div
                className={cn(
                  "grid grid-cols-2 gap-x-4 gap-y-2",
                  !isWide && "sm:flex sm:flex-wrap sm:items-center sm:gap-2",
                )}
              >
                <span
                  lang={def.textLang}
                  className={cn(
                    "col-start-1 row-start-1 min-w-0 break-words text-xs text-muted-foreground",
                    !isWide && "sm:w-24 sm:text-right",
                  )}
                >
                  {item.lowAnchor}
                </span>
                <div className={cn("col-span-2", isWide && "@container")}>
                  <div
                    className={cn(
                      "gap-1.5",
                      isWide
                        ? cn("grid sm:flex sm:justify-center", WIDE_COLUMNS[points])
                        : "flex flex-wrap justify-center sm:justify-start",
                    )}
                  >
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
                        className={cn("h-11 w-11", isWide && "w-full px-0 sm:max-w-11 sm:flex-1")}
                        onClick={() => set(item.number, score)}
                      >
                        {score}
                      </Button>
                    ))}
                  </div>
                </div>
                <span
                  lang={def.textLang}
                  className={cn(
                    "col-start-2 row-start-1 min-w-0 break-words text-right text-xs text-muted-foreground",
                    !isWide && "sm:w-24 sm:text-left",
                  )}
                >
                  {item.highAnchor}
                </span>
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
          </CardContent>
        </Card>
      ))}

      {!hideSubmit && (
        <div className="flex justify-end">
          <Button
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
