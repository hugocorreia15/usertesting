import { describe, expect, it } from "vitest";
import {
  MAX_ISSUE_URL,
  MAX_TITLE,
  buildIssueDraft,
  githubIssue,
  issueFacts,
  issueText,
  type IssueContext,
  type ProblemRef,
} from "../issue-draft";
import type { GitHubTarget } from "../issue-repo";
import type { InspectionProblem, TestProblem } from "@/types";

const target: GitHubTarget = {
  kind: "github",
  owner: "acme",
  repo: "ticket-app",
  webUrl: "https://github.com/acme/ticket-app",
};

const inspectionProblem = (over: Partial<InspectionProblem> = {}): InspectionProblem => ({
  id: "p1",
  inspection_id: "i1",
  title: "Saving a schedule gives no confirmation",
  notes: null,
  heuristic_id: "h1",
  agreed_severity: 3,
  sort_order: 0,
  test_outcome: "confirmed",
  outcome_note: null,
  assisted: false,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

const testProblem = (over: Partial<TestProblem> = {}): TestProblem => ({
  id: "t1",
  template_id: "tpl1",
  title: "The back button loses the basket",
  severity: 2,
  heuristic_id: null,
  note: null,
  created_by: null,
  assisted: false,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

const finding = (
  evaluator_id: string,
  location: string | null,
  severity: number | null,
  heuristic_id: string | null = "h1",
) => ({ evaluator_id, location, severity, heuristic_id, problem_id: "p1" });

const evidence = (session_id: string, problem = "p1", test: string | null = null) => ({
  inspection_problem_id: test ? null : problem,
  test_problem_id: test,
  session_id,
});

const context = (over: Partial<IssueContext> = {}): IssueContext => ({
  studyName: "SmartHome thermostat app",
  detailsUrl: "https://avalux.example/inspections/i1",
  heuristics: [
    { id: "h1", code: "H1", name: "Visibility of system status" },
    { id: "h2", code: null, name: "Error prevention" },
  ],
  findings: [
    finding("e1", "Schedule editor", 2),
    finding("e2", "Home screen", 3),
    finding("e3", "Schedule editor", 1),
  ],
  evaluatorCount: 4,
  evidence: [evidence("s1"), evidence("s2"), evidence("s9")],
  countedSessionIds: new Set(["s1", "s2", "s3", "s4", "s5"]),
  tasks: [{ name: "Set a weekly schedule", from_problem_id: "p1" }],
  ...over,
});

const predicted = (over: Partial<InspectionProblem> = {}): ProblemRef => ({
  kind: "predicted",
  problem: inspectionProblem(over),
});

const draftFor = (ref: ProblemRef, ctx = context(), people: string[] = []) =>
  buildIssueDraft(issueFacts(ref, ctx), people);

const FOOTER =
  "\n\n---\nFull record, for the team only: https://avalux.example/inspections/i1";

describe("issue draft", () => {
  it("a predicted problem participants hit has every line", () => {
    const draft = draftFor(predicted());
    expect(draft.title).toBe("Saving a schedule gives no confirmation");
    expect(draft.body).toBe(
      [
        "A usability problem found with Avalux.",
        "",
        "- **Severity:** 3 of 4, major",
        "- **Heuristic:** H1 Visibility of system status",
        "- **Where:** Schedule editor; Home screen",
        "- **Predicted by the inspection:** yes, found by 3 of 4 evaluators",
        "- **Seen in testing:** yes, in 2 of 5 sessions",
        '- **Task that tests it:** "Set a weekly schedule"',
        "- **Study:** SmartHome thermostat app",
      ].join("\n"),
    );
    expect(draft.footer).toBe(FOOTER);
    expect(draft).toMatchObject({ removed: 0, shortened: false });
    expect(issueText(draft)).toBe(`${draft.title}\n\n${draft.body}${draft.footer}`);
  });

  it("severity falls back to the highest an evaluator gave", () => {
    const { body } = draftFor(predicted({ agreed_severity: null }));
    expect(body).toContain("3 of 4, major (the highest an evaluator gave, not yet agreed)");
  });

  it("heuristics fall back to the ones evaluators named", () => {
    const ctx = context({
      findings: [finding("e1", null, 2, "h1"), finding("e2", null, 2, "h2"), finding("e3", null, 2, "h1")],
    });
    expect(draftFor(predicted({ heuristic_id: null }), ctx).body).toContain(
      "- **Heuristics named by evaluators:** H1 Visibility of system status; Error prevention\n",
    );
  });

  it("a problem found only in testing says it was not predicted", () => {
    const ref: ProblemRef = { kind: "test_only", problem: testProblem() };
    const ctx = context({ evidence: [evidence("s1", "", "t1"), evidence("s2", "", "t1")] });
    expect(issueFacts(ref, ctx).foundBy).toBeNull();
    const { body } = draftFor(ref, ctx);
    expect(body).toContain("- **Severity:** 2 of 4, minor\n");
    expect(body).toContain("- **Predicted by the inspection:** no, found in testing\n");
    expect(body).toContain("- **Seen in testing:** in 2 of 5 sessions\n");
  });

  it("not observed and not tested are written out", () => {
    expect(draftFor(predicted({ test_outcome: "not_observed" })).body).toContain(
      "- **Seen in testing:** not observed in 5 sessions\n",
    );
    expect(draftFor(predicted({ test_outcome: "untested" })).body).toContain(
      "- **Seen in testing:** not tested yet\n",
    );
  });

  it("one session and one evaluator are singular", () => {
    const ctx = context({
      findings: [finding("e1", null, 2)],
      evaluatorCount: 1,
      evidence: [evidence("s1")],
      countedSessionIds: new Set(["s1"]),
    });
    const { body } = draftFor(predicted(), ctx);
    expect(body).toContain("found by 1 of 1 evaluator\n");
    expect(body).toContain("yes, in 1 of 1 session\n");
    expect(draftFor(predicted({ test_outcome: "not_observed" }), ctx).body).toContain(
      "not observed in 1 session\n",
    );
  });

  it("never claims a count of nothing", () => {
    const none = context({ evidence: [], findings: [] });
    const { body } = draftFor(predicted(), none);
    expect(body).toContain("- **Predicted by the inspection:** yes\n");
    expect(body).toContain("- **Seen in testing:** yes\n");
    expect(draftFor({ kind: "test_only", problem: testProblem() }, none).body).not.toContain(
      "**Seen in testing:**",
    );
    const noSessions = context({ countedSessionIds: new Set() });
    expect(draftFor(predicted({ test_outcome: "not_observed" }), noSessions).body).toContain(
      "- **Seen in testing:** not observed\n",
    );
  });

  it("only completed sessions that are not pilots are counted", () => {
    const facts = issueFacts(predicted(), context({ evidence: [
      evidence("s1"), evidence("s1"), evidence("s2"), evidence("s9"), evidence("s3", "other"),
    ] }));
    expect(facts.sessionsShowing).toBe(2);
    expect(facts.sessionsCounted).toBe(5);
  });

  it("a line with nothing to say is left out", () => {
    const ctx = context({ findings: [finding("e1", "  ", null, null)], tasks: [] });
    const { body } = draftFor(predicted({ agreed_severity: null, heuristic_id: null }), ctx);
    for (const label of ["Severity", "Heuristic", "Where", "Task that tests it"]) {
      expect(body).not.toContain(`**${label}`);
    }
  });

  it("the facts carry exactly the allowed fields", () => {
    expect(Object.keys(issueFacts(predicted(), context())).sort()).toEqual(
      [
        "kind", "title", "severity", "heuristics", "heuristicsFromFindings", "locations",
        "foundBy", "outcome", "sessionsShowing", "sessionsCounted", "taskName", "studyName",
        "detailsUrl",
      ].sort(),
    );
  });

  it("nothing outside the allowlist reaches the issue", () => {
    const people = ["Inês Duarte"];
    const extra = { description: "SENTINEL-4", evidence_path: "SENTINEL-5" };
    const ctx = context({
      findings: [{ ...finding("e1", "Settings, as ines@example.com said", 2), ...extra }],
      evidence: [evidence("s1"), evidence("SENTINEL-6", "other")],
    });
    const refs: ProblemRef[] = [
      predicted({
        title: "Inês Duarte could not save",
        notes: "SENTINEL-1",
        outcome_note: "SENTINEL-2",
      }),
      { kind: "test_only", problem: testProblem({ note: "SENTINEL-3" }) },
    ];
    for (const ref of refs) {
      const facts = issueFacts(ref, ctx);
      const texts = [
        issueText(buildIssueDraft(facts, people)),
        decodeURIComponent(githubIssue(target, facts, people).url),
      ];
      for (const text of texts) {
        expect(text).not.toMatch(/SENTINEL|Inês|Duarte|ines@example\.com/);
      }
    }
    expect(buildIssueDraft(issueFacts(refs[0], ctx), people).removed).toBe(2);
  });

  it("nobody is mentioned", () => {
    const ctx = context({ studyName: "@acme/design", tasks: [{ name: "Ping @sam", from_problem_id: "p1" }] });
    expect(issueText(draftFor(predicted({ title: "Ask @design-team" }), ctx))).not.toMatch(
      /@[A-Za-z0-9]/,
    );
  });

  it("written text cannot add structure, links or images to the body", () => {
    const ctx = context({
      studyName: "Tickets\n\n# Heading <img src=x> ![pic](a.png) `code &#64;sam \\<b>",
    });
    const { body } = draftFor(predicted(), ctx);
    expect(body.split("\n").slice(-1)[0]).toBe(
      "- **Study:** Tickets # Heading \\<img src=x> ![pic]\\(a.png) \\`code \\&#\u200b64;sam \\\\\\<b>",
    );
  });

  it("the GitHub link carries the title and body and nothing else", () => {
    const { url, draft } = githubIssue(target, issueFacts(predicted(), context()), []);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://github.com/acme/ticket-app/issues/new");
    expect([...parsed.searchParams.keys()]).toEqual(["title", "body"]);
    expect(parsed.searchParams.get("title")).toBe(draft.title);
    expect(parsed.searchParams.get("body")).toBe(draft.body + draft.footer);
  });

  it("a long title is cut at 256 with an ellipsis", () => {
    const { title } = draftFor(predicted({ title: "schedule ".repeat(60) }));
    expect(Array.from(title).length).toBeLessThanOrEqual(MAX_TITLE);
    expect(title).toMatch(/schedule…$/);
  });

  it("guards an email before the cap could cut it in half", () => {
    const title = `${"word ".repeat(49)}ines.duarte@example.com`;
    const draft = draftFor(predicted({ title }));
    expect(draft.removed).toBe(1);
    expect(draft.title).not.toContain("ines");
  });

  it("a number sign cannot point at another issue", () => {
    const ctx = context({ studyName: "Step #3, acme/ticket-app#12, GH-7, C# screen" });
    expect(draftFor(predicted(), ctx).body).toContain(
      "Step #\u200b3, acme/ticket-app#\u200b12, GH-\u200b7, C# screen",
    );
  });

  it("reads every field as one line, so that a line break hides no phone number", () => {
    const ctx = context({
      studyName: "Study 912\n345 678",
      tasks: [{ name: "Task 912    345 678", from_problem_id: "p1" }],
      findings: [finding("e1", "Screen 912\u200b\u200b\n\u200b\u200b345 678", 2)],
    });
    const draft = draftFor(predicted({ title: "Call 912\n345 678" }), ctx);
    expect(draft.removed).toBe(4);
    expect(issueText(draft)).not.toMatch(/912|345|678/);
  });

  it.each(["name", "email", "phone", "link"])("never cuts inside [%s removed]", (kind) => {
    const written = { name: "Inês", email: "a@x.test", phone: "912345678", link: "https://x.test" }[kind];
    for (let before = 50; before < 82; before += 1) {
      const studyName = `${"x".repeat(before)} ${written} and then some more words`;
      const study = draftFor(predicted(), context({ studyName }), ["Inês"]).body.split("**Study:** ")[1];
      expect(study.replace(`[${kind} removed]`, "")).not.toMatch(/[[\]]/);
      expect(Array.from(study).length).toBeLessThanOrEqual(80);
    }
    const title = `${"x".repeat(250)} ${written} left`;
    expect(draftFor(predicted({ title }), context(), ["Inês"]).title).toBe(`${"x".repeat(250)}…`);
  });

  it("written text adds no emphasis, strike-through or formula, and the title keeps its own form", () => {
    const written = "*a* _b_ ~c~ $d$ a__b save_ ERR_SYNC_402 ação_é";
    const escaped = "\\*a\\* \\_b\\_ \\~c\\~ \\$d\\$ a\\_\\_b save\\_ ERR_SYNC_402 ação_é";
    const facts = issueFacts(predicted({ title: written }), context({ studyName: written }));
    const { url, draft } = githubIssue(target, facts, []);
    expect(draft.body).toContain(`**Study:** ${escaped}`);
    // GitHub shows a title as it is, while copied text is Markdown throughout.
    expect(new URL(url).searchParams.get("title")).toBe(written);
    expect(issueText(draft).split("\n")[0]).toBe(escaped);
  });

  it("a task with a blank name has no line", () => {
    const ctx = context({ tasks: [{ name: "  \n", from_problem_id: "p1" }] });
    expect(draftFor(predicted(), ctx).body).not.toContain("Task that tests it");
  });

  const huge = (ch: string) => ch.repeat(80);

  it("the link never passes 6000 characters, and keeps the footer", () => {
    const ctx = context({
      studyName: huge("ã"),
      tasks: [{ name: huge("ã"), from_problem_id: "p1" }],
      findings: ["ã", "õ", "é"].map((ch, i) => finding(`e${i}`, huge(ch), 3)),
    });
    const facts = issueFacts(predicted({ title: "😀".repeat(300) }), ctx);
    const { url, draft } = githubIssue(target, facts, []);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL);
    expect(draft.shortened).toBe(true);
    expect(draft.body).not.toContain("**Where:**");
    expect(draft.body).toMatch(
      /\n\n_Shortened to fit in a link\. The full record has the rest\._$/,
    );
    const params = new URL(url).searchParams;
    expect(params.get("body")?.endsWith(FOOTER)).toBe(true);
    expect(params.get("title")).toBeTruthy();
  });

  it("shortens the title when dropping lines is not enough", () => {
    const long = `https://avalux.example/inspections/${"i".repeat(3500)}`;
    const facts = issueFacts(predicted({ title: "😀".repeat(300) }), context({ detailsUrl: long }));
    const { url, draft } = githubIssue(target, facts, []);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL);
    expect(draft.shortened).toBe(true);
    expect(draft.title).toMatch(/^😀+…$/u);
    expect(draft.footer).toContain(long);
  });
});
