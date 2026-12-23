// The questionnaires of a study other than SUS, whose tile is above this table.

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

function Row({ row }: { row: QuestionnaireSummary }) {
  return (
    <TableRow>
      <TableCell className="min-w-48 whitespace-normal">
        <span className="block font-medium wrap-anywhere">{row.name}</span>
        {(row.own || row.earlierVersion || row.noLongerAsked) && (
          <span className="mt-1 flex flex-wrap gap-1">
            {row.own && <Badge variant="outline">Written for this study</Badge>}
            {row.earlierVersion && <Badge variant="secondary">Earlier version</Badge>}
            {row.noLongerAsked && <Badge variant="secondary">No longer asked</Badge>}
          </span>
        )}
      </TableCell>
      <TableCell className="text-right">{row.n}</TableCell>
      <TableCell>
        {row.mean == null ? (
          <span className="block text-muted-foreground">Not answered</span>
        ) : (
          <span className="block font-medium">{written(row, row.mean)}</span>
        )}
        <span className="block text-xs text-muted-foreground">{row.scoreLabel}</span>
      </TableCell>
      <TableCell>{row.ci && `[${written(row, row.ci.low)}, ${written(row, row.ci.high)}]`}</TableCell>
      <TableCell className="min-w-56 whitespace-normal">
        {row.subscales.map((s) => (
          <span key={s.name} className="block wrap-anywhere">
            {s.name} {written(row, s.mean)}
          </span>
        ))}
      </TableCell>
    </TableRow>
  );
}

export function QuestionnaireSummaryTable({ rows }: { rows: QuestionnaireSummary[] }) {
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Questionnaires</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Questionnaire</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead>Score</TableHead>
              <TableHead>95% CI</TableHead>
              <TableHead>Subscales</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <Row key={row.key} row={row} />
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
