import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useMemo } from "react";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { QuestionnaireComparison } from "@/components/compare/questionnaire-comparison";
import { TaskComparison } from "@/components/compare/task-comparison";
import { TaskPairing } from "@/components/compare/task-pairing";
import { VersionPicker } from "@/components/compare/version-picker";
import { useTemplates } from "@/hooks/use-templates";
import { useComparisonSide, type LoadedSide } from "@/hooks/use-version-comparison";
import {
  compareQuestionnaires,
  comparisonNotes,
  comparisonTable,
  matchTasks,
  noticeLines,
  ownQuestionnaires,
  type ComparisonSide,
  type TaskMatch,
} from "@/lib/compare-versions";
import { downloadBlob, slug, toCsv, toPortugueseExcelCsv } from "@/lib/export-data";

/**
 * Both sides and the tasks paired by hand live in the URL, so a reload or a
 * shared link shows the same comparison. Each pair is [Before task id, After
 * task id].
 */
export interface CompareSearch {
  before?: string;
  after?: string;
  pairs?: [string, string][];
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

const isPair = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "string";

/** Keeps what has the right shape and drops the rest, so a hand-edited link cannot break the page. */
export function parseCompareSearch(search: Record<string, unknown>): CompareSearch {
  const out: CompareSearch = {};
  const before = text(search.before);
  const after = text(search.after);
  if (before) out.before = before;
  if (after) out.after = after;
  if (Array.isArray(search.pairs)) {
    const pairs = search.pairs.filter(isPair).map(([b, a]): [string, string] => [b, a]);
    if (pairs.length > 0) out.pairs = pairs;
  }
  return out;
}

/** A search with no key for what is not set. */
function searchOf(before?: string, after?: string, pairs?: [string, string][]): CompareSearch {
  return {
    ...(before && { before }),
    ...(after && { after }),
    ...(pairs && pairs.length > 0 && { pairs }),
  };
}

export const Route = createFileRoute("/analytics/compare")({
  component: ComparePage,
  validateSearch: parseCompareSearch,
});

const UUID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type IdCheck = "read" | "wait" | "unavailable";

/**
 * Whether a side's id may be read. The database answers an id that is not a
 * UUID with an error, not with no row, so such an id is read only when the
 * template list holds it (the demo build's ids, such as "tpl-transit").
 * While the list is on its way the side waits, so a slow list never shows
 * the wrong message; if the list failed, the UUID test alone decides.
 */
function checkId(id: string, list: { data?: { id: string }[]; isError: boolean }): IdCheck {
  if (UUID_FORM.test(id)) return "read";
  if (list.data) return list.data.some((t) => t.id === id) ? "read" : "unavailable";
  return list.isError ? "unavailable" : "wait";
}

type SideView =
  | { kind: "none" }
  | { kind: "unavailable" }
  | { kind: "loading" }
  | { kind: "error"; error: Error }
  | { kind: "ready"; side: ComparisonSide };

function sideView(
  id: string | undefined,
  check: IdCheck | undefined,
  query: { data?: LoadedSide; error: Error | null },
): SideView {
  if (!id) return { kind: "none" };
  if (check === "unavailable") return { kind: "unavailable" };
  if (query.data) {
    // No row comes back whether the template does not exist or is not the reader's.
    return query.data.template ? { kind: "ready", side: query.data as ComparisonSide } : { kind: "unavailable" };
  }
  if (query.error) return { kind: "error", error: query.error };
  return { kind: "loading" };
}

function ComparePage() {
  const { before, after, pairs } = Route.useSearch();
  const navigate = useNavigate();
  const templates = useTemplates();

  const beforeCheck = before ? checkId(before, templates) : undefined;
  const afterCheck = after ? checkId(after, templates) : undefined;
  // The same template on both sides compares nothing, so neither side is read.
  // A UUID names one template in either case, so case does not tell them apart.
  const same = !!before && !!after && before.toLowerCase() === after.toLowerCase();
  const beforeQuery = useComparisonSide(!same && beforeCheck === "read" ? before : undefined);
  const afterQuery = useComparisonSide(!same && afterCheck === "read" ? after : undefined);

  const go = (search: CompareSearch) => navigate({ to: "/analytics/compare", search, replace: true });

  const beforeView = sideView(before, beforeCheck, beforeQuery);
  const afterView = sideView(after, afterCheck, afterQuery);
  const readyBefore = beforeView.kind === "ready" ? beforeView.side : undefined;
  const readyAfter = afterView.kind === "ready" ? afterView.side : undefined;
  const match = useMemo(
    () =>
      readyBefore && readyAfter
        ? matchTasks(readyBefore.template.template_tasks, readyAfter.template.template_tasks, pairs)
        : undefined,
    [readyBefore, readyAfter, pairs],
  );

  // A task is in one pair at most, so a new pair replaces any that held either task.
  const pair = (beforeId: string, afterId: string) =>
    go(
      searchOf(before, after, [
        ...(pairs ?? []).filter(([b, a]) => b !== beforeId && a !== afterId),
        [beforeId, afterId],
      ]),
    );
  const unpair = (beforeId: string) =>
    go(searchOf(before, after, pairs?.filter(([b]) => b !== beforeId)));

  const download = (write: typeof toCsv, ending: string) => {
    if (!readyBefore || !readyAfter || !match) return;
    const csv = write(comparisonTable(readyBefore, readyAfter, match));
    // A byte order mark tells Excel the file is UTF-8, so accented task names
    // stay whole. Only here: the R and SPSS zip shares toCsv and goes without.
    downloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      `compare-${slug(readyBefore.template.name)}-vs-${slug(readyAfter.template.name)}${ending}.csv`,
    );
  };

  return (
    <PageWrapper
      help="analytics"
      title="Compare versions"
      description="Two versions of a design, tested with the same tasks."
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={!match}>
            <Button
              variant="outline"
              tooltip="Every row of this page, questionnaires and tasks on each measure, as a CSV file"
              disabled={!match}
            >
              <Download className="mr-2 h-4 w-4" />
              Download table
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem className="flex-col items-start gap-0.5" onClick={() => download(toCsv, "")}>
              CSV
              <span className="text-xs text-muted-foreground">
                Commas, decimal points. For R, SPSS and English Excel.
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="flex-col items-start gap-0.5"
              onClick={() => download(toPortugueseExcelCsv, "-excel-pt")}
            >
              CSV for Excel in Portuguese
              <span className="text-xs text-muted-foreground">Semicolons, decimal commas.</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <VersionPicker
        templates={templates.data ?? []}
        before={before}
        after={after}
        // Pairs by hand belong to the two templates they were made for.
        onChange={(next) => go(searchOf(next.before, next.after))}
        onSwap={() => go(searchOf(after, before, pairs?.map(([b, a]): [string, string] => [a, b])))}
      />
      <CompareBody
        before={before}
        after={after}
        same={same}
        beforeView={beforeView}
        afterView={afterView}
        match={match}
        onPair={pair}
        onUnpair={unpair}
      />
    </PageWrapper>
  );
}

function Line({ children, className }: { children: string; className?: string }) {
  return (
    <Card>
      <CardContent>
        <p className={className ?? "text-sm text-muted-foreground"}>{children}</p>
      </CardContent>
    </Card>
  );
}

function CompareBody({
  before,
  after,
  same,
  beforeView,
  afterView,
  match,
  onPair,
  onUnpair,
}: {
  before?: string;
  after?: string;
  same: boolean;
  beforeView: SideView;
  afterView: SideView;
  match?: TaskMatch;
  onPair: (beforeId: string, afterId: string) => void;
  onUnpair: (beforeId: string) => void;
}) {
  const pickTwo = (
    <EmptyState
      variant="templates"
      title="Pick two versions"
      description="Choose the template you tested first as Before and its later version as After. Both should use the same tasks."
    />
  );
  if (!before && !after) return pickTwo;
  if (same) {
    return <Line>Before and After are the same template. Pick two different ones.</Line>;
  }

  const unavailable = [
    beforeView.kind === "unavailable" && "Before",
    afterView.kind === "unavailable" && "After",
  ].filter((side): side is string => !!side);
  if (unavailable.length > 0) {
    return (
      <EmptyState
        variant="templates"
        title="This template is not available to you."
        description={`Check the link, or pick another template as ${unavailable.join(" and ")}.`}
      />
    );
  }

  const failed = [beforeView, afterView].find((v) => v.kind === "error");
  if (failed?.kind === "error") {
    return <Line className="text-sm text-destructive">{`Could not load this comparison: ${failed.error.message}`}</Line>;
  }

  if (!after) return <Line>Now pick the version to compare it with as After.</Line>;
  if (!before) return pickTwo;

  if (beforeView.kind !== "ready" || afterView.kind !== "ready" || !match) {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <Results before={beforeView.side} after={afterView.side} match={match} onPair={onPair} onUnpair={onUnpair} />
  );
}

function Results({
  before,
  after,
  match,
  onPair,
  onUnpair,
}: {
  before: ComparisonSide;
  after: ComparisonSide;
  match: TaskMatch;
  onPair: (beforeId: string, afterId: string) => void;
  onUnpair: (beforeId: string) => void;
}) {
  const { lines, rows } = useMemo(() => {
    const questionnaires = compareQuestionnaires(before, after);
    return {
      lines: noticeLines(
        comparisonNotes(before, after),
        questionnaires.onlyOneSide,
        ownQuestionnaires(before, after),
      ),
      rows: questionnaires.rows,
    };
  }, [before, after]);

  return (
    <>
      {lines.length > 0 && (
        <Card>
          <CardContent className="space-y-1.5">
            {/* Two questionnaires can share a name, and so a line: the place is the key. */}
            {lines.map((line, i) => (
              <p key={i} className="text-sm text-muted-foreground">
                {line}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
      {/* A side with no sessions keeps its rows, read Too few to tell; a notice says why. */}
      <QuestionnaireComparison rows={rows} />
      <section aria-labelledby="compare-tasks" className="space-y-4">
        <h2 id="compare-tasks" className="text-lg font-bold">
          Tasks
        </h2>
        <TaskPairing match={match} onPair={onPair} onUnpair={onUnpair} />
        <TaskComparison match={match} before={before} after={after} />
      </section>
    </>
  );
}
