import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { sessionAgreement } from "@/lib/agreement";
import type { ObserverNote } from "@/types";

function fmtPct(x: number) {
  return `${Math.round(x * 100)}%`;
}
function fmtKappa(k: number | null) {
  return k == null ? "—" : k.toFixed(2);
}

export function AgreementCard({
  taskResults,
  raterScores,
}: {
  taskResults: import("@/types").TaskResultWithRelations[];
  raterScores: import("@/types").RaterScore[];
}) {
  const primary = taskResults
    .filter((tr) => !tr.template_tasks.is_practice)
    .map((tr) => ({
      task_id: tr.task_id,
      completion_status: tr.completion_status,
      action_count: tr.action_count,
      error_count: tr.error_count,
      hesitation_count: tr.hesitation_count,
      seq_rating: tr.seq_rating,
    }));
  const agreements = sessionAgreement(primary, raterScores);
  if (agreements.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inter-rater Agreement</CardTitle>
        <p className="text-sm text-muted-foreground">
          Each co-rater scored the tasks independently; values compare
          them against the primary evaluator. Completion status uses
          Cohen's kappa (with the Landis &amp; Koch band); counts show
          exact-match rate and mean absolute difference.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {agreements.map((a) => (
          <div key={a.raterId} className="rounded-md border p-3">
            <p className="mb-2 text-sm font-medium">
              {a.raterEmail ?? `${a.raterId.slice(0, 8)}…`}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                ({a.completion.n} shared task
                {a.completion.n === 1 ? "" : "s"})
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <p className="text-[10px] text-muted-foreground">
                  Completion (kappa)
                </p>
                <p className="text-lg font-bold leading-tight">
                  {fmtKappa(a.completion.kappa)}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {a.completion.label}, {fmtPct(a.completion.observed)} agree
                </p>
              </div>
              {(
                [
                  ["Actions", a.actions],
                  ["Errors", a.errors],
                  ["Hesitations", a.hesitations],
                  ["SEQ", a.seq],
                ] as const
              ).map(([label, m]) => (
                <div key={label}>
                  <p className="text-[10px] text-muted-foreground">
                    {label} (exact / MAD)
                  </p>
                  <p className="text-lg font-bold leading-tight">
                    {fmtPct(m.exact)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    MAD {m.meanAbsDiff.toFixed(1)}
                    {m.pearson != null && `, r ${m.pearson.toFixed(2)}`}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** What observers noted while watching, each with its author, task and time. */
export function ObserverNotesCard({ notes }: { notes: ObserverNote[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Observer Notes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {notes.map((n) => (
          <div key={n.id} className="rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{n.author_email ?? `${n.author_id.slice(0, 8)}…`}</span>
              {n.task_index != null && (
                <Badge variant="outline" className="text-xs">
                  task {n.task_index + 1}
                </Badge>
              )}
              <span>{new Date(n.created_at).toLocaleString()}</span>
            </div>
            <p className="mt-1 text-sm">{n.note}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
