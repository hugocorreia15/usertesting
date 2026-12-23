import { describe, expect, it } from "vitest";

import { CONSENT_CLAUSES } from "@/lib/consent-clauses";
import { confidenceInterval95, mean } from "@/lib/stats";
import { anyTwoAgreement } from "@/lib/inspection";
import { calculateSusScore } from "@/lib/sus";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";

import { USERS } from "../../../scripts/help-screenshots/base";
import { DB } from "../../../scripts/help-screenshots/fixtures";
import { transitTemplate } from "../../../scripts/help-screenshots/transit";
import { copy } from "../../../video/src/copy/en";
import { DEMO } from "../../../video/src/demo";

const templates = DB.templates as TemplateWithRelations[];
const sessions = DB.test_sessions as TestSessionWithRelations[];
const groups = DB.org_groups as {
  id: string;
  name: string;
  org_group_members: { user_id: string }[];
}[];
const organizations = DB.organizations as {
  name: string;
  organization_members: { user_id: string; role: string }[];
}[];
const observerNotes = DB.observer_notes as { session_id: string; note: string; task_index: number }[];
const findings = DB.inspection_findings as { inspection_id: string; evaluator_id: string; description: string; problem_id: string | null }[];
const evaluators = DB.inspection_evaluators as { id: string; inspection_id: string; user_id: string }[];
const problems = DB.inspection_problems as { id: string; inspection_id: string; title: string; test_outcome: string }[];
const testProblems = DB.test_problems as { title: string }[];
const suggestions = DB.ai_suggestions as { payload: { clusters: { title: string }[] } }[];

/** Invented for the videos: the transit study has no practice task. */
const WARM_UP = { title: "Warm-up: find your nearest stop", optimal: "30s", actions: 2, practice: true };

/** On the cards the invented warm-up is task 1. The app numbers a practice task like any other. */
const cardNumber = (title: string) => DEMO.templateCard.tasks.findIndex((t) => t.title === title) + 1;

/** The cockpit and the timeline sit beside pictures of the study itself, which has no warm-up. */
const studyNumber = (title: string) => transitTemplate.template_tasks.findIndex((t) => t.name === title) + 1;

const transitTask = (title: string) => transitTemplate.template_tasks.find((t) => t.name === title);

describe("the drawn parts of the walkthrough video", () => {
  it("logs the error types of the invented transit study", () => {
    expect(DEMO.errorTypes).toEqual(transitTemplate.template_error_types.map(({ code, label }) => ({ code, label })));
  });

  it("runs and plots tasks the transit study has", () => {
    const live = transitTask(DEMO.liveTask.title);
    expect(live).toMatchObject({
      description: DEMO.liveTask.body,
      optimal_time_seconds: DEMO.liveTask.optimalSeconds,
      optimal_actions: DEMO.liveTask.actions,
    });
    expect(DEMO.liveTask.n).toBe(studyNumber(DEMO.liveTask.title));
    expect(DEMO.liveTask.of).toBe(transitTemplate.template_tasks.length);
    expect(transitTask(DEMO.timelineTask.title)).toBeDefined();
    expect(DEMO.timelineTask.n).toBe(studyNumber(DEMO.timelineTask.title));
  });

  // These stand beside pictures of the same study: the session page and Analytics.
  it("draws the times, events and score that the pictures show", () => {
    const { n, seconds, errors, hesitations } = DEMO.timelineTask;
    const first = sessions.find((s) => s.id === "tr-s1")!;
    const result = first.task_results.find((r) => r.sort_order === n - 1)!;
    expect(Number(result.time_seconds)).toBe(seconds);
    expect(result.error_logs.map((e) => e.timestamp_seconds)).toEqual(errors);
    expect(result.hesitation_logs.map((h) => h.timestamp_seconds)).toEqual(hesitations);

    const counted = sessions.filter(
      (s) => s.template_id === first.template_id && s.status === "completed" && s.sus_answers.length > 0,
    );
    const times = transitTemplate.template_tasks.map((_, i) =>
      mean(counted.map((s) => Number(s.task_results.find((r) => r.sort_order === i)!.time_seconds))),
    );
    expect(DEMO.taskTimes).toEqual(times.map(Math.round));

    const interval = confidenceInterval95(counted.map((s) => calculateSusScore(s.sus_answers)!))!;
    expect(DEMO.sus).toEqual({ score: interval.mean, margin: Math.round(interval.margin * 10) / 10 });
  });

  it("builds the consent text from the app's own sentences", () => {
    for (const clause of DEMO.consentClauses) expect(CONSENT_CLAUSES).toContainEqual(expect.objectContaining(clause));
  });

  it("draws a template from the fixtures, with its own tasks", () => {
    const template = templates.find((t) => t.name === DEMO.templateCard.title)!;
    expect(template).toBeDefined();
    const real = DEMO.templateCard.tasks.filter((t) => !t.practice);
    expect(real.length).toBeGreaterThan(0);
    expect(DEMO.templateCard.tasks.filter((t) => t.practice)).toEqual([WARM_UP]);
    expect(DEMO.templateCard.tasks[0]).toEqual(WARM_UP);
    for (const task of real) {
      const found = template.template_tasks.find((t) => t.name === task.title);
      expect(found).toBeDefined();
      expect(task.optimal).toBe(`${found!.optimal_time_seconds}s`);
      expect(task.actions).toBe(found!.optimal_actions);
      expect(task.group).toBe(template.task_groups.find((g) => g.id === found!.group_id)?.name);
    }
  });

  it("draws only the invented class, its teams and their projects", () => {
    expect(organizations.map((o) => o.name)).toContain(DEMO.org.name);
    expect(DEMO.org.groups).toHaveLength(2);
    for (const drawn of DEMO.org.groups) {
      const group = groups.find((g) => g.name === drawn.name);
      expect(group).toBeDefined();
      const students = organizations[0].organization_members.filter((m) => m.role === "student").map((m) => m.user_id);
      expect(drawn.students).toBe(group!.org_group_members.filter((m) => students.includes(m.user_id)).length);
      expect(drawn.projects).toEqual(templates.filter((t) => t.org_group_id === group!.id).map((t) => t.name));
    }
  });

  it("lists only teams of the class in the class table", () => {
    const names = groups.map((g) => g.name);
    for (const team of DEMO.classTeams) expect(names).toContain(team);
  });

  it("says what a fixture study says in its consent text", () => {
    const thermostat = templates.find((t) => t.name === "SmartHome thermostat app")!;
    expect(DEMO.consentPurpose).toBe(`${thermostat.consent_text!.split(". ")[0]}.`);
  });

  // Not all of them: the note on task 1 is about the temperature unit, a problem the synthesis card calls not observed.
  it("shows observer notes a fixture session has", () => {
    const written = observerNotes
      .filter((n) => n.session_id === "s1")
      .map((n) => ({ task: n.task_index + 1, text: n.note }));
    expect(DEMO.observerNotes).not.toHaveLength(0);
    for (const note of DEMO.observerNotes) expect(written).toContainEqual(note);
    expect(DEMO.observerNotes.map((n) => n.text).join(" ")).not.toMatch(/celsius|°|unit\b/i);
  });

  it("counts what the inspection of the merged problem found, as its page does", () => {
    const { inspection_id: id } = problems.find((p) => p.title === DEMO.mergedProblem)!;
    const of = <T extends { inspection_id: string }>(rows: T[]) => rows.filter((row) => row.inspection_id === id);
    const passes = of(evaluators).map((e) => ({
      evaluatorId: e.id,
      problemIds: of(findings).flatMap((f) => (f.evaluator_id === e.id && f.problem_id ? [f.problem_id] : [])),
    }));
    expect(DEMO.inspection).toEqual({
      evaluators: of(evaluators).length,
      findings: of(findings).length,
      problems: of(problems).length,
      anyTwo: Math.round(anyTwoAgreement(passes).value! * 100),
    });
  });

  it("merges findings the evaluators of the fixtures wrote", () => {
    const merged = problems.find((p) => p.title === DEMO.mergedProblem)!;
    const people = Object.values(USERS);
    const written = findings
      .filter((f) => f.problem_id === merged.id)
      .map((f) => {
        const user = evaluators.find((e) => e.id === f.evaluator_id)!.user_id;
        return { who: people.find((u) => u.id === user)!.first_name, text: f.description };
      });
    expect(DEMO.findings).toEqual(written);
  });

  it("sets predictions against testing as the fixtures recorded them", () => {
    const outcome = (title: string) => problems.find((p) => p.title === title)?.test_outcome;
    expect(DEMO.synthesis.hit.map(outcome)).toEqual(["confirmed", "confirmed"]);
    expect(outcome(DEMO.synthesis.notObserved)).toBe("not_observed");
    expect(testProblems.map((p) => p.title)).toContain(DEMO.synthesis.onlyTesting);
  });

  it("proposes groups the fixtures' model proposed", () => {
    const titles = suggestions.flatMap((x) => x.payload.clusters.map((c) => c.title));
    for (const title of DEMO.suggestions) expect(titles).toContain(title);
  });

  it("names only invented tasks and errors in the marketing copy", () => {
    const { tasks, groups: taskGroups, errors } = copy.marketing.protocols;
    const [warmUp, ...measured] = tasks;
    expect(warmUp).toEqual({ n: 1, ...WARM_UP });
    for (const task of measured) {
      expect(task.n).toBe(cardNumber(task.title));
      const found = transitTask(task.title);
      expect(found).toBeDefined();
      expect(task.optimal).toBe(`${found!.optimal_time_seconds}s`);
      expect(task.actions).toBe(found!.optimal_actions);
    }
    expect(taskGroups).toEqual(transitTemplate.task_groups.map((g) => g.name));
    expect(errors).toEqual(DEMO.errorTypes);
  });
});
