import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { LangProvider } from "@/lib/i18n";
import type { TemplateParticipantField } from "@/types/database";
import { ScreeningOutcomeCard, ScreeningStep } from "../screening-step";

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => localStorage.setItem("avalux-lang", "en"));
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const question = (id: string, label: string): TemplateParticipantField => ({
  id,
  template_id: "template-1",
  label,
  field_type: "select",
  options: ["Every day", "Hardly ever"],
  rating_min: null,
  rating_max: null,
  sort_order: 0,
  created_at: "2026-05-03T10:00:00Z",
});

const QUESTIONS = [
  question("tf1", "How often do you travel by tram?"),
  question("tf2", "Do you buy tickets on your phone?"),
];

const inLang = (node: ReactNode) => <LangProvider>{node}</LangProvider>;

function Harness({ onContinue = () => {}, checking = false, initial = {} }) {
  const [answers, setAnswers] = useState<Record<string, string>>(initial);
  return (
    <ScreeningStep
      questions={QUESTIONS}
      answers={answers}
      onAnswersChange={setAnswers}
      onContinue={onContinue}
      checking={checking}
    />
  );
}

async function pick(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

describe("ScreeningStep", () => {
  it.each([
    [
      "en",
      "A few questions first",
      "These help us find the right people for this study. If you can't take part, nothing you answer here is kept.",
    ],
    [
      "pt",
      "Primeiro, algumas perguntas",
      "Ajudam-nos a encontrar as pessoas certas para este estudo. Se não puder participar, nada do que responder aqui fica guardado.",
    ],
  ])("shows the title, the hint and every question as written (%s)", (lang, title, hint) => {
    localStorage.setItem("avalux-lang", lang);
    render(inLang(<Harness />));
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    for (const q of QUESTIONS) expect(screen.getByText(q.label)).toBeTruthy();
  });

  it("continues only once every question has an answer", async () => {
    const onContinue = vi.fn();
    render(inLang(<Harness onContinue={onContinue} />));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Continue" });
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Answer every question to continue.")).toBeTruthy();

    await pick(QUESTIONS[0].label, "Every day");
    expect(button.disabled).toBe(true);
    await pick(QUESTIONS[1].label, "Hardly ever");

    expect(button.disabled).toBe(false);
    expect(screen.queryByText("Answer every question to continue.")).toBeNull();
    fireEvent.click(button);
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("does not count an answer the question no longer offers", () => {
    render(inLang(<Harness initial={{ tf1: "Every day", tf2: "Twice a week" }} />));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Continue" }).disabled).toBe(true);
  });

  it("says it is checking, and holds the button and the answers", () => {
    render(inLang(<Harness checking initial={{ tf1: "Every day", tf2: "Every day" }} />));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Checking..." }).disabled).toBe(true);
    for (const box of screen.getAllByRole("combobox")) expect(box.matches(":disabled")).toBe(true);
  });
});

it("renders a question that still has an empty option, without offering it", async () => {
  render(
    inLang(
      <ScreeningStep
        questions={[{ ...QUESTIONS[0], options: ["", "Every day"] }]}
        answers={{}}
        onAnswersChange={() => {}}
        onContinue={() => {}}
        checking={false}
      />,
    ),
  );
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Every day"]);
});

const OPTION = "Hardly ever";

function outcome(props: Parameters<typeof ScreeningOutcomeCard>[0]) {
  const view = render(inLang(<ScreeningOutcomeCard {...props} />));
  // A refusal never says which answer it was about.
  expect(view.container.textContent).not.toContain(OPTION);
  return view.container.textContent ?? "";
}

const NOTHING_KEPT = "Nothing you entered has been kept.";

describe("ScreeningOutcomeCard", () => {
  it("thanks somebody who is not eligible and says nothing was kept", () => {
    const text = outcome({ outcome: "not_eligible", afterAnswers: true });
    expect(screen.getByRole("heading", { name: "Thank you for your interest" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "This study is looking for people with a different profile, so you can't take part this time.",
    );
    expect(text).toContain(NOTHING_KEPT);
    expect(text).toContain("You can close this page.");
  });

  it("says when enough people answered the same way", () => {
    expect(outcome({ outcome: "group_full", afterAnswers: true })).toContain(
      "We already have enough people who answered as you did, so you can't take part this time.",
    );
  });

  it.each(["link_full", "full"] as const)("says the study is full (%s)", (which) => {
    const text = outcome({ outcome: which, afterAnswers: true });
    expect(screen.getByRole("heading", { name: "This study is full" })).toBeTruthy();
    expect(text).toContain("It already has everyone it needs.");
    expect(text).toContain(NOTHING_KEPT);
  });

  it("does not speak of what was entered when nothing was", () => {
    expect(outcome({ outcome: "full", afterAnswers: false })).not.toContain(NOTHING_KEPT);
  });

  it("shows a closed link as an invalid one", () => {
    outcome({ outcome: "closed", afterAnswers: false });
    expect(screen.getByRole("heading", { name: "Invalid or expired link" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Please contact the evaluator for a new one.");
  });

  it("speaks Portuguese", () => {
    localStorage.setItem("avalux-lang", "pt");
    const text = outcome({ outcome: "not_eligible", afterAnswers: true });
    expect(screen.getByRole("heading", { name: "Agradecemos o seu interesse" })).toBeTruthy();
    expect(text).toContain("Nada do que introduziu ficou guardado.");
    expect(text).toContain("Pode fechar esta página.");
  });
});
