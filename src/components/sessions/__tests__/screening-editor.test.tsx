import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import type { ScreeningDraft } from "@/lib/screening";
import type { TemplateParticipantField } from "@/types/database";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, children }: { to: string; hash?: string; children: ReactNode }) => (
    <a href={hash ? `${to}#${hash}` : to}>{children}</a>
  ),
}));

import { ScreeningEditor } from "../screening-editor";

const field = (
  id: string,
  label: string,
  field_type: TemplateParticipantField["field_type"],
  options: string[] | null,
  sort_order: number,
): TemplateParticipantField => ({
  id,
  template_id: "t1",
  label,
  field_type,
  options,
  sort_order,
  rating_min: null,
  rating_max: null,
  created_at: "2026-01-01T00:00:00Z",
});

const BUS = "How often they take the bus";
const FIELDS = [
  field("tf1", BUS, "select", ["Every day", "Every week", "Hardly ever"], 0),
  field("tf2", "Phone", "select", ["Android"], 1),
  field("tf3", "Has a transit card", "text", null, 2),
  field("tf4", "Takes", "multiple_choice", ["Bus", "Metro"], 3),
];
const ACCEPT_ONE = `Accept at least one answer to “${BUS}”, or stop asking it.`;
const LIMIT_ERROR = "A limit must be a whole number of 1 or more.";

const onChange = vi.fn<(next: ScreeningDraft) => void>();
beforeEach(() => onChange.mockReset());
afterEach(cleanup);

function Harness({ fields, initial }: { fields: TemplateParticipantField[]; initial: ScreeningDraft }) {
  const [value, setValue] = useState(initial);
  return (
    <ScreeningEditor
      fields={fields}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}
const show = (fields = FIELDS, initial: ScreeningDraft = []) =>
  render(<Harness fields={fields} initial={initial} />);

const ask = () => fireEvent.click(screen.getByRole("checkbox", { name: "Ask before joining" }));
const accept = (answer: string) =>
  fireEvent.click(screen.getByRole("checkbox", { name: `Accept ${answer}` }));
const limit = (answer: string) =>
  screen.getByRole("spinbutton", { name: `Limit for ${answer}` }) as HTMLInputElement;
const type = (answer: string, text: string) =>
  fireEvent.input(limit(answer), { target: { value: text } });
const last = () => onChange.mock.lastCall?.[0];

describe("ScreeningEditor", () => {
  it("offers only the Single Choice fields with something to choose between", () => {
    show();
    expect(screen.getByRole("group", { name: BUS })).toBeTruthy();
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.queryByText("Phone")).toBeNull();
    expect(screen.queryByText("Has a transit card")).toBeNull();
  });

  it("says what it is and links to the help", () => {
    show();
    expect(screen.getByRole("heading", { name: "Screening questions" })).toBeTruthy();
    expect(screen.getByText(/Ask some of this template's Single Choice participant fields/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How screening works" }).getAttribute("href")).toBe(
      "/help#screening",
    );
  });

  it("asks a question, and says that an answer must be accepted", () => {
    show();
    expect(screen.queryByRole("checkbox", { name: "Accept Every day" })).toBeNull();
    ask();
    expect(last()).toEqual([{ fieldId: "tf1", accepted: {} }]);
    const error = screen.getByText(ACCEPT_ONE);
    expect(screen.getByRole("group", { name: BUS }).getAttribute("aria-describedby")).toBe(error.id);
  });

  it("accepts an answer with a limit", () => {
    show();
    ask();
    expect(limit("Hardly ever").disabled).toBe(true);
    accept("Hardly ever");
    expect(limit("Hardly ever").placeholder).toBe("No limit");
    expect(last()).toEqual([{ fieldId: "tf1", accepted: { "Hardly ever": null } }]);
    type("Hardly ever", "3");
    expect(last()).toEqual([{ fieldId: "tf1", accepted: { "Hardly ever": 3 } }]);
    expect(screen.queryByText(ACCEPT_ONE)).toBeNull();
    type("Hardly ever", "");
    expect(last()).toEqual([{ fieldId: "tf1", accepted: { "Hardly ever": null } }]);
  });

  it.each([
    ["0", LIMIT_ERROR],
    ["000", LIMIT_ERROR],
    ["-2", LIMIT_ERROR],
    ["1.5", LIMIT_ERROR],
    ["3000000000", "That limit is too large."],
  ])("refuses %s as a limit, on the box it was typed in", (text, message) => {
    show();
    ask();
    accept("Every day");
    accept("Hardly ever");
    type("Hardly ever", text);
    const error = screen.getByText(message);
    expect(limit("Hardly ever").getAttribute("aria-invalid")).toBe("true");
    expect(limit("Hardly ever").getAttribute("aria-describedby")).toBe(error.id);
    expect(limit("Every day").getAttribute("aria-invalid")).toBeNull();
    // What was typed stays, to be corrected.
    expect(limit("Hardly ever").value).toBe(text);
  });

  it("does not read text the browser cannot parse as no limit", () => {
    show();
    ask();
    accept("Every day");
    const box = limit("Every day");
    Object.defineProperty(box, "validity", { value: { badInput: true } });
    // A number box reports "" for text such as "1e".
    fireEvent.input(box, { target: { value: "" } });
    expect(last()).toEqual([{ fieldId: "tf1", accepted: { "Every day": 0 } }]);
    expect(screen.getByText(LIMIT_ERROR)).toBeTruthy();
  });

  it("forgets the limit of an answer no longer accepted", () => {
    show();
    ask();
    accept("Every day");
    type("Every day", "4");
    accept("Every day");
    expect(last()).toEqual([{ fieldId: "tf1", accepted: {} }]);
    expect(limit("Every day").value).toBe("");
    accept("Every day");
    expect(limit("Every day").value).toBe("");
  });

  it("stops asking a question", () => {
    show();
    ask();
    ask();
    expect(last()).toEqual([]);
    expect(screen.queryByText(ACCEPT_ONE)).toBeNull();
  });

  it("notes a question that turns nobody away", () => {
    show();
    ask();
    for (const answer of ["Every day", "Every week", "Hardly ever"]) accept(answer);
    expect(screen.getByText(/so it only records the answer\./)).toBeTruthy();
  });

  it("leaves out an empty option and shows a repeated one once", () => {
    show([field("tf5", "Ticket", "select", ["Paper", "", "Phone", "Paper"], 0)]);
    ask();
    expect(
      screen.getAllByRole("checkbox", { name: /^Accept / }).map((c) => c.getAttribute("aria-label")),
    ).toEqual(["Accept Paper", "Accept Phone"]);
  });

  it("keeps the questions apart when they share an answer", () => {
    show([
      field("a", "Has a car", "select", ["Yes", "No"], 0),
      field("b", "Has a bike", "select", ["Yes", "No"], 1),
    ]);
    const car = within(screen.getByRole("group", { name: "Has a car" }));
    const bike = within(screen.getByRole("group", { name: "Has a bike" }));
    fireEvent.click(car.getByRole("checkbox", { name: "Ask before joining" }));
    fireEvent.click(bike.getByRole("checkbox", { name: "Ask before joining" }));
    fireEvent.click(bike.getByRole("checkbox", { name: "Accept No" }));
    expect(last()).toEqual([
      { fieldId: "a", accepted: {} },
      { fieldId: "b", accepted: { No: null } },
    ]);
  });

  it("lets a question the template no longer offers be dropped", () => {
    show(FIELDS, [{ fieldId: "gone", accepted: { Yes: null } }]);
    expect(
      screen.getByText("A question you chose is no longer in this template. Stop asking it."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop asking" }));
    expect(last()).toEqual([]);
  });

  it("names an accepted answer that is gone, and lets it be removed", () => {
    show(FIELDS, [{ fieldId: "tf1", accepted: { "Every day": null, Never: 3 } }]);
    const error = screen.getByText(`“Never” is no longer an answer to “${BUS}”.`);
    expect(screen.getByRole("group", { name: BUS }).getAttribute("aria-describedby")).toBe(error.id);
    fireEvent.click(screen.getByRole("button", { name: "Remove “Never”" }));
    expect(last()).toEqual([{ fieldId: "tf1", accepted: { "Every day": null } }]);
    expect(screen.queryByText(/is no longer an answer/)).toBeNull();
  });

  it("says where to add a field when there is none to ask", () => {
    show(FIELDS.slice(1));
    expect(
      screen.getByText(
        "This template has no Single Choice participant fields. Add one in the template's Edit tab, under Participant Fields, to screen with it.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
