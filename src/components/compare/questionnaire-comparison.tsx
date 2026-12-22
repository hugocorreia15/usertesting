// The questionnaires both versions asked: SUS as three tiles (Before, After
// and the change), then NASA-TLX and the UEQ-S scales as rows of a table.
// Every number is written by the helpers of compare-versions, so the page
// rounds as the CSV does and never shows a raw float.

import { NoNumber, Stat } from "@/components/ui/stat";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  changeText,
  intervalText,
  MEASURES,
  readingText,
  valueText,
  type ComparisonRow,
  type Reading,
} from "@/lib/compare-versions";
import type { ConfidenceInterval } from "@/lib/stats";
import { cn } from "@/lib/utils";

const READING_COLOUR: Record<Reading, string> = {
  better: "text-good",
  worse: "text-destructive",
  unclear: "text-muted-foreground",
  too_few: "text-muted-foreground",
};

/** A reading, always in words, coloured only for a clear better or worse. */
export function ReadingWords({ reading, className }: { reading: Reading; className?: string }) {
  return <span className={cn("font-medium", READING_COLOUR[reading], className)}>{readingText(reading)}</span>;
}

/** A side's own interval, written as `AnalyticsSummary` writes the SUS one. */
function sideInterval(ci: ConfidenceInterval | null | undefined) {
  return ci && `95% CI [${ci.low.toFixed(1)}, ${ci.high.toFixed(1)}] · n=${ci.n}`;
}

function SusTiles({ row }: { row: ComparisonRow }) {
  const before = valueText(row.measure, row.before);
  const after = valueText(row.measure, row.after);
  const change = changeText(row);
  const interval = intervalText(row);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Stat label="SUS before" detail={sideInterval(row.sides?.before)}>
        {before || <NoNumber>Not answered</NoNumber>}
      </Stat>
      <Stat label="SUS after" detail={sideInterval(row.sides?.after)}>
        {after || <NoNumber>Not answered</NoNumber>}
      </Stat>
      <Stat
        label="Change"
        detail={
          change && (
            <>
              {interval && <span className="block">95% CI {interval}</span>}
              <ReadingWords reading={row.reading} className="block text-sm" />
            </>
          )
        }
      >
        {change || <NoNumber>{readingText(row.reading)}</NoNumber>}
      </Stat>
    </div>
  );
}

function Value({ row, side }: { row: ComparisonRow; side: "before" | "after" }) {
  const text = valueText(row.measure, row[side]);
  return text ? <>{text}</> : <span className="text-muted-foreground">No answers</span>;
}

function OtherRows({ rows }: { rows: ComparisonRow[] }) {
  return (
    <div className="rounded-xl border bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Questionnaire</TableHead>
            <TableHead className="text-right">Before</TableHead>
            <TableHead className="text-right">After</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead>95% CI of the change</TableHead>
            <TableHead>Reading</TableHead>
            <TableHead className="text-right">n</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.measure}>
              <TableCell>
                <span className="block font-medium">{MEASURES[row.measure].label}</span>
                <span className="block text-xs text-muted-foreground">{MEASURES[row.measure].unit}</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <Value row={row} side="before" />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <Value row={row} side="after" />
              </TableCell>
              <TableCell className="text-right tabular-nums">{changeText(row)}</TableCell>
              <TableCell className="tabular-nums">{intervalText(row)}</TableCell>
              <TableCell>
                <ReadingWords reading={row.reading} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {`${row.nBefore} / ${row.nAfter}`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Nothing when the versions share no questionnaire; the notices say why. */
export function QuestionnaireComparison({ rows }: { rows: ComparisonRow[] }) {
  const sus = rows.find((r) => r.measure === "sus");
  const others = rows.filter((r) => r.measure !== "sus");
  if (!sus && others.length === 0) return null;
  return (
    <section aria-labelledby="compare-questionnaires" className="space-y-4">
      <h2 id="compare-questionnaires" className="text-lg font-bold">
        Questionnaires
      </h2>
      {sus && <SusTiles row={sus} />}
      {others.length > 0 && <OtherRows rows={others} />}
    </section>
  );
}
