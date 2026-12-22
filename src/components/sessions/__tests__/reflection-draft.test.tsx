import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SessionReflection } from "@/types";

/**
 * The reflection form with its real hooks over an in-memory table, so that a
 * save can be held in flight and the refetch that follows it is the real one.
 * The study is the invented transit ticket app.
 */
type Outcome = { error: { message: string } | null };

const db = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  version: 0,
  /** Writes and submissions not yet answered, oldest first. */
  waiting: [] as ((fail?: string) => void)[],
  submitted: null as Record<string, unknown> | null,
  write(values: Record<string, unknown>) {
    db.version += 1;
    db.row = {
      id: "r1",
      session_id: "s1",
      user_id: "u1",
      submitted_at: null,
      ...db.row,
      ...values,
      updated_at: `2026-03-02T10:00:${String(db.version).padStart(2, "0")}Z`,
    };
  },
  /**
   * A write or submission, answered when the test says so. "lost" is one the
   * database carried out and whose answer never arrived.
   */
  held(run: () => string | void) {
    return new Promise<Outcome>((resolve) => {
      db.waiting.push((fail) => {
        const refused = !fail || fail === "lost" ? run() : undefined;
        const message = fail ?? refused;
        resolve({ error: message ? { message } : null });
      });
    });
  },
  /** What the table refuses, as 053 does. */
  insert(values: Record<string, unknown>) {
    if (db.row) return "duplicate key value violates unique constraint";
    db.write(values);
  },
  update(values: Record<string, unknown>) {
    if (db.row?.submitted_at) return "this reflection was submitted and is frozen";
    db.write(values);
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: db.row ? [{ ...db.row }] : [], error: null }),
        }),
      }),
      insert: (values: Record<string, unknown>) => db.held(() => db.insert(values)),
      update: (values: Record<string, unknown>) => ({
        eq: () => db.held(() => db.update(values)),
      }),
    }),
    rpc: () =>
      db.held(() => {
        db.submitted = { ...db.row };
        db.write({ submitted_at: "2026-03-02T11:00:00Z" });
      }),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/help/help-button", () => ({ HelpButton: () => null }));

import { ReflectionCard } from "../reflection-card";
import { useSessionReflections } from "@/hooks/use-reflections";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const SURPRISED = "What happened that you did not expect?";
const CHANGE = "What would you change in the protocol before the next session?";
const LED = "What did you say or do that may have led the participant?";

const STORED = {
  surprised: "Buying a ticket took three tries.",
  protocol_change: "Say which zone the ticket is for.",
  may_have_led: "I pointed at the map once.",
};

function Card() {
  const { data } = useSessionReflections("s1");
  if (!data) return null;
  return (
    <ReflectionCard
      sessionId="s1"
      sessionOwnerId="u1"
      inOrganization
      standing={{ tookPart: true, mine: (data[0] as SessionReflection) ?? null, others: [], owed: !data[0]?.submitted_at }}
      taskResults={[]}
      observerNotes={[]}
    />
  );
}

let client: QueryClient;
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

async function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Card />
    </QueryClientProvider>,
  );
  await screen.findByLabelText(SURPRISED);
}

const field = (label: string) => screen.getByLabelText(label) as HTMLTextAreaElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = async (name: string) => {
  fireEvent.click(button(name));
  await settle();
};
async function answer(fail?: string) {
  await act(async () => db.waiting.shift()!(fail));
  await settle();
}
/** Another tab, or a colleague's machine, wrote the draft; this page refetches. */
async function refetch(values: Record<string, unknown>) {
  db.write(values);
  await act(() => client.refetchQueries());
  await settle();
}

beforeEach(() => {
  cleanup();
  db.row = null;
  db.version = 0;
  db.waiting = [];
  db.submitted = null;
  onlineManager.setOnline(true);
});

describe("saving a reflection draft", () => {
  it("keeps text typed while the save is on its way, still unsaved", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    type(SURPRISED, "Buying a ticket took four tries. The zone list confused them.");
    await answer();

    expect(field(SURPRISED).value).toBe("Buying a ticket took four tries. The zone list confused them.");
    expect(button("Save draft").disabled).toBe(false);
  });

  it("keeps it on the first save too, when there was no draft before", async () => {
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    type(CHANGE, "Name the zone in the task.");
    await answer();

    expect(field(SURPRISED).value).toBe("Buying a ticket took four tries.");
    expect(field(CHANGE).value).toBe("Name the zone in the task.");
    expect(button("Save draft").disabled).toBe(false);
  });

  it("keeps an edit that goes back to the earlier text while the save is on its way", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    type(SURPRISED, STORED.surprised);
    await answer();

    expect(field(SURPRISED).value).toBe(STORED.surprised);
    expect(button("Save draft").disabled).toBe(false);
  });

  it("takes a newer stored draft only in the fields with no unsaved edit", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Still being typed here.");
    await refetch({ surprised: "Written in another tab.", may_have_led: "Nothing that I noticed." });

    expect(field(SURPRISED).value).toBe("Still being typed here.");
    expect(field(LED).value).toBe("Nothing that I noticed.");
  });

  it("keeps the typed text when a newer draft arrives during a save that then fails", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    await refetch({ surprised: "Written in another tab." });
    await answer("Offline");

    expect(field(SURPRISED).value).toBe("Buying a ticket took four tries.");
    expect(button("Save draft").disabled).toBe(false);
  });

  it("stores with the second save what was typed during the first", async () => {
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    type(CHANGE, "Name the zone in the task.");
    await answer();
    await click("Save draft");
    await answer();

    expect(db.row).toMatchObject({
      id: "r1",
      surprised: "Buying a ticket took four tries.",
      protocol_change: "Name the zone in the task.",
    });
    expect(button("Save draft").disabled).toBe(true);
  });

  it("still counts the edit as unsaved after a save that failed", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    await answer("Offline");
    await refetch({ surprised: "Written in another tab." });

    expect(field(SURPRISED).value).toBe("Buying a ticket took four tries.");
  });
});

describe("submitting a reflection", () => {
  const submit = async () => {
    await click("Submit reflection");
    await click("Submit");
  };

  it("locks the fields until what is on screen has been saved and submitted", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await submit();

    expect(field(SURPRISED).readOnly).toBe(true);
    await answer(); // the draft
    expect(field(SURPRISED).readOnly).toBe(true);
    expect(button("Save draft").disabled).toBe(true);
    expect(button("Submit reflection").disabled).toBe(true);
    await answer(); // the submission

    expect(db.submitted).toMatchObject({ ...STORED, surprised: "Buying a ticket took four tries." });
  });

  it("gives the fields back when the draft cannot be saved", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await submit();
    await answer("Offline");

    expect(field(SURPRISED).readOnly).toBe(false);
    expect(field(SURPRISED).value).toBe("Buying a ticket took four tries.");
    expect(db.waiting).toHaveLength(0);
  });

  it("gives the fields back when the submission fails", async () => {
    db.write(STORED);
    await open();
    await submit();
    await answer(); // the draft
    expect(field(SURPRISED).readOnly).toBe(true);
    await answer("Offline");

    expect(field(SURPRISED).readOnly).toBe(false);
  });

  it("shows and says that the fields are locked, and stops once they are not", async () => {
    db.write(STORED);
    await open();
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    await submit();

    expect(status.textContent).toBe("Submitting your reflection. The fields are locked until it is done.");
    expect(field(SURPRISED).className.split(" ")).toContain("opacity-60");
    await answer("Offline");

    expect(status.textContent).toBe("");
    expect(field(SURPRISED).className.split(" ")).not.toContain("opacity-60");
  });

  // By default a mutation started offline is paused, with no answer either way.
  it("tries at once when the browser is offline, so a failure unlocks the fields", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    onlineManager.setOnline(false);
    await submit();

    expect(db.waiting).toHaveLength(1);
    await answer("Failed to fetch");
    expect(field(SURPRISED).readOnly).toBe(false);
  });

  it("leaves the fields open during a plain Save draft", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");

    expect(field(SURPRISED).readOnly).toBe(false);
  });
});

const OTHER = "Written in another tab, at some length.";
const SUBMITTED_ELSEWHERE = "This reflection was already submitted, so the text below was not saved.";

const submitHere = async () => {
  await click("Submit reflection");
  await click("Submit");
};

describe("a reflection and what happens elsewhere", () => {
  it("submits what is on screen, also when the form does not look changed", async () => {
    db.write(STORED);
    await open();
    db.write({ surprised: OTHER }); // stored by another tab, not read here yet
    await submitHere();
    await answer();
    await answer();

    expect(db.submitted).toMatchObject(STORED);
  });

  it("updates the draft after a first save whose answer was lost", async () => {
    await open();
    type(SURPRISED, "Buying a ticket took four tries.");
    await click("Save draft");
    type(CHANGE, "Name the zone in the task.");
    await answer("lost");

    expect(field(CHANGE).value).toBe("Name the zone in the task.");
    await click("Save draft");
    await answer();

    expect(db.row).toMatchObject({ protocol_change: "Name the zone in the task." });
    expect(button("Save draft").disabled).toBe(true);
  });

  it("shows a reflection as submitted when the answer to the submission was lost", async () => {
    db.write(STORED);
    await open();
    await submitHere();
    await answer();
    await answer("lost");

    expect(screen.getByText(/^You, submitted/)).toBeTruthy();
    expect(screen.queryByText(SUBMITTED_ELSEWHERE)).toBeNull();
  });

  it("does not fill the fields with a newer stored version while submitting", async () => {
    db.write(STORED);
    await open();
    await submitHere();
    await refetch({ surprised: OTHER });
    expect(field(SURPRISED).value).toBe(STORED.surprised);
    await answer(); // the draft
    await refetch({ surprised: OTHER });

    expect(field(SURPRISED).value).toBe(STORED.surprised);
  });

  it("keeps unsaved text in view when another tab submitted", async () => {
    db.write(STORED);
    await open();
    type(SURPRISED, "Typed here and never saved.");
    await refetch({ surprised: OTHER, submitted_at: "2026-03-02T11:00:00Z" });

    expect(screen.getByText(SUBMITTED_ELSEWHERE)).toBeTruthy();
    expect(field(SURPRISED).value).toBe("Typed here and never saved.");
    expect(field(SURPRISED).readOnly).toBe(true);
    // Only what differs from what was submitted.
    expect(screen.queryByLabelText(CHANGE)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.getByText(OTHER)).toBeTruthy();
  });

  it("keeps it when the save is refused because of that", async () => {
    await open();
    type(SURPRISED, "Typed here and never saved.");
    await click("Save draft");
    db.write({ ...STORED, submitted_at: "2026-03-02T11:00:00Z" });
    await answer();

    expect(screen.getByText(SUBMITTED_ELSEWHERE)).toBeTruthy();
    expect(field(SURPRISED).value).toBe("Typed here and never saved.");
  });

  it("says nothing of it when this tab had nothing unsaved", async () => {
    db.write(STORED);
    await open();
    await refetch({ surprised: OTHER, submitted_at: "2026-03-02T11:00:00Z" });

    expect(screen.queryByText(SUBMITTED_ELSEWHERE)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
