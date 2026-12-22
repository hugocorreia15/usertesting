import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EventTimeline } from "@/components/charts/event-timeline";
import type { ErrorLog, TaskResultWithRelations } from "@/types";

/** What went wrong: the kind the evaluator pressed, and the note if there is one. */
function errorText(e: ErrorLog) {
  const type = e.template_error_types;
  return [type && `${type.code}: ${type.label}`, e.description].filter(Boolean).join(". ") || "No type recorded";
}

// Timeline strips for tasks that logged events: where within each task
// the errors (red diamonds) and hesitations (amber dots) occurred.
export function EventTimelines({
  taskResults,
}: {
  taskResults: TaskResultWithRelations[];
}) {
  const withEvents = taskResults.filter(
    (tr) => tr.error_logs.length > 0 || tr.hesitation_logs.length > 0,
  );
  if (withEvents.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Event Timeline</CardTitle>
        <p className="text-xs text-muted-foreground">
          <span className="mr-3 inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rotate-45 bg-mark-error" /> Error
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-mark-hesitation" />{" "}
            Hesitation
          </span>
          {" — hover a marker for details"}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {withEvents.map((tr) => (
          <div key={tr.id} className="grid items-center gap-2 sm:grid-cols-[220px_1fr]">
            <p className="truncate text-sm" title={tr.template_tasks.name}>
              {tr.template_tasks.name}
            </p>
            <EventTimeline
              durationSeconds={
                tr.time_seconds != null ? Number(tr.time_seconds) : null
              }
              errors={tr.error_logs.map((e) => ({
                t: e.timestamp_seconds != null ? Number(e.timestamp_seconds) : null,
                label: e.description,
              }))}
              hesitations={tr.hesitation_logs.map((h) => ({
                t: h.timestamp_seconds != null ? Number(h.timestamp_seconds) : null,
                label: h.note,
              }))}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Every logged error, task by task, with its type and its time in the task. */
export function ErrorLogPanel({
  taskResults,
}: {
  taskResults: TaskResultWithRelations[];
}) {
  return (
    <Card>
      <CardContent>
        {taskResults.flatMap((tr) =>
          tr.error_logs.map((e) => ({
            ...e,
            taskName: tr.template_tasks.name,
          })),
        ).length === 0 ? (
          <p className="text-muted-foreground">No errors logged.</p>
        ) : (
          <div className="space-y-2">
            {taskResults.flatMap((tr) =>
              tr.error_logs.map((e) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between rounded-md border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {tr.template_tasks.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {errorText(e)}
                    </p>
                  </div>
                  {e.timestamp_seconds != null && (
                    <Badge variant="outline">
                      {Number(e.timestamp_seconds).toFixed(1)}s
                    </Badge>
                  )}
                </div>
              )),
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Every logged hesitation, task by task, with its note and its time in the task. */
export function HesitationsPanel({
  taskResults,
}: {
  taskResults: TaskResultWithRelations[];
}) {
  return (
    <Card>
      <CardContent>
        {taskResults.flatMap((tr) => tr.hesitation_logs).length === 0 ? (
          <p className="text-muted-foreground">No hesitations logged.</p>
        ) : (
          <div className="space-y-2">
            {taskResults.flatMap((tr) =>
              tr.hesitation_logs.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded-md border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {tr.template_tasks.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {h.note || "No note"}
                    </p>
                  </div>
                  {h.timestamp_seconds != null && (
                    <Badge variant="outline">
                      {Number(h.timestamp_seconds).toFixed(1)}s
                    </Badge>
                  )}
                </div>
              )),
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
