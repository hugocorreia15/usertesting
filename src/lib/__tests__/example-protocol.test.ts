import { describe, expect, it } from "vitest";
import { exampleProtocol } from "../example-protocol";
import { reviewTemplate } from "../protocol-review";
import { consentGaps } from "../consent-clauses";
import type { CreateTemplateInput } from "@/hooks/use-templates";
import type { TemplateWithRelations } from "@/types";

/** The rows a saved copy would have, so the protocol review can read the input as it reads a template. */
function asTemplate(input: CreateTemplateInput): TemplateWithRelations {
  return {
    id: "tpl",
    name: input.name,
    description: input.description ?? null,
    user_id: "u",
    is_public: input.is_public ?? false,
    consent_text: input.consent_text ?? null,
    instruments: input.instruments ?? [],
    task_groups: input.groups.map((g) => ({ ...g, template_id: "tpl", created_at: "" })),
    template_tasks: input.tasks.map(({ task_questions, ...t }) => ({
      ...t,
      template_id: "tpl",
      is_practice: !!t.is_practice,
      created_at: "",
      from_problem_id: null,
      task_questions: (task_questions ?? []).map((q, i) => ({
        ...q,
        id: `${t.id}-q${i}`,
        task_id: t.id,
        created_at: "",
      })),
    })),
    template_error_types: input.error_types.map((e, i) => ({
      ...e,
      id: e.id ?? `e${i}`,
      template_id: "tpl",
      created_at: "",
    })),
    template_questions: input.questions.map((q, i) => ({
      ...q,
      id: q.id ?? `q${i}`,
      template_id: "tpl",
      created_at: "",
    })),
    template_participant_fields: input.participant_fields.map((f, i) => ({
      ...f,
      id: f.id ?? `f${i}`,
      template_id: "tpl",
      rating_min: f.rating_min ?? null,
      rating_max: f.rating_max ?? null,
      created_at: "",
    })),
  } as TemplateWithRelations;
}

describe("exampleProtocol", () => {
  it("passes the protocol review without a warning", () => {
    expect(reviewTemplate(asTemplate(exampleProtocol())).filter((f) => f.severity === "warn")).toEqual([]);
  });
  it("asks for consent with every clause the review looks for", () => {
    expect(consentGaps(exampleProtocol().consent_text)).toEqual([]);
  });
  it("states the same time limit in the first measured task's name and criterion", () => {
    const task = exampleProtocol().tasks.find((t) => !t.is_practice)!;
    expect(task.name).toContain("under 30 minutes");
    expect(task.description).toContain("takes less than 30 minutes");
  });
  it("gives new ids on every copy, so two copies never collide", () => {
    const a = exampleProtocol(), b = exampleProtocol();
    expect(a.tasks[0].id).not.toBe(b.tasks[0].id);
    expect(a.groups[0].id).not.toBe(b.groups[0].id);
  });
  it("puts every task in one of its own groups", () => {
    const p = exampleProtocol();
    const ids = new Set(p.groups.map((g) => g.id));
    expect(p.tasks.every((t) => t.group_id && ids.has(t.group_id))).toBe(true);
  });
  it("has one practice task, first", () => {
    expect(exampleProtocol().tasks.map((t) => !!t.is_practice)).toEqual([true, false, false, false, false]);
  });
  it("says it is an example in its name", () => {
    expect(exampleProtocol().name).toBe("Example: a recipe app");
  });
});
