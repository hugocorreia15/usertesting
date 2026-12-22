/**
 * An invented study a new evaluator can copy into their own account and
 * change. It is client code rather than a seeded row: a public template would
 * show in every user's list, while a copy is private and theirs to delete.
 *
 * It is what a newcomer learns a protocol from, so it must pass
 * reviewTemplate() with no warning: goal-worded tasks with a success
 * criterion, an optimal path, a practice task first, error types and SUS.
 * English only for now.
 */
import type { CreateTemplateInput } from "@/hooks/use-templates";
import { composeConsent, recommendedClauseIds } from "./consent-clauses";

export const EXAMPLE_NAME = "Example: a recipe app";

/** A fresh copy each call, with new ids for every group and task, so two copies never collide. */
export function exampleProtocol(): CreateTemplateInput {
  const finding = crypto.randomUUID();
  const cooking = crypto.randomUUID();
  return {
    name: EXAMPLE_NAME,
    description:
      "An invented study to copy and change: five tasks on a phone app for finding and cooking recipes. Replace them with your own product's goals.",
    consent_text: composeConsent({
      purpose:
        "This session tests an invented recipe app. You try a few everyday tasks while the evaluator takes notes",
      selected: recommendedClauseIds(),
    }),
    is_public: false,
    instruments: ["sus"],
    groups: [
      { id: finding, name: "Finding a recipe", sort_order: 0 },
      { id: cooking, name: "Cooking", sort_order: 1 },
    ],
    tasks: [
      {
        id: crypto.randomUUID(),
        group_id: finding,
        name: "Practice: find any soup recipe",
        description:
          "Find a soup recipe that you would like to try. Done when any soup recipe is open on screen.",
        optimal_time_seconds: 30,
        optimal_actions: 3,
        is_practice: true,
        sort_order: 0,
      },
      {
        id: crypto.randomUUID(),
        group_id: finding,
        name: "Find a vegetarian dinner under 30 minutes",
        description:
          "You want a meat-free dinner tonight and have half an hour to cook it. Done when a vegetarian recipe that takes less than 30 minutes is open on screen.",
        optimal_time_seconds: 90,
        optimal_actions: 5,
        is_practice: false,
        sort_order: 1,
      },
      {
        id: crypto.randomUUID(),
        group_id: finding,
        name: "Save a recipe for next week",
        description:
          "Keep a recipe you like so you can find it again next week. Done when that recipe appears among the saved recipes.",
        optimal_time_seconds: 30,
        optimal_actions: 2,
        is_practice: false,
        sort_order: 2,
      },
      {
        id: crypto.randomUUID(),
        group_id: cooking,
        name: "Cook for six people",
        description:
          "Six people are coming for dinner, and you want the amounts to match. Done when a recipe shows its ingredient amounts for six servings.",
        optimal_time_seconds: 45,
        optimal_actions: 3,
        is_practice: false,
        sort_order: 3,
        task_questions: [
          {
            question_text: "How sure are you that the amounts are right?",
            question_type: "rating",
            answer_timing: "after",
            options: null,
            rating_min: 1,
            rating_max: 5,
            sort_order: 0,
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        group_id: cooking,
        name: "Make a shopping list",
        description:
          "You want to buy everything one recipe needs in a single trip to the shop. Done when every ingredient of that recipe is on a shopping list.",
        optimal_time_seconds: 60,
        optimal_actions: 4,
        is_practice: false,
        sort_order: 4,
        task_questions: [
          {
            question_text: "What, if anything, was missing from the list?",
            question_type: "open",
            answer_timing: "after",
            options: null,
            rating_min: null,
            rating_max: null,
            sort_order: 0,
          },
        ],
      },
    ],
    error_types: [
      { code: "E1", label: "Wrong path" },
      { code: "E2", label: "Misread an amount or time" },
      { code: "E3", label: "Missed what was on screen" },
      { code: "E4", label: "Had to undo" },
    ],
    questions: [
      { question_text: "What was the hardest part, and why?", sort_order: 0 },
      { question_text: "What would you change first?", sort_order: 1 },
      { question_text: "When would you use an app like this, if ever?", sort_order: 2 },
    ],
    participant_fields: [
      {
        label: "How often do you cook?",
        field_type: "select",
        options: ["Rarely", "Every week", "Most days"],
        sort_order: 0,
      },
    ],
  };
}
