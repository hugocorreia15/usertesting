import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FlaskConical, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HelpButton } from "@/components/help/help-button";
import {
  useSessionsByTemplate,
  useStudyParticipants,
  type StudyParticipantSession,
} from "@/hooks/use-sessions";
import {
  useAddTestProblem,
  useDeleteTestProblem,
  useLinkProblemIssue,
  useSetProblemOutcome,
  useSynthesis,
  useToggleEvidence,
} from "@/hooks/use-synthesis";
import { ProblemIssue, TryAgain, type ProblemIssueProps } from "@/components/inspection/problem-issue";
import { issueFacts, type IssueContext, type ProblemRef } from "@/lib/issue-draft";
import { summarizeSynthesis, type TestOutcome } from "@/lib/synthesis";
import { SEVERITY, severityShort } from "@/components/inspection/severity";
import type {
  Heuristic,
  InspectionFinding,
  InspectionProblem,
  InspectionSubjectKind,
  ProblemEvidence,
} from "@/types";
import { cn } from "@/lib/utils";

const OUTCOMES: { value: TestOutcome; label: string }[] = [
  { value: "untested", label: "Not tested yet" },
  { value: "confirmed", label: "Participants hit it" },
  { value: "not_observed", label: "Not observed" },
];

interface SessionChip {
  id: string;
  label: string;
}

/** The names an issue must not carry, or why they are not all known. */
type Names = readonly string[] | "loading" | "failed" | "hidden" | "tooMany";

/** Why no issue can be opened. All but the first are also a line in the card. */
const NAMES_UNKNOWN = {
  loading: "Loading the study's participants...",
  failed:
    "Could not load the study's sessions and participants, so issues can't be opened yet. Choose Try again.",
  hidden:
    "Some sessions or participants of this study are not visible to you, so their names can't be checked. " +
    "Someone who can see them all, such as your instructor, can open the issue.",
  tooMany:
    "This study has too many sessions to check every participant's name, so issues can't be opened here.",
};

/** The database gives at most this many rows at once. */
const MAX_ROWS = 1000;

/**
 * The names, if what was read is current and complete. Every session counts,
 * pilots and unfinished ones too.
 */
function participantNames({
  data,
  isError,
  fetchStatus,
}: {
  data: { sessions: StudyParticipantSession[]; total: number | null } | undefined;
  isError: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
}): Names {
  // Names held from before may miss a participant who is new since.
  if (fetchStatus !== "idle") return "loading";
  if (isError) return "failed";
  if (!data) return "loading";
  // A session the reader may not see is not in the list at all, and a
  // participant the reader may not see comes back as no participant.
  if (data.total !== data.sessions.length) return (data.total ?? 0) > MAX_ROWS ? "tooMany" : "hidden";
  if (data.sessions.some((s) => s.participant_id && !s.participants)) return "hidden";
  return data.sessions.flatMap((s) => (s.participants?.name ? [s.participants.name] : []));
}

/**
 * One problem's way to an issue. Each row saves on its own, so that one save
 * does not look like another. Without every participant's name the text cannot
 * be checked, so then nothing can be opened.
 */
function RowIssue({
  issueRef,
  context,
  inspectionId,
  templateId,
  repoUrl,
  names,
  onOpen,
  retry,
}: {
  issueRef: ProblemRef;
  context: IssueContext;
  inspectionId: string;
  templateId: string;
  repoUrl: ProblemIssueProps["repoUrl"];
  names: Names;
  onOpen: ProblemIssueProps["onOpen"];
  retry: ProblemIssueProps["retry"];
}) {
  const link = useLinkProblemIssue();
  const linkedUrl = issueRef.problem.issue_url ?? null;

  const save = (issueUrl: string | null) => {
    const problemId = issueRef.problem.id;
    link.mutate(
      issueRef.kind === "predicted"
        ? { kind: "predicted", problemId, inspectionId, issueUrl }
        : { kind: "test_only", problemId, templateId, issueUrl },
      {
        onSuccess: () => toast.success(issueUrl ? "Issue linked" : "Issue link removed"),
        // A database error is a plain object with a message, not an Error.
        onError: (e: { message: string }) => toast.error(e.message),
      },
    );
  };

  return (
    // Bounds the control, so that a long issue label is cut short, not pushed off the row.
    <div className="max-w-full min-w-0">
      <ProblemIssue
        facts={issueFacts(issueRef, context)}
        repoUrl={repoUrl}
        people={typeof names === "string" ? [] : names}
        linkedUrl={linkedUrl}
        saving={link.isPending}
        onSaveLink={save}
        disabledReason={typeof names === "string" ? NAMES_UNKNOWN[names] : null}
        onOpen={onOpen}
        retry={retry}
        // The model that words a predicted problem reads only evaluators' findings.
        assisted={issueRef.kind === "test_only" && issueRef.problem.assisted}
      />
    </div>
  );
}

/**
 * The last stage of an inspection: which predicted problems participants
 * actually ran into, and what testing found that nobody predicted.
 */
export function SynthesisCard({
  inspectionId,
  templateId,
  problems,
  subjectKind,
  findings,
  heuristics,
  evaluatorCount,
  study,
}: {
  inspectionId: string;
  templateId: string;
  problems: InspectionProblem[];
  subjectKind: InspectionSubjectKind;
  findings: InspectionFinding[];
  heuristics: Pick<Heuristic, "id" | "code" | "name">[];
  evaluatorCount: number;
  study: { name: string; repoUrl: string | null; tasks: IssueContext["tasks"] };
}) {
  const synthesisRead = useSynthesis(templateId);
  const { data } = synthesisRead;
  const sessionsRead = useSessionsByTemplate(templateId);
  const { data: sessions } = sessionsRead;
  const setOutcome = useSetProblemOutcome();
  const toggle = useToggleEvidence();
  const addProblem = useAddTestProblem();
  const deleteProblem = useDeleteTestProblem();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState("");

  // Pilots rehearse the protocol and are not evidence about the design.
  const chips: SessionChip[] = (sessions ?? [])
    .filter((s) => s.status === "completed" && !s.is_pilot)
    .map((s, i) => ({ id: s.id, label: s.participants?.name ?? `Session ${i + 1}` }));

  const evidence = data?.evidence ?? [];
  const testProblems = data?.testProblems ?? [];
  const summary = summarizeSynthesis({
    outcomes: problems.map((p) => p.test_outcome),
    testOnlyCount: testProblems.length,
  });
  // All the written text an issue can carry.
  const participantsRead = useStudyParticipants(templateId, [
    ...problems.map((p) => p.title),
    ...testProblems.map((t) => t.title),
    ...findings.map((f) => f.location ?? ""),
    ...heuristics.flatMap((h) => [h.code ?? "", h.name]),
    ...study.tasks.map((t) => t.name),
    study.name,
  ]);
  // An issue also says in how many sessions the problem was seen.
  const numbers = [sessionsRead, synthesisRead].filter((read) => !read.data);
  const [reading, setReading] = useState(false);
  const checked = participantNames(participantsRead);
  const names: Names = reading
    ? "loading"
    : typeof checked === "string" || numbers.length === 0
      ? checked
      : numbers.some((read) => read.isError)
        ? "failed"
        : "loading";

  // Set at once, so that nothing checked against older names is shown meanwhile.
  const readAgain = async () => {
    setReading(true);
    await Promise.all([participantsRead, ...numbers].map((read) => read.refetch()));
    setReading(false);
  };

  // A failure stays on the page while it is tried again, and its button with it.
  const [failed, setFailed] = useState(false);
  if (names !== "loading" && failed !== (names === "failed")) setFailed(names === "failed");
  const unknown = failed ? "failed" : typeof names === "string" && names !== "loading" ? names : null;
  const heading = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const retry = failed
    ? {
        waiting: names === "loading",
        run: () => void readAgain(),
      }
    : null;
  // The card's button goes away once a new try works, and would take the focus
  // with it. After the one in the dialog, the dialog keeps the focus itself.
  useLayoutEffect(() => {
    if (failed || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [failed]);

  const issueContext: IssueContext = {
    studyName: study.name,
    detailsUrl: `${window.location.origin}/inspections/${inspectionId}`,
    heuristics,
    findings,
    evaluatorCount,
    evidence,
    countedSessionIds: new Set(chips.map((c) => c.id)),
    tasks: study.tasks,
  };
  const issueButton = (issueRef: ProblemRef) => (
    <RowIssue
      issueRef={issueRef}
      context={issueContext}
      inspectionId={inspectionId}
      templateId={templateId}
      repoUrl={study.repoUrl}
      names={names}
      onOpen={readAgain}
      retry={retry}
    />
  );
  const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

  const evidenceFor = (match: (e: ProblemEvidence) => boolean) => evidence.filter(match);

  const sessionToggles = (
    rows: ProblemEvidence[],
    target: { inspectionProblemId?: string; testProblemId?: string },
  ) =>
    chips.length === 0 ? (
      <p className="text-xs text-muted-foreground">No completed sessions to point to yet.</p>
    ) : (
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => {
          const existing = rows.find((e) => e.session_id === c.id) ?? null;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={!!existing}
              disabled={toggle.isPending}
              onClick={() =>
                toggle.mutate(
                  { templateId, sessionId: c.id, existingId: existing?.id ?? null, ...target },
                  { onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not save") },
                )
              }
              className={cn(
                "cursor-pointer rounded-full border px-2 py-0.5 text-xs transition-colors",
                existing
                  ? "border-primary bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle
          ref={heading}
          tabIndex={-1}
          className="flex flex-wrap items-center gap-2 rounded-sm text-base outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <FlaskConical className="h-4 w-4 text-primary" />
          After testing
          <HelpButton section="inspection" />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <p className="text-xs text-muted-foreground">
          Once sessions have run, mark which predicted problems participants
          actually ran into, and tick the sessions that show it. Not observed is
          not the same as wrong: a handful of sessions can miss a real problem.
        </p>

        <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Predicted problems participants hit</p>
            <p className="text-lg font-semibold tabular-nums">
              {pct(summary.predictedAndConfirmed)}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {summary.confirmed} of {summary.confirmed + summary.notObserved} tested
              </span>
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Problems testing showed that were predicted</p>
            <p className="text-lg font-semibold tabular-nums">
              {pct(summary.confirmedAndPredicted)}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {summary.confirmed} of {summary.confirmed + summary.testOnly}
              </span>
            </p>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            The first says how well the inspection predicted; the second, how
            much it missed. An inspection usually does better on one than the
            other, and which one is the point to discuss.
            {summary.untested > 0 ? ` ${summary.untested} predicted problems are not tested yet and count in neither.` : ""}
          </p>
        </div>

        {unknown && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-xs text-destructive">
              {NAMES_UNKNOWN[unknown]}
            </p>
            {retry && (
              <TryAgain
                waiting={retry.waiting}
                run={() => {
                  pressed.current = true;
                  retry.run();
                }}
              />
            )}
          </div>
        )}

        <div className="space-y-2">
          <p className="font-medium">Predicted by the inspection ({problems.length})</p>
          <ul className="space-y-2">
            {problems.map((p) => {
              const rows = evidenceFor((e) => e.inspection_problem_id === p.id);
              return (
                <li key={p.id} className="space-y-2 rounded-md border p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 wrap-anywhere">{p.title}</span>
                    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
                      {subjectKind !== "comparator" && issueButton({ kind: "predicted", problem: p })}
                      <Select
                        value={p.test_outcome}
                        onValueChange={(v) =>
                          setOutcome.mutate(
                            { inspectionId, problemId: p.id, outcome: v as TestOutcome },
                            { onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not save") },
                          )
                        }
                      >
                        <SelectTrigger className="h-8 w-44">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {OUTCOMES.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {p.test_outcome === "confirmed" && sessionToggles(rows, { inspectionProblemId: p.id })}
                  {p.test_outcome === "confirmed" && rows.length === 0 && chips.length > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Tick at least one session, so the claim rests on something
                      that can be opened.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2 border-t pt-4">
          <p className="font-medium">Found only in testing ({testProblems.length})</p>
          <ul className="space-y-2">
            {testProblems.map((t) => {
              const rows = evidenceFor((e) => e.test_problem_id === t.id);
              return (
                <li key={t.id} className="space-y-2 rounded-md border p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 wrap-anywhere">
                      {t.title}
                      <Badge variant="outline" className="ml-2 text-xs">
                        {severityShort(t.severity)}
                      </Badge>
                    </span>
                    {/* No wrap: the bin stays beside the issue. */}
                    <div className="flex min-w-0 max-w-full items-center gap-2">
                      {issueButton({ kind: "test_only", problem: t })}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        tooltip="Remove this problem"
                        onClick={() => deleteProblem.mutate({ templateId, id: t.id })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {sessionToggles(rows, { testProblemId: t.id })}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="A problem participants hit that nobody predicted"
              />
            </div>
            <Select value={severity} onValueChange={setSeverity}>
              <SelectTrigger className="w-36">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent>
                {SEVERITY.map((s) => (
                  <SelectItem key={s.value} value={String(s.value)}>
                    {s.value}. {s.short}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              tooltip={title.trim() ? "Add it to the list" : "Describe the problem first"}
              disabled={!title.trim() || addProblem.isPending}
              onClick={() =>
                addProblem.mutate(
                  { templateId, title: title.trim(), severity: severity === "" ? null : Number(severity) },
                  {
                    onSuccess: () => {
                      setTitle("");
                      setSeverity("");
                    },
                    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not add"),
                  },
                )
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              Add
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
