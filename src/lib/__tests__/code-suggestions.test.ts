import { describe, expect, it } from "vitest";
import {
  cameFromElsewhere,
  localModels,
  openAnswers,
  readSuggestion,
  suggestionRequest,
} from "../code-suggestions";
import type { TaskResultWithRelations, TestSessionWithRelations } from "@/types";
// Recorded from Ollama 0.40.25 with ministral-3:8b on 2026-12-24.
import tags from "./fixtures/ollama-tags.json";
import chat from "./fixtures/ollama-chat.json";

const codes = [
  { id: "c-nav", code: "NAV", description: "Trouble finding a screen, option or button" },
  { id: "c-term", code: "TERM", description: null },
];
const none = new Set<string>();

describe("what is sent to the model", () => {
  const body = suggestionRequest("m", codes, { question: "What was hardest?", answer: "The menu" });

  it("is the question, the answer and the code book", () => {
    expect(body.messages[1].content).toBe("Question: What was hardest?\nAnswer: The menu");
    expect(body.messages[0].content).toContain("NAV: Trouble finding a screen, option or button\nTERM");
    expect(body.messages).toHaveLength(2);
  });

  it("carries no ids, whatever else the objects hold", () => {
    const answer = { id: "answer-id", question: "Q", answer: "A", session_id: "session-id" };
    const sent = JSON.stringify(suggestionRequest("m", codes, answer));
    expect(sent).not.toMatch(/answer-id|session-id|c-nav|c-term/);
  });

  it("limits the reply to the study's codes, at temperature 0", () => {
    expect(body.format.properties.codes.items.enum).toEqual(["NAV", "TERM"]);
    expect(body.options.temperature).toBe(0);
  });

  it("gives a long code book more room, the same for every answer", () => {
    const long = [{ id: "x", code: "X", description: "word ".repeat(3000) }];
    const room = (answer: string) => suggestionRequest("m", long, { question: "Q", answer }).options.num_ctx;
    expect(body.options.num_ctx).toBe(4096);
    expect(room("short")).toBeGreaterThan(4096);
    expect(room("short")).toBe(room("long ".repeat(700)));
  });
});

describe("what comes back", () => {
  it("reads a real reply", () => {
    expect(readSuggestion(chat.message.content, codes, none)).toEqual(["c-nav"]);
  });

  it("drops unknown codes, repeats and codes the answer has", () => {
    const reply = '{"codes":["NAV","NAV","MADE-UP","TERM",3,null]}';
    expect(readSuggestion(reply, codes, none)).toEqual(["c-nav", "c-term"]);
    expect(readSuggestion(reply, codes, new Set(["c-nav"]))).toEqual(["c-term"]);
  });

  it("tells no codes from a reply it cannot read", () => {
    expect(readSuggestion('{"codes":[]}', codes, none)).toEqual([]);
    for (const bad of ["NAV", '{"codes":"NAV"}', '{"codes":["NAV"', "null", "[]", "", undefined, 4])
      expect(readSuggestion(bad, codes, none)).toBeNull();
  });

  it("is not fooled by names every object has", () => {
    expect(readSuggestion('{"codes":["constructor","__proto__"]}', codes, none)).toEqual([]);
  });
});

describe("which models run on this computer", () => {
  const [installed] = tags.models;

  it("reads a real list", () => {
    expect(localModels(tags)).toEqual(["ministral-3:8b"]);
  });

  it("leaves out anything of Ollama's cloud, or that could be", () => {
    const others = [
      { ...installed, name: "a", remote_host: "https://ollama.com:443" },
      { ...installed, name: "b", remote_model: "big" },
      { ...installed, name: "big:120b-cloud" },
      { ...installed, name: "big:cloud" },
      { ...installed, name: "c", size: 384 },
      { ...installed, name: "d", details: { ...installed.details, format: "" } },
      { name: "e" },
      null,
    ];
    expect(localModels({ models: others })).toEqual([]);
    expect(localModels({ models: [...others, installed] })).toEqual(["ministral-3:8b"]);
  });

  it("leaves out a model that only makes embeddings", () => {
    expect(localModels({ models: [{ ...installed, capabilities: ["embedding"] }] })).toEqual([]);
  });

  it("finds none in a reply that is not a list", () => {
    for (const bad of [null, undefined, "x", {}, { models: {} }]) expect(localModels(bad)).toEqual([]);
  });

  it("notices a reply made elsewhere", () => {
    expect(cameFromElsewhere(chat)).toBe(false);
    expect(cameFromElsewhere({ ...chat, remote_host: "https://ollama.com:443" })).toBe(true);
    expect(cameFromElsewhere(null)).toBe(false);
  });
});

describe("the answers that can be coded", () => {
  it("are the open ones with words, from the tasks and then the interview", () => {
    const question = (id: string, over = {}) => ({ id, question_text: `Q ${id}`, question_type: "open", sort_order: 0, ...over });
    const answer = (id: string, text: string | null) => ({ id: `a-${id}`, question_id: id, answer_text: text });
    const tr = {
      completion_status: "success",
      template_tasks: {
        task_questions: [question("1"), question("2"), question("3", { question_type: "rating" })],
      },
      task_question_answers: [answer("1", "Fine"), answer("2", "  "), answer("3", "5")],
    } as unknown as TaskResultWithRelations;
    const session = {
      interview_answers: [
        { id: "i1", answer_text: "Good", template_questions: { question_text: "Overall?" } },
        { id: "i2", answer_text: null },
      ],
    } as unknown as TestSessionWithRelations;
    expect(openAnswers(session, [tr])).toEqual([
      { id: "a-1", question: "Q 1", answer: "Fine" },
      { id: "i1", question: "Overall?", answer: "Good" },
    ]);
  });
});
