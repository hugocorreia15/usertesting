// Each pair of tasks on one measure at a time, because the units differ: a
// dumbbell of Before and After, then a table with the change, its 95%
// interval and a reading. Every number is written by the helpers of
// compare-versions, so the page rounds as the CSV does.

import { useMemo, useState, type JSX } from "react";
import { ReadingWords } from "@/components/compare/questionnaire-comparison";
import { VersionDumbbell } from "@/components/compare/version-dumbbell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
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
  compareTask,
  intervalText,
  valueText,
  type ComparisonRow,
  type ComparisonSide,
  type TaskMatch,
  type TaskMeasure,
} from "@/lib/compare-versions";

const MEASURE_OPTIONS: { value: TaskMeasure; label: string }[] = [
  { value: "completion", label: "Completion" },
  { value: "time", label: "Time" },
  { value: "errors", label: "Errors" },
  { value: "actions", label: "Actions" },
  { value: "seq", label: "Ease" },
];

/**
 * What the dots and the Before and After columns hold. Time is a typical
 * time, not the average of the Analytics page, and says so.
 */
const HEADING: Record<TaskMeasure, string> = {
  completion: "Completion",
  time: "Typical time (geometric mean)",
  errors: "Errors per participant",
  actions: "Actions per participant",
  seq: "Ease (SEQ, 1 to 7)",
};

function Value({ row, side }: { row: ComparisonRow; side: "before" | "after" }) {
  const text = valueText(row.measure, row[side]);
  return text ? <>{text}</> : <span className="text-muted-foreground">No values</span>;
}

/** A pair made by hand names its After task too, which has another name. */
function TaskName({ row }: { row: ComparisonRow }) {
  const pair = row.pair!;
  return (
    <>
      <span className="block font-medium">{pair.before.name}</span>
      {pair.by === "hand" && (
        <span className="block text-xs text-muted-foreground">In After: {pair.after.name}</span>
      )}
    </>
  );
}

function ChangeCell({ row }: { row: ComparisonRow }) {
  const change = changeText(row);
  const interval = intervalText(row);
  return (
    <>
      {change && <span className="block">{change}</span>}
      {interval && <span className="block text-xs text-muted-foreground">{interval}</span>}
    </>
  );
}

/**
 * The tasks paired in `match`, compared on the measure the switch picks.
 * Nothing when no task is paired: the pairing line above says so. With no
 * sessions on a side there is no chart, because the page's notice already
 * says why; the table keeps its rows, as the CSV does.
 */
export function TaskComparison({
  match,
  before,
  after,
}: {
  match: TaskMatch;
  before: ComparisonSide;
  after: ComparisonSide;
}): JSX.Element | null {
  const [measure, setMeasure] = useState<TaskMeasure>("completion");
  const rows = useMemo(
    () => match.pairs.map((pair) => compareTask(pair, before.sessions, after.sessions, measure)),
    [match, before, after, measure],
  );
  if (rows.length === 0) return null;
  const chart = before.sessions.length > 0 && after.sessions.length > 0;

  return (
    <div className="space-y-4">
      <Segmented label="Measure" options={MEASURE_OPTIONS} value={measure} onChange={setMeasure} />
      <Card>
        <CardHeader>
          <CardTitle id="compare-task-measure">{HEADING[measure]}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {chart && <VersionDumbbell rows={rows} measure={measure} />}
          <Table aria-labelledby="compare-task-measure">
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead className="text-right">Before</TableHead>
                <TableHead className="text-right">After</TableHead>
                <TableHead>Change (95% CI)</TableHead>
                <TableHead>Reading</TableHead>
                <TableHead className="text-right">n</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.pair!.before.id}>
                  <TableCell className="min-w-40 whitespace-normal">
                    <TaskName row={row} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Value row={row} side="before" />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Value row={row} side="after" />
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <ChangeCell row={row} />
                  </TableCell>
                  <TableCell>
                    <ReadingWords reading={row.reading} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{`${row.nBefore} / ${row.nAfter}`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground">
            An interval that includes no change means these sessions cannot tell the versions apart on that measure.
            It does not show they are the same. Even with no real change, about one in twenty intervals reads Better
            after or Worse after by chance, so trust a reading more when the task's other measures and the sessions
            agree.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
