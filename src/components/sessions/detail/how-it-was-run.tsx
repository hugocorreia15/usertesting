import { useEffect, useRef, type ReactNode } from "react";
import { Activity, ChevronDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { HelpButton } from "@/components/help/help-button";
import { AutoEventsDetails } from "@/components/charts/auto-events-summary";
import { ModerationDetails } from "@/components/sessions/moderation-card";
import type { RaterAgreement } from "@/lib/agreement";
import { summarizeAutoEvents } from "@/lib/auto-events";
import type { ModerationSummary } from "@/lib/moderation";
import { ledgerRows, type LedgerKey, type LedgerRow } from "@/lib/session-page";
import { cn } from "@/lib/utils";
import type { AutoEvent, ObserverNote } from "@/types";

function fmtPct(x: number) {
  return `${Math.round(x * 100)}%`;
}
function fmtKappa(k: number | null) {
  return k == null ? "—" : k.toFixed(2);
}

/** Each co-rater against the primary evaluator: the Agreement line, opened. */
export function AgreementDetails({ agreements }: { agreements: RaterAgreement[] }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each co-rater scored the tasks independently; values compare
        them against the primary evaluator. Completion status uses
        Cohen's kappa (with the Landis &amp; Koch band); counts show
        exact-match rate and mean absolute difference.
      </p>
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
    </div>
  );
}

/** What observers noted while watching, each with its author, task and time. */
export function ObserverNotesList({ notes }: { notes: ObserverNote[] }) {
  return (
    <div className="space-y-2">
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
    </div>
  );
}

/** One line: its label and summary open what is behind them. */
function LedgerLine({ row, children }: { row: LedgerRow; children: ReactNode }) {
  return (
    <Collapsible id={`run-${row.key}`} defaultOpen={row.open} className="border-t first:border-t-0">
      <CollapsibleTrigger className="group relative flex w-full cursor-pointer items-start gap-x-6 gap-y-0.5 rounded-sm py-3 text-left outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:flex-col max-sm:pr-6">
        <span className="w-44 shrink-0 font-medium">{row.label}</span>{" "}
        <span
          className={cn(
            "min-w-0 flex-1 break-words text-muted-foreground",
            row.warn && "text-amber-700 dark:text-amber-400",
          )}
        >
          {row.summary}
        </span>
        {/* As tall as a line of text, so the chevron sits on the first line
            beside the summary, and on a phone on its last line, at the right. */}
        <span className="flex h-5 shrink-0 items-center text-muted-foreground max-sm:absolute max-sm:right-0 max-sm:bottom-3">
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-180" />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-4 sm:pl-50">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/**
 * How the session was run: one line per part (corrections, observer notes,
 * agreement, auto-captured events), each opening to its details. Under the
 * results, so the evidence is on the page without a click and out of the way
 * of the numbers. Nothing at all when no part has anything to say.
 *
 * `show` (from `?show=`) opens one line and, when `scroll` allows it, brings
 * it to the top of the screen once. The first time `scroll` is false, on arrival
 * or later, the page gives up for the visit: it never goes past a reflection
 * that has become owed, and submitting one does not send the page down.
 */
export function HowItWasRun({
  completed,
  summary,
  notes,
  agreements,
  autoEvents,
  evaluatorActionTotal,
  sessionStartedAt,
  show,
  scroll,
}: {
  completed: boolean;
  /** Null unless the session is completed. */
  summary: ModerationSummary | null;
  notes: ObserverNote[];
  agreements: RaterAgreement[];
  autoEvents: AutoEvent[];
  evaluatorActionTotal: number;
  sessionStartedAt: string | null;
  show: LedgerKey | undefined;
  scroll: boolean;
}) {
  const rows = ledgerRows({
    completed,
    corrections: summary,
    notes,
    agreements,
    autoEvents: {
      total: summarizeAutoEvents(autoEvents, sessionStartedAt).total,
      manual: evaluatorActionTotal,
    },
    show,
  });

  // Set once the page has scrolled, or must no longer.
  const settled = useRef(false);
  // The auto-captured events are not waited for, so their line can appear
  // after the page is drawn: the scroll waits for the line it is sent to.
  const target = rows.some((r) => r.key === show) ? show : undefined;
  useEffect(() => {
    if (!scroll) settled.current = true;
    if (!target || settled.current) return;
    settled.current = true;
    document.getElementById(`run-${target}`)?.scrollIntoView({ block: "start" });
  }, [scroll, target]);

  if (rows.length === 0) return null;

  const details: Record<LedgerKey, () => ReactNode> = {
    corrections: () => summary && <ModerationDetails summary={summary} />,
    notes: () => <ObserverNotesList notes={notes} />,
    agreement: () => <AgreementDetails agreements={agreements} />,
    "auto-events": () => (
      <AutoEventsDetails
        events={autoEvents}
        sessionStartedAt={sessionStartedAt}
        evaluatorActionTotal={evaluatorActionTotal}
      />
    ),
  };

  return (
    <Card role="region" aria-label="How the session was run">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <h2>How the session was run</h2>
          <HelpButton section="reflection" />
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {rows.map((row) => (
          <LedgerLine key={row.key} row={row}>
            {details[row.key]()}
          </LedgerLine>
        ))}
      </CardContent>
    </Card>
  );
}
