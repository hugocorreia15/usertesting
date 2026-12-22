import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EventTimeline } from "@/components/charts/event-timeline";
import { cn } from "@/lib/utils";
import { taskEvents, type TaskEvent } from "@/lib/session-page";
import type { TaskResultWithRelations } from "@/types";

/** The glyphs of the timeline: errors are red diamonds, hesitations amber dots. */
const KINDS: Record<TaskEvent["kind"], { label: string; glyph: string }> = {
  error: { label: "Error", glyph: "rotate-45 bg-mark-error" },
  hesitation: { label: "Hesitation", glyph: "rounded-full bg-mark-hesitation" },
};

function Glyph({ kind }: { kind: TaskEvent["kind"] }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0", KINDS[kind].glyph)} />;
}

/**
 * What went wrong, task by task: where within the task each error and
 * hesitation happened, then each one with its time and its words. Only tasks
 * that logged something are listed.
 */
export function EventsTab({
  taskResults,
}: {
  taskResults: TaskResultWithRelations[];
}) {
  const withEvents = taskResults
    .map((tr) => ({ tr, events: taskEvents(tr) }))
    .filter(({ events }) => events.length > 0);

  return (
    <Card>
      <CardContent>
        {withEvents.length === 0 ? (
          <p className="text-muted-foreground">No errors or hesitations logged.</p>
        ) : (
          <div className="space-y-6">
            <p className="flex gap-3 text-xs text-muted-foreground">
              {(["error", "hesitation"] as const).map((kind) => (
                <span key={kind} className="inline-flex items-center gap-1">
                  <Glyph kind={kind} /> {KINDS[kind].label}
                </span>
              ))}
            </p>
            {withEvents.map(({ tr, events }) => (
              <section key={tr.id} className="space-y-2">
                <h3 className="min-w-0 break-words text-sm font-semibold">
                  {tr.template_tasks.name}
                  {tr.template_tasks.is_practice && (
                    <Badge variant="outline" className="ml-2 text-xs">
                      practice
                    </Badge>
                  )}
                </h3>
                <div className="max-w-md">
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
                <ol className="space-y-1 text-sm">
                  {events.map((e) => (
                    <li key={`${e.kind}-${e.id}`} className="flex items-baseline gap-2">
                      <span className="w-16 shrink-0 tabular-nums text-muted-foreground">
                        {e.t === null ? "No time" : `${e.t.toFixed(1)}s`}
                      </span>
                      <Glyph kind={e.kind} />
                      <span className="min-w-0 flex-1 break-words">
                        <span className="mr-2 font-medium">{KINDS[e.kind].label}</span>
                        <span className="text-muted-foreground">{e.text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
