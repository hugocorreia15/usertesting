/**
 * The text of the GitHub issue for a usability problem. It may be public, so it
 * is written from `IssueFacts` alone, which names every field allowed in. No
 * answer, note or recording is among them, but the wording of a problem may
 * still hold something a participant said.
 */
import { SEVERITY } from "@/components/inspection/severity";
import type {
  Heuristic,
  InspectionFinding,
  InspectionProblem,
  ProblemEvidence,
  TestProblem,
} from "@/types";
import { PLACEHOLDER, noMentions, redactPersonal } from "./issue-privacy";
import type { GitHubTarget } from "./issue-repo";

export const MAX_ISSUE_URL = 6000, MAX_TITLE = 256, MAX_FIELD = 80, MAX_LOCATIONS = 3;
const MAX_HEURISTICS = 3;

export type ProblemRef =
  | { kind: "predicted"; problem: InspectionProblem }
  | { kind: "test_only"; problem: TestProblem };

export interface IssueContext {
  studyName: string;
  detailsUrl: string; // `${origin}/inspections/${inspectionId}`
  heuristics: Pick<Heuristic, "id" | "code" | "name">[];
  findings: Pick<InspectionFinding, "evaluator_id" | "heuristic_id" | "location" | "severity" | "problem_id">[];
  evaluatorCount: number; // inspection_evaluators of this inspection
  evidence: Pick<ProblemEvidence, "inspection_problem_id" | "test_problem_id" | "session_id">[];
  countedSessionIds: ReadonlySet<string>; // completed and not pilots
  tasks: { name: string; from_problem_id: string | null }[];
}

export interface IssueFacts {
  kind: "predicted" | "test_only";
  title: string;
  severity: { value: number; agreed: boolean } | null;
  heuristics: { code: string | null; name: string }[];
  heuristicsFromFindings: boolean;
  locations: string[];
  foundBy: { evaluators: number; of: number } | null; // predicted only
  outcome: "untested" | "confirmed" | "not_observed" | null; // predicted only
  sessionsShowing: number;
  sessionsCounted: number;
  taskName: string | null;
  studyName: string;
  detailsUrl: string;
}

export function issueFacts(ref: ProblemRef, ctx: IssueContext): IssueFacts {
  const { id, title, heuristic_id } = ref.problem;
  const predicted = ref.kind === "predicted" ? ref.problem : null;
  const merged = predicted ? ctx.findings.filter((f) => f.problem_id === id) : [];

  const agreed = ref.kind === "predicted" ? ref.problem.agreed_severity : ref.problem.severity;
  const given = merged.flatMap((f) => (f.severity === null ? [] : [f.severity]));
  const severity =
    agreed !== null
      ? { value: agreed, agreed: true }
      : given.length > 0
        ? { value: Math.max(...given), agreed: false }
        : null;

  const heuristicsFor = (ids: (string | null)[]) =>
    [...new Set(ids)].flatMap((wanted) =>
      ctx.heuristics.filter((h) => h.id === wanted).map(({ code, name }) => ({ code, name })),
    );
  const chosen = heuristicsFor([heuristic_id]);
  const named = chosen.length > 0 ? [] : heuristicsFor(merged.map((f) => f.heuristic_id)).slice(0, MAX_HEURISTICS);

  const locations = new Set(merged.map((f) => f.location?.trim() ?? "").filter(Boolean));

  const showing = ctx.evidence.filter(
    (e) =>
      (predicted ? e.inspection_problem_id : e.test_problem_id) === id &&
      ctx.countedSessionIds.has(e.session_id),
  );

  return {
    kind: ref.kind,
    title,
    severity,
    heuristics: chosen.length > 0 ? chosen : named,
    heuristicsFromFindings: named.length > 0,
    locations: [...locations].slice(0, MAX_LOCATIONS),
    foundBy: predicted
      ? { evaluators: new Set(merged.map((f) => f.evaluator_id)).size, of: ctx.evaluatorCount }
      : null,
    outcome: predicted?.test_outcome ?? null,
    sessionsShowing: new Set(showing.map((e) => e.session_id)).size,
    sessionsCounted: ctx.countedSessionIds.size,
    taskName: ctx.tasks.find((t) => t.from_problem_id === id)?.name ?? null,
    studyName: ctx.studyName,
    detailsUrl: ctx.detailsUrl,
  };
}

export type OptionalLine = "where" | "task" | "study" | "heuristic";
export interface IssueDraft {
  title: string;
  body: string;
  footer: string;
  removed: number;
  shortened: boolean;
}

/** `text` in at most `max` code points, cut at a word, never inside a "[name removed]", and ended with "…". */
function cap(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  let head = chars.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  if (chars[max - 1] !== " " && space > 0) head = head.slice(0, space);
  for (const { index, 0: marker } of text.matchAll(PLACEHOLDER)) {
    const start = Array.from(text.slice(0, index)).length;
    if (start < head.length && head.length < start + marker.length) head = head.slice(0, start);
  }
  return `${head.join("").trimEnd()}…`;
}

/**
 * Keeps written text from adding emphasis, code, formulas, HTML, entities, links
 * or images to the Markdown around it, or pointing at another issue. It is one
 * line already.
 */
function inline(text: string): string {
  return text
    // "_" inside a word, as in ERR_SYNC_402, is no emphasis.
    .replace(/[\\`<*~$]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=#?\w+;)/gu, "\\$&")
    .replace(/\]\(/g, "]\\(")
    .replace(/(#|\bGH-)(?=\d)/gi, "$1\u200b");
}

const sessions = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

function seenInTesting({ outcome, sessionsShowing, sessionsCounted }: IssueFacts): string | null {
  const count = sessionsShowing > 0 ? `in ${sessionsShowing} of ${sessions(sessionsCounted)}` : null;
  switch (outcome) {
    case "untested":
      return "not tested yet";
    case "not_observed":
      return sessionsCounted > 0 ? `not observed in ${sessions(sessionsCounted)}` : "not observed";
    case "confirmed":
      return count ? `yes, ${count}` : "yes";
    default:
      return count;
  }
}

function predictedByInspection({ foundBy }: IssueFacts): string {
  if (!foundBy) return "no, found in testing";
  if (foundBy.evaluators === 0) return "yes";
  return `yes, found by ${foundBy.evaluators} of ${foundBy.of} ${foundBy.of === 1 ? "evaluator" : "evaluators"}`;
}

export function buildIssueDraft(
  facts: IssueFacts,
  people: readonly string[],
  omit: readonly OptionalLine[] = [],
): IssueDraft {
  let removed = 0;
  let shortened = false;
  const clean = (text: string, max: number) => {
    const guarded = redactPersonal(text, people);
    removed += guarded.removed;
    return cap(noMentions(guarded.text).trim(), max);
  };
  const field = (text: string) => inline(clean(text, MAX_FIELD));

  const lines: string[] = [];
  const line = (label: string, value: string | null) => {
    if (value) lines.push(`- **${label}:** ${value}`);
  };
  /** A line that may be dropped to fit. Its text is not read if it is. */
  const optional = (name: OptionalLine, label: string, present: boolean, value: () => string) => {
    if (!present) return;
    if (omit.includes(name)) shortened = true;
    else line(label, value());
  };

  const title = clean(facts.title, MAX_TITLE);
  const { severity, heuristics, locations, taskName } = facts;
  if (severity) {
    const short = SEVERITY[severity.value]?.short.toLowerCase();
    const note = severity.agreed ? "" : " (the highest an evaluator gave, not yet agreed)";
    line("Severity", `${severity.value} of 4${short ? `, ${short}` : ""}${note}`);
  }
  optional(
    "heuristic",
    facts.heuristicsFromFindings ? "Heuristics named by evaluators" : "Heuristic",
    heuristics.length > 0,
    () => heuristics.map((h) => field(h.code ? `${h.code} ${h.name}` : h.name)).join("; "),
  );
  optional("where", "Where", locations.length > 0, () => locations.map(field).join("; "));
  line("Predicted by the inspection", predictedByInspection(facts));
  line("Seen in testing", seenInTesting(facts));
  optional("task", "Task that tests it", !!taskName?.trim(), () => `"${field(taskName ?? "")}"`);
  optional("study", "Study", !!facts.studyName.trim(), () => field(facts.studyName));

  const note = shortened ? "\n\n_Shortened to fit in a link. The full record has the rest._" : "";
  return {
    title,
    body: `A usability problem found with Avalux.\n\n${lines.join("\n")}${note}`,
    footer: `\n\n---\nFull record, for the team only: ${facts.detailsUrl}`,
    removed,
    shortened,
  };
}

/** The lines given up, in this order, when the link is too long. */
const DROP: OptionalLine[] = ["where", "task", "study", "heuristic"];

export function githubIssue(
  target: GitHubTarget,
  facts: IssueFacts,
  people: readonly string[],
): { url: string; draft: IssueDraft } {
  const link = ({ title, body, footer }: IssueDraft) =>
    `${target.webUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body + footer)}`;

  let draft = buildIssueDraft(facts, people);
  let url = link(draft);
  for (let n = 1; n <= DROP.length && url.length > MAX_ISSUE_URL; n += 1) {
    draft = buildIssueDraft(facts, people, DROP.slice(0, n));
    url = link(draft);
  }
  const { title } = draft;
  for (let max = Array.from(title).length - 1; max > 1 && url.length > MAX_ISSUE_URL; max -= 1) {
    draft = { ...draft, title: cap(title, max), shortened: true };
    url = link(draft);
  }
  return { url, draft };
}

/** The issue as Markdown, to copy. A tracker's title field takes the title as it is; here it is part of the text. */
export function issueText(draft: IssueDraft): string {
  return `${inline(draft.title)}\n\n${draft.body}${draft.footer}`;
}
