import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { describeScoring, formatScore, scoreCustom, scoredValue, versionState } from "@/lib/custom-instruments";
import type { CustomInstrument, InstrumentAnswer } from "@/types";

/**
 * What a session answered to one version of a questionnaire the evaluator
 * wrote. `rows` are the answers to that version alone. Without its definition,
 * which a template made private keeps from others, only the numbers are left.
 */
export function CustomInstrumentResult({
  definition: d,
  rows,
}: {
  definition: CustomInstrument | undefined;
  rows: InstrumentAnswer[];
}) {
  if (!d) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Questionnaire</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This questionnaire's wording could not be read. Its answers are listed by item number.
          </p>
          <ul className="space-y-2">
            <NumberedAnswers rows={rows} />
          </ul>
        </CardContent>
      </Card>
    );
  }

  const state = versionState(d);
  const score = scoreCustom(d, rows);
  const answers = new Map(rows.map((r) => [r.item_number, r.score]));
  const unknown = rows.filter((r) => !d.items.some((i) => i.number === r.item_number));

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CardTitle lang={d.language} className="min-w-0 break-words text-base">
            {d.name}
          </CardTitle>
          <Badge variant="secondary">Written for this study</Badge>
          {state !== "current" && (
            <Badge variant="outline">{state === "earlier" ? "Earlier version" : "No longer asked"}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {score ? (
          <div className="space-y-2">
            <p className="text-3xl font-bold">
              {formatScore(score.overall, d.scoring)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                {describeScoring(d, d.items.length)}
              </span>
            </p>
            {score.subscales.length > 0 && (
              <div className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {score.subscales.map((s) => (
                  <div key={s.name} className="flex justify-between gap-3">
                    <span lang={d.language} className="min-w-0 break-words text-muted-foreground">
                      {s.name}
                    </span>
                    <span className="shrink-0 font-medium">
                      {formatScore(s.score, d.scoring)}
                      {/* A total depends on how many items it adds up. */}
                      {d.scoring === "sum" && (
                        <span className="font-normal text-muted-foreground">
                          {` (${s.range.low} to ${s.range.high})`}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No score: an answer is missing or off the scale.</p>
        )}
        {d.source && (
          <p className="break-words text-sm text-muted-foreground">
            Source: <span lang={d.language}>{d.source}</span>
          </p>
        )}
        <ul className="space-y-2">
          {d.items.map((item) => {
            const raw = answers.get(item.number);
            const ends = item.low_anchor && item.high_anchor && `${item.low_anchor} / ${item.high_anchor}`;
            return (
              <ItemLine
                key={item.number}
                label={
                  <>
                    <span className="font-medium">{item.number}.</span>{" "}
                    <span lang={d.language}>{item.text || ends}</span>
                    {item.text && ends && (
                      <span lang={d.language} className="mt-1 block text-xs text-muted-foreground">
                        {ends}
                      </span>
                    )}
                  </>
                }
              >
                {raw == null ? (
                  <span className="text-xs text-muted-foreground">No answer</span>
                ) : (
                  <Badge variant="outline">{`${raw}/${d.scale_max}`}</Badge>
                )}
                {raw != null && item.reversed && (
                  <span className="text-xs text-muted-foreground">
                    {`Counts as ${scoredValue(d, item, raw)}`}
                  </span>
                )}
              </ItemLine>
            );
          })}
          <NumberedAnswers rows={unknown} />
        </ul>
      </CardContent>
    </Card>
  );
}

/** Answers without the words they were given to, by item number. */
function NumberedAnswers({ rows }: { rows: InstrumentAnswer[] }) {
  return [...rows]
    .sort((a, b) => a.item_number - b.item_number)
    .map((r) => (
      <ItemLine key={r.id} label={<span className="font-medium">Item {r.item_number}</span>}>
        <Badge variant="outline">{r.score}</Badge>
      </ItemLine>
    ));
}

/** One item and, at the end of its line, what was answered. */
function ItemLine({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-md border p-3">
      <p className="min-w-0 break-words text-sm">{label}</p>
      <div className="flex shrink-0 flex-col items-end gap-1">{children}</div>
    </li>
  );
}
