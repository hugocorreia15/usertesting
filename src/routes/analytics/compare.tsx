import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { QuestionnaireComparison } from "@/components/compare/questionnaire-comparison";
import { VersionPicker } from "@/components/compare/version-picker";
import { useTemplates } from "@/hooks/use-templates";
import { useComparisonSide, type LoadedSide } from "@/hooks/use-version-comparison";
import {
  compareQuestionnaires,
  comparisonNotes,
  noticeLines,
  type ComparisonSide,
} from "@/lib/compare-versions";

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
  const same = !!before && before === after;
  const beforeQuery = useComparisonSide(!same && beforeCheck === "read" ? before : undefined);
  const afterQuery = useComparisonSide(!same && afterCheck === "read" ? after : undefined);

  const go = (search: CompareSearch) => navigate({ to: "/analytics/compare", search, replace: true });

  return (
    <PageWrapper help="analytics" title="Compare versions" description="Two versions of a design, tested with the same tasks.">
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
        beforeView={sideView(before, beforeCheck, beforeQuery)}
        afterView={sideView(after, afterCheck, afterQuery)}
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
  beforeView,
  afterView,
}: {
  before?: string;
  after?: string;
  beforeView: SideView;
  afterView: SideView;
}) {
  const pickTwo = (
    <EmptyState
      variant="templates"
      title="Pick two versions"
      description="Choose the template you tested first as Before and its later version as After. Both should use the same tasks."
    />
  );
  if (!before && !after) return pickTwo;
  if (before && before === after) {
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

  if (beforeView.kind !== "ready" || afterView.kind !== "ready") {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  return <Results before={beforeView.side} after={afterView.side} />;
}

function Results({ before, after }: { before: ComparisonSide; after: ComparisonSide }) {
  const { lines, rows } = useMemo(() => {
    const questionnaires = compareQuestionnaires(before, after);
    return {
      lines: noticeLines(comparisonNotes(before, after), questionnaires.onlyOneSide),
      rows: questionnaires.rows,
    };
  }, [before, after]);

  return (
    <>
      {lines.length > 0 && (
        <Card>
          <CardContent className="space-y-1.5">
            {lines.map((line) => (
              <p key={line} className="text-sm text-muted-foreground">
                {line}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
      {/* A side with no sessions keeps its rows, read Too few to tell; a notice says why. */}
      <QuestionnaireComparison rows={rows} />
    </>
  );
}
