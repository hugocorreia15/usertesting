import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { hasMeasuredTime } from "@/lib/metrics";
import type { TaskResultWithRelations } from "@/types";

function timeColor(seconds: number | null, optimal: number | null) {
  if (seconds == null || optimal == null) return "";
  return seconds <= optimal ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400";
}

function errorColor(count: number) {
  return count > 0 ? "text-red-600 dark:text-red-400 font-semibold" : "";
}

function seqColor(rating: number | null) {
  if (rating == null) return "";
  if (rating >= 5) return "text-green-700 dark:text-green-400";
  if (rating >= 3) return "text-amber-700 dark:text-amber-400";
  return "text-red-600 dark:text-red-400";
}

/** One row per task, in the session's order, practice tasks included and marked. */
export function TaskResultsTable({
  taskResults,
}: {
  taskResults: TaskResultWithRelations[];
}) {
  return (
    <div className="rounded-md border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Task</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Time (s)</TableHead>
            <TableHead>Actions</TableHead>
            <TableHead>Errors</TableHead>
            <TableHead>Hesitations</TableHead>
            <TableHead>SEQ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {taskResults.map((tr, i) => (
            <TableRow key={tr.id}>
              <TableCell>{i + 1}</TableCell>
              <TableCell className="font-medium">
                {tr.template_tasks.name}
                {tr.template_tasks.is_practice && (
                  <Badge variant="outline" className="ml-2 text-xs">
                    practice
                  </Badge>
                )}
              </TableCell>
              <TableCell className="capitalize">
                {tr.completion_status || "—"}
              </TableCell>
              <TableCell className={cn(timeColor(
                hasMeasuredTime(tr) ? Number(tr.time_seconds) : null,
                tr.template_tasks.optimal_time_seconds ?? null,
              ))}>
                {hasMeasuredTime(tr)
                  ? Number(tr.time_seconds).toFixed(1)
                  : "—"}
              </TableCell>
              <TableCell>{tr.action_count ?? "—"}</TableCell>
              <TableCell className={cn(errorColor(tr.error_count))}>
                {tr.error_count}
              </TableCell>
              <TableCell>{tr.hesitation_count}</TableCell>
              <TableCell className={cn(seqColor(tr.seq_rating))}>
                {tr.seq_rating ?? "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
