import { useMemo } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appliedCodes } from "@/lib/code-suggestions";
import { useCodeSuggestions } from "@/hooks/use-code-suggestions";
import { AnswerCodeTags } from "../answer-code-tags";
import { SuggestCodes } from "../suggest-codes";
import type { AnswerCode, TemplateCode } from "@/types";
import tags from "@/lib/__tests__/fixtures/ollama-tags.json";

const { db } = vi.hoisted(() => ({
  db: { agreed: true as boolean | null, byHand: 1, inserted: [] as Record<string, unknown>[] },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, hash }: { children: unknown; hash: string }) => <a href={`#${hash}`}>{children as string}</a>,
}));
vi.mock("@/lib/supabase", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    is: () => chain,
    limit: async () => ({ data: Array.from({ length: db.byHand }, () => ({ id: "x" })), error: null }),
    insert: async (row: Record<string, unknown>) => {
      db.inserted.push(row);
      return { error: null };
    },
  };
  return {
    supabase: {
      rpc: async () => (db.agreed === null ? { data: null, error: new Error("down") } : { data: db.agreed, error: null }),
      from: () => chain,
    },
  };
});

const codes = [
  { id: "c-nav", template_id: "t", code: "NAV", description: "Not found", color: "#111111", sort_order: 0, created_at: "" },
  { id: "c-term", template_id: "t", code: "TERM", description: null, color: "#222222", sort_order: 1, created_at: "" },
] as TemplateCode[];
const answers = [
  { id: "a1", question: "Hardest?", answer: "The date button" },
  { id: "a2", question: "Hardest?", answer: "The word zone" },
];

const NO_CODES: AnswerCode[] = [];
function Harness({ applied = NO_CODES, book = codes, list = answers }: { applied?: AnswerCode[]; book?: TemplateCode[]; list?: typeof answers }) {
  const s = useCodeSuggestions({
    sessionId: "s",
    answers: list,
    codes: book,
    applied: useMemo(() => appliedCodes(applied), [applied]),
  });
  return (
    <>
      <SuggestCodes sessionId="s" templateId="t" hasCodes={book.length > 0} suggestions={s} />
      {list.map((a) => (
        <div key={a.id} data-testid={a.id}>
          <AnswerCodeTags
            templateId="t"
            sessionId="s"
            codes={book}
            answerCodes={applied}
            answerRef={{ interview_answer_id: a.id }}
            proposals={s.proposalsFor(a.id)}
            onDecided={(c) => s.drop(a.id, c)}
          />
        </div>
      ))}
    </>
  );
}

const show = (props: Parameters<typeof Harness>[0] = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (p: typeof props) => (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Harness {...p} />
      </TooltipProvider>
    </QueryClientProvider>
  );
  const view = render(ui(props));
  return { update: (p: typeof props) => view.rerender(ui(p)) };
};

/** Ollama, answering each chat with the next of `replies`. */
const ollama = (replies: (string[] | "hang" | "down" | "garbage")[], models: unknown = tags) => {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/api/tags")) return new Response(JSON.stringify(models));
    sent.push(String(init.body));
    const next = replies.shift();
    if (next === "down") throw new TypeError("Failed to fetch");
    if (next === "hang")
      return new Promise((_, reject) =>
        init.signal!.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError"))),
      );
    const content = next === "garbage" ? "sorry" : JSON.stringify({ codes: next });
    return new Response(JSON.stringify({ message: { content } }));
  });
  return sent;
};

const button = (name: string) => screen.findByRole("button", { name });
const press = async (name: string) => {
  const b = (await button(name)) as HTMLButtonElement;
  await waitFor(() => expect(b.disabled).toBe(false));
  fireEvent.click(b);
};
const status = () => screen.getByRole("status").textContent;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  Object.assign(db, { agreed: true, byHand: 1, inserted: [] });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("when codes can be suggested", () => {
  const blocked = async (words: RegExp) => {
    await waitFor(() => expect(status()).toMatch(words));
    expect(((await button("Suggest codes")) as HTMLButtonElement).disabled).toBe(true);
  };

  it("sends nothing before the button is pressed", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    show();
    await waitFor(async () => expect(((await button("Suggest codes")) as HTMLButtonElement).disabled).toBe(false));
    expect(fetch).not.toHaveBeenCalled();
  });
  it("needs codes", async () => {
    show({ book: [] });
    await blocked(/no codes yet/);
  });
  it("needs an answer coded by hand", async () => {
    db.byHand = 0;
    show();
    await blocked(/by hand first/);
  });
  it("needs the participant's consent", async () => {
    db.agreed = false;
    show();
    await blocked(/agreed to it/);
  });
  it("stays shut when consent cannot be checked", async () => {
    db.agreed = null;
    show();
    await blocked(/Could not check/);
  });
  it("asks for consent again when pressed, and sends nothing if it is gone", async () => {
    const sent = ollama([["NAV"]]);
    show();
    await waitFor(async () => expect(((await button("Suggest codes")) as HTMLButtonElement).disabled).toBe(false));
    db.agreed = false;
    await press("Suggest codes");
    expect((await screen.findByRole("alert")).textContent).toMatch(/No more answers were sent/);
    expect(sent).toEqual([]);
  });
});

describe("the proposals", () => {
  it("wait beside their answer, and only an accepted one is stored, with its model", async () => {
    ollama([["NAV", "TERM"], []]);
    show();
    await press("Suggest codes");
    await waitFor(() => expect(status()).toMatch(/^2 suggestions to review/));
    expect(within(screen.getByTestId("a2")).queryByRole("button", { name: /Accept/ })).toBeNull();
    expect(db.inserted).toEqual([]);

    fireEvent.click(await button("Dismiss TERM"));
    expect(screen.queryByRole("button", { name: "Accept TERM" })).toBeNull();
    expect(db.inserted).toEqual([]);

    fireEvent.click(await button("Accept NAV"));
    await waitFor(() => expect(status()).toMatch(/No suggestions left/));
    expect(db.inserted).toEqual([{ code_id: "c-nav", interview_answer_id: "a1", suggested_by: "ministral-3:8b" }]);
  });

  it("go away when the code is applied some other way, and an accepted one is marked", async () => {
    ollama([["NAV"], []]);
    const { update } = show();
    await press("Suggest codes");
    await button("Accept NAV");
    const tag = { id: "t1", code_id: "c-nav", interview_answer_id: "a1", task_question_answer_id: null, created_at: "" };
    update({ applied: [{ ...tag, suggested_by: null }] });
    expect(screen.queryByRole("button", { name: "Accept NAV" })).toBeNull();
    expect(screen.queryByText("suggested")).toBeNull();
    update({ applied: [{ ...tag, suggested_by: "m" }] });
    expect(screen.getByText("suggested")).toBeTruthy();
  });
});

const navOnA1: AnswerCode = {
  id: "t1", code_id: "c-nav", interview_answer_id: "a1", task_question_answer_id: null, created_at: "", suggested_by: null,
};

describe("what a person or somebody else changes meanwhile", () => {
  it("does not bring a proposal back when its code is applied by hand and removed", async () => {
    ollama([["NAV"], []]);
    const { update } = show();
    await press("Suggest codes");
    await button("Accept NAV");
    update({ applied: [navOnA1] });
    update({ applied: [] });
    expect(screen.queryByRole("button", { name: "Accept NAV" })).toBeNull();
  });

  it("does not propose a code applied while the model was reading", async () => {
    let reply = (_: string[]) => {};
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("/api/tags")
        ? new Response(JSON.stringify(tags))
        : new Promise((ok) => {
            reply = (codes) => ok(new Response(JSON.stringify({ message: { content: JSON.stringify({ codes }) } })));
          }),
    );
    const list = [answers[0]];
    const { update } = show({ list });
    await press("Suggest codes");
    await waitFor(() => expect(status()).toMatch(/Loading the model/));
    update({ list, applied: [navOnA1] });
    reply(["NAV", "TERM"]);
    await button("Accept TERM");
    update({ list, applied: [] });
    expect(screen.queryByRole("button", { name: "Accept NAV" })).toBeNull();
  });

  it("hides what was proposed for an answer that was edited, and reads it again", async () => {
    const sent = ollama([["NAV"], [], ["TERM"]]);
    const { update } = show();
    await press("Suggest codes");
    await button("Accept NAV");
    update({ list: [{ ...answers[0], answer: "Corrected" }, answers[1]] });
    expect(screen.queryByRole("button", { name: "Accept NAV" })).toBeNull();
    await press("Continue");
    await button("Accept TERM");
    expect(sent).toHaveLength(3);
    expect(sent[2]).toContain("Corrected");
  });

  it("hides a proposal for a code that now means something else", async () => {
    ollama([["NAV"], []]);
    const { update } = show();
    await press("Suggest codes");
    await button("Accept NAV");
    update({ book: [{ ...codes[0], description: "Praise" }, codes[1]] });
    expect(screen.queryByRole("button", { name: "Accept NAV" })).toBeNull();
  });

  it("stops sending when consent is taken back during a run", async () => {
    const sent = ollama([["NAV"], ["TERM"]]);
    const { fetch } = globalThis;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/api/chat")) db.agreed = false;
      return fetch(url, init);
    });
    show();
    await press("Suggest codes");
    expect((await screen.findByRole("alert")).textContent).toMatch(/No more answers were sent/);
    expect(sent).toHaveLength(1);
  });
});

describe("asking again", () => {
  it("keeps what is undecided when the run cannot start", async () => {
    ollama([["NAV"], []]);
    show();
    await press("Suggest codes");
    await button("Accept NAV");
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    await press("Suggest again");
    await screen.findByRole("alert");
    expect(await button("Accept NAV")).toBeTruthy();
  });

  it("does not propose a dismissed code again", async () => {
    ollama([["NAV", "TERM"], [], ["NAV", "TERM"], []]);
    show();
    await press("Suggest codes");
    fireEvent.click(await button("Dismiss TERM"));
    await press("Suggest again");
    await waitFor(() => expect(status()).toMatch(/^1 suggestion to review/));
    expect(screen.queryByRole("button", { name: "Accept TERM" })).toBeNull();
  });
});

describe("a run that does not finish", () => {
  it("keeps what it has and goes on from there", async () => {
    const sent = ollama([["NAV"], "down", ["TERM"]]);
    show();
    await press("Suggest codes");
    expect((await screen.findByRole("alert")).textContent).toMatch(/No reply from Ollama/);
    expect(status()).toMatch(/Stopped after 1 of 2 answers. 1 suggestion to review/);
    await press("Continue");
    await waitFor(() => expect(status()).toMatch(/^2 suggestions/));
    expect(sent).toHaveLength(3);
    expect(sent[2]).toContain("The word zone");
  });

  it("can be stopped and started again", async () => {
    ollama(["hang", ["NAV"], []]);
    show();
    await press("Suggest codes");
    await waitFor(() => expect(status()).toMatch(/Loading the model/));
    fireEvent.click(await button("Stop"));
    await press("Suggest codes");
    await button("Accept NAV");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("counts a reply it cannot read and an answer too long to send", async () => {
    const sent = ollama(["garbage"]);
    show({ list: [answers[0], { ...answers[1], answer: "x".repeat(4001) }] });
    await press("Suggest codes");
    await waitFor(() => expect(status()).toMatch(/Skipped 1 longer than 4,000 characters.*could not be read for 1/));
    expect(sent).toHaveLength(1);
  });

  it("sends no answer when the only models are in the cloud", async () => {
    const sent = ollama([["NAV"]], { models: [{ ...tags.models[0], remote_host: "https://ollama.com:443" }] });
    show();
    await press("Suggest codes");
    expect((await screen.findByRole("alert")).textContent).toContain("ollama pull ministral-3:8b");
    expect(sent).toEqual([]);
  });

  it("says so when a reply was made on another computer", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(JSON.stringify(url.endsWith("/api/tags") ? tags : { remote_host: "https://ollama.com:443" })),
    );
    show();
    await press("Suggest codes");
    expect((await screen.findByRole("alert")).textContent).toMatch(/one answer may have left/);
    // The port and the model can still be changed.
    expect(screen.getByLabelText("Port")).toBeTruthy();
  });
});
