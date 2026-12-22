import { describe, expect, it } from "vitest";

import type { TemplateWithRelations } from "@/types";

import { DB } from "../../../scripts/help-screenshots/fixtures";
import { transitTemplate } from "../../../scripts/help-screenshots/transit";
import { copy } from "../../../video/src/copy/en";
import { DEMO } from "../../../video/src/demo";

const templates = DB.templates as TemplateWithRelations[];
const groups = DB.org_groups as { id: string; name: string }[];
const organizations = DB.organizations as { name: string }[];

const transitTask = (title: string) => transitTemplate.template_tasks.find((t) => t.name === title);

describe("the drawn parts of the walkthrough video", () => {
  it("logs the error types of the invented transit study", () => {
    expect(DEMO.errorTypes).toEqual(transitTemplate.template_error_types.map(({ code, label }) => ({ code, label })));
  });

  it("runs and plots tasks the transit study has", () => {
    const live = transitTask(DEMO.liveTask.title);
    expect(live).toMatchObject({
      optimal_time_seconds: DEMO.liveTask.optimalSeconds,
      optimal_actions: DEMO.liveTask.actions,
    });
    expect(transitTemplate.template_tasks[DEMO.timelineTask.n - 1].name).toBe(DEMO.timelineTask.title);
  });

  it("draws a template from the fixtures, with its own tasks", () => {
    const template = templates.find((t) => t.name === DEMO.templateCard.title)!;
    expect(template).toBeDefined();
    const real = DEMO.templateCard.tasks.filter((t) => !t.practice);
    expect(real.length).toBeGreaterThan(0);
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
      expect(drawn.projects).toEqual(templates.filter((t) => t.org_group_id === group!.id).map((t) => t.name));
    }
  });

  it("names only invented tasks and errors in the marketing copy", () => {
    const { tasks, groups: taskGroups, errors } = copy.marketing.protocols;
    for (const task of tasks) {
      const found = transitTask(task.title);
      expect(found).toBeDefined();
      expect(task.optimal).toBe(`${found!.optimal_time_seconds}s`);
      expect(task.actions).toBe(found!.optimal_actions);
    }
    expect(taskGroups).toEqual(transitTemplate.task_groups.map((g) => g.name));
    expect(errors).toEqual(DEMO.errorTypes);
  });
});
