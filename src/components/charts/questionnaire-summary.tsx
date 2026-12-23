// The questionnaires of a study other than SUS, whose tile is above this table.

import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { QuestionnaireSummary } from "@/lib/questionnaires";

/**
 * NASA-TLX is written with one decimal and UEQ-S with two, as the compare page
 * writes them; an own average with two, and an own total with one.
 */
function written(row: QuestionnaireSummary, value: number): string {
  const decimals = row.scoring === "sum" || row.key === "nasa_tlx" ? 1 : 2;
  // Adding 0 turns a negative zero into zero.
  return (Number(value.toFixed(decimals)) + 0).toFixed(decimals);
}

const writtenOn = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The badges wrap on a narrow screen, so that the column can shrink there. */
const BADGE = "max-sm:shrink max-sm:rounded-md max-sm:whitespace-normal";

/** `sharedName`: another row has this name, so the day it was written tells them apart. */
function Row({ row, sharedName }: { row: QuestionnaireSummary; sharedName: boolean }) {
  const day = sharedName && row.writtenAt ? writtenOn(row.writtenAt) : null;
  const version = row.earlierVersion ? "Earlier version" : row.noLongerAsked ? "No longer asked" : null;
  return (
    <TableRow>
      <TableHead
        scope="row"
        className="h-auto min-w-24 py-2.5 text-sm font-normal whitespace-normal text-foreground max-sm:px-1.5 sm:min-w-48"
      >
        <span lang={row.language} className="block font-medium wrap-anywhere">
          {row.name}
        </span>
        {(row.own || version) && (
          <span className="mt-1 flex flex-wrap gap-1">
            {row.own && (
              <Badge variant="outline" className={BADGE}>
                Written for this study
              </Badge>
            )}
            {version && (
              <Badge variant="secondary" className={BADGE}>
                {day ? `${version}, written ${day}` : version}
              </Badge>
            )}
          </span>
        )}
        {day && !version && (
          <span className="mt-1 block text-xs text-muted-foreground">Written {day}</span>
        )}
      </TableHead>
      <TableCell className="text-right max-sm:px-1.5">{row.n}</TableCell>
      <TableCell className="min-w-20 whitespace-normal max-sm:px-1.5 sm:whitespace-nowrap">
        {row.mean == null ? (
          <span className="block text-muted-foreground">Not answered</span>
        ) : (
          <span className="block font-medium">{written(row, row.mean)}</span>
        )}
        <span className="block text-xs text-muted-foreground">{row.scoreLabel}</span>
      </TableCell>
      <TableCell>
        {row.ci ? (
          `[${written(row, row.ci.low)}, ${written(row, row.ci.high)}]`
        ) : row.n > 0 && row.n < 2 ? (
          <span className="text-muted-foreground">Needs 2 sessions</span>
        ) : null}
      </TableCell>
      <TableCell className="min-w-56 whitespace-normal">
        {row.subscales.length === 0 && (
          <span className="sr-only">{row.n > 0 ? "None" : "No scores yet"}</span>
        )}
        {row.subscales.map((s) => (
          <span key={s.name} className="block wrap-anywhere">
            <span lang={row.language}>{s.name}</span> {written(row, s.mean)}
            {/* A total depends on how many items it adds up. */}
            {row.scoring === "sum" && s.range && ` (${s.range.low} to ${s.range.high})`}
          </span>
        ))}
      </TableCell>
    </TableRow>
  );
}

export function QuestionnaireSummaryTable({ rows }: { rows: QuestionnaireSummary[] }) {
  const title = useId();
  if (rows.length === 0) return null;
  const shared = (name: string) => rows.filter((r) => r.name === name).length > 1;
  return (
    <Card>
      <CardHeader className="max-sm:px-3">
        <CardTitle id={title}>Questionnaires</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 max-sm:px-3">
        <Table aria-labelledby={title}>
          <TableHeader>
            <TableRow>
              <TableHead className="max-sm:px-1.5">Questionnaire</TableHead>
              <TableHead className="text-right max-sm:px-1.5">Sessions</TableHead>
              <TableHead className="max-sm:px-1.5">Score</TableHead>
              <TableHead>95% CI</TableHead>
              <TableHead>Subscales</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <Row key={row.key} row={row} sharedName={shared(row.name)} />
            ))}
          </TableBody>
        </Table>
        {rows.some((r) => r.own) && (
          <p className="text-xs text-muted-foreground">
            Questionnaires written for this study are not validated: compare their scores within
            this study only.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
