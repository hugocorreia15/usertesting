import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { SessionInvitation } from "@/types";
import { ConsentTextChangedError } from "@/lib/consent-record";
import {
  acceptedAnswerRows,
  ScreeningCheckFailedError,
  ScreeningRefusedError,
  ScreeningSaveError,
  type ScreeningDraft,
} from "@/lib/screening";
import { setParticipantCodes } from "@/lib/supabase";
import { fakeTables, type FakeTables } from "./helpers/fake-tables";

/**
 * What joining through a link writes, and in which order. A link with screening
 * questions or a total of several people takes its place first (migration 071),
 * so that somebody turned away leaves nothing behind. Personal links and shared
 * links with neither join as they always have.
 */
type Reply = { data: unknown; error: { message: string } | null };

const holder = vi.hoisted(() => ({ fake: null as unknown as FakeTables }));
vi.mock("@/lib/supabase", () => ({
  setParticipantCodes: vi.fn(),
  supabase: new Proxy({}, { get: (_t, key: string) => (holder.fake.client as Record<string, unknown>)[key] }),
}));

import {
  screenInvitation,
  useCreateInvitation,
  useJoinSession,
  useScreenInvitation,
} from "../use-invitations";

const INVITATION = {
  id: "invitation-1",
  code: "abc12345",
  template_id: "template-1",
  user_id: "owner-1",
  evaluator_name: "The ticket app team",
  selected_task_ids: ["task-1"],
  collected_fields: ["name"],
  task_order_strategy: "fixed",
  is_active: true,
  max_responses: null,
  response_count: 0,
  created_at: "2026-05-03T10:00:00Z",
  expires_at: null,
  screening_field_ids: [],
} satisfies SessionInvitation;

/** The fields the participant fills in on the details form. */
const CUSTOM = [
  { field_id: "tf1", value: "Every week" },
  { field_id: "tf2", value: "Phone" },
];

/** What screen_invitation answers, in turn. */
let screenReplies: Reply[];
let rpc: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.mocked(setParticipantCodes).mockClear();
  holder.fake = fakeTables();
  holder.fake.tables = {
    templates: [{ id: "template-1", consent_text: null }],
    template_tasks: [{ id: "task-1", is_practice: false }],
    template_questions: [{ id: "question-1", template_id: "template-1", sort_order: 0 }],
  };
  screenReplies = [];
  rpc = vi.fn(async (name: string) => {
    holder.fake.log.push(`rpc ${name}`);
    if (name !== "screen_invitation") return { data: null, error: null };
    const reply = screenReplies.shift();
    if (!reply) throw new Error("screen_invitation was not expected");
    return reply;
  });
  (holder.fake.client as { rpc: unknown }).rpc = rpc;
});
afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

type Input = Parameters<ReturnType<typeof useJoinSession>["mutateAsync"]>[0];

function join(invitation: SessionInvitation, extra: Partial<Input> = {}) {
  const { result } = renderHook(() => useJoinSession(), { wrapper });
  return result.current.mutateAsync({
    invitation,
    participant: { name: "Participant four" },
    custom_field_values: CUSTOM,
    ...extra,
  });
}

const stored = (table: string) => holder.fake.tables[table] ?? [];
const fieldValues = () =>
  stored("participant_field_values").map((r) => ({ field_id: r.field_id, value: r.value }));
const inserted = () => holder.fake.log.filter((line) => line.startsWith("insert"));

/** Everything joining does on a link that does not take its place first. */
const OLD_PATH = [
  "select templates",
  "insert participants",
  "insert participant_field_values",
  "insert test_sessions",
  "select template_tasks",
  "insert task_results",
  "select template_questions",
  "insert interview_answers",
  "rpc consume_invitation",
];

describe("useJoinSession on a link that joins as before", () => {
  it.each([
    ["a shared link with no total", null],
    ["a personal link", 1],
  ])("%s writes in today's order and consumes the link last", async (_name, max) => {
    const session = await join({ ...INVITATION, max_responses: max });
    expect(holder.fake.log).toEqual(OLD_PATH);
    expect(rpc.mock.calls).toEqual([["consume_invitation", { invitation_code: "abc12345" }]]);
    expect(fieldValues()).toEqual(CUSTOM);
    expect(session).toMatchObject({ template_id: "template-1", status: "planned" });
  });
});

/** A link that asks one question before joining. */
const SCREENED = { ...INVITATION, screening_field_ids: ["tf1"] };
const ATTEMPT = "6f1c2a9e-3b7d-4c15-9a0e-1d2f3a4b5c6d";
const OTHER_ATTEMPT = "b2d4e6f8-1a3c-4e5f-8a9b-0c1d2e3f4a5b";
const PLACE = { attempt: ATTEMPT, answers: { tf1: "Every day" } };

const answer = (data: unknown): Reply => ({ data, error: null });
const screenArgs = () =>
  rpc.mock.calls.filter(([name]) => name === "screen_invitation").map(([, args]) => args);

const PLACE_FIRST = ["rpc screen_invitation", ...OLD_PATH.filter((l) => l !== "rpc consume_invitation")];

describe("useJoinSession on a link that takes its place first", () => {
  it("takes the place before writing anything", async () => {
    screenReplies = [answer("admitted")];
    await join(SCREENED, { place: PLACE });
    expect(holder.fake.log).toEqual(PLACE_FIRST);
    expect(screenArgs()).toEqual([
      { invitation_code: "abc12345", answers: { tf1: "Every day" }, attempt: ATTEMPT, take_place: true },
    ]);
  });

  it("sends the invitation's codes with requests only once admitted", async () => {
    screenReplies = [answer("group_full"), answer(null), answer("admitted")];
    await expect(join(SCREENED, { place: PLACE })).rejects.toBeInstanceOf(ScreeningRefusedError);
    await expect(join(SCREENED, { place: PLACE })).rejects.toBeInstanceOf(ScreeningCheckFailedError);
    expect(setParticipantCodes).not.toHaveBeenCalled();

    let calledBeforeTheAnswer: number | undefined;
    rpc.mockImplementationOnce(async () => {
      calledBeforeTheAnswer = vi.mocked(setParticipantCodes).mock.calls.length;
      return answer("admitted");
    });
    await join(SCREENED, { place: PLACE });
    expect(calledBeforeTheAnswer).toBe(0);
    expect(setParticipantCodes).toHaveBeenCalledOnce();
  });

  it("saves the screening answer as the field's value, once", async () => {
    screenReplies = [answer("admitted")];
    // The form still carries a value for the screened field.
    expect(CUSTOM).toContainEqual({ field_id: "tf1", value: "Every week" });
    await join(SCREENED, { place: PLACE });
    expect(fieldValues()).toEqual([
      { field_id: "tf2", value: "Phone" },
      { field_id: "tf1", value: "Every day" },
    ]);
  });

  it("saves the screening answer when the form has no other fields", async () => {
    screenReplies = [answer("admitted")];
    await join(SCREENED, { place: PLACE, custom_field_values: undefined });
    expect(fieldValues()).toEqual([{ field_id: "tf1", value: "Every day" }]);
  });

  it.each(["not_eligible", "group_full", "link_full", "closed"] as const)(
    "writes nothing when the answer is %s",
    async (outcome) => {
      screenReplies = [answer(outcome)];
      const error = await join(SCREENED, { place: PLACE }).catch((e) => e);
      expect(error).toBeInstanceOf(ScreeningRefusedError);
      expect(error.outcome).toBe(outcome);
      expect(holder.fake.log).toEqual(["rpc screen_invitation"]);
    },
  );

  it.each([
    ["no value", { data: null, error: null }],
    ["an unknown word", answer("maybe")],
    ["an error", { data: null, error: { message: "function does not exist" } }],
    // Whatever came with it, an error is not an admission.
    ["an error beside a value", { data: "admitted", error: { message: "timeout" } }],
  ])("writes nothing and fails as an unmade check, on %s", async (_name, reply) => {
    screenReplies = [reply];
    const error = await join(SCREENED, { place: PLACE }).catch((e) => e);
    expect(error).not.toBeInstanceOf(ScreeningRefusedError);
    // The page words the sentence itself; the technical reason is the cause.
    expect(error).toBeInstanceOf(ScreeningCheckFailedError);
    expect(error.cause).toBeTruthy();
    if (reply.error) expect(error.cause).toBe(reply.error);
    expect(holder.fake.log).toEqual(["rpc screen_invitation"]);
  });

  it("fails the same way when the request itself throws", async () => {
    const thrown = new TypeError("Failed to fetch");
    rpc.mockImplementationOnce(async (name: string) => {
      holder.fake.log.push(`rpc ${name}`);
      throw thrown;
    });
    const error = await join(SCREENED, { place: PLACE }).catch((e) => e);
    expect(error).toBeInstanceOf(ScreeningCheckFailedError);
    expect(error.cause).toBe(thrown);
    expect(holder.fake.log).toEqual(["rpc screen_invitation"]);
  });

  it("a link with only a total takes its place with no answers", async () => {
    screenReplies = [answer("admitted")];
    await join({ ...INVITATION, max_responses: 12 }, { place: { attempt: OTHER_ATTEMPT } });
    expect(holder.fake.log).toEqual(PLACE_FIRST);
    expect(screenArgs()).toEqual([
      { invitation_code: "abc12345", answers: {}, attempt: OTHER_ATTEMPT, take_place: true },
    ]);
    expect(fieldValues()).toEqual(CUSTOM);
  });

  it("a link with only a total that is full writes nothing", async () => {
    screenReplies = [answer("link_full")];
    await expect(
      join({ ...INVITATION, max_responses: 12 }, { place: { attempt: OTHER_ATTEMPT } }),
    ).rejects.toMatchObject({ outcome: "link_full" });
    expect(holder.fake.log).toEqual(["rpc screen_invitation"]);
  });

  it.each([
    ["no place", undefined],
    ["an empty attempt id", { attempt: "" }],
  ])("is refused before any request with %s", async (_name, place) => {
    const error = await join(SCREENED, { place }).catch((e) => e);
    expect(error).toBeInstanceOf(ScreeningCheckFailedError);
    expect(holder.fake.log).toEqual([]);
  });

  it("after a changed consent text, joins with the same attempt and writes once", async () => {
    screenReplies = [answer("admitted"), answer("admitted")];
    stored("templates")[0].consent_text = "Voluntary. Recorded.";

    await expect(
      join(SCREENED, { place: PLACE, consent_text_shown: "Voluntary." }),
    ).rejects.toBeInstanceOf(ConsentTextChangedError);
    expect(holder.fake.log).toEqual(["rpc screen_invitation", "select templates"]);

    await join(SCREENED, { place: PLACE, consent_text_shown: "Voluntary. Recorded." });
    expect(screenArgs().map((a) => a.attempt)).toEqual([ATTEMPT, ATTEMPT]);
    expect(stored("participants")).toHaveLength(1);
    expect(stored("test_sessions")).toHaveLength(1);
  });

  it("passes on a write that fails after the place was taken, and admits the retry", async () => {
    screenReplies = [answer("admitted"), answer("admitted")];
    holder.fake.failWrites.add("participants");

    await expect(join(SCREENED, { place: PLACE })).rejects.toEqual({
      message: "could not write participants",
    });
    expect(stored("participants")).toEqual([]);

    holder.fake.failWrites.clear();
    await join(SCREENED, { place: PLACE });
    expect(screenArgs().map((a) => a.attempt)).toEqual([ATTEMPT, ATTEMPT]);
    expect(stored("participants")).toHaveLength(1);
    expect(holder.fake.log).not.toContain("rpc consume_invitation");
  });

  it("stops at a session that cannot be written, and admits the retry", async () => {
    screenReplies = [answer("admitted"), answer("admitted")];
    holder.fake.failWrites.add("test_sessions");

    await expect(join(SCREENED, { place: PLACE })).rejects.toEqual({
      message: "could not write test_sessions",
    });
    expect(holder.fake.log).toEqual(
      PLACE_FIRST.slice(0, PLACE_FIRST.indexOf("insert test_sessions") + 1),
    );

    holder.fake.failWrites.clear();
    await join(SCREENED, { place: PLACE });
    expect(screenArgs().map((a) => a.attempt)).toEqual([ATTEMPT, ATTEMPT]);
    expect(stored("test_sessions")).toHaveLength(1);
    expect(holder.fake.log).not.toContain("rpc consume_invitation");
  });
});

describe("asking before joining", () => {
  it("asks without taking a place and invalidates nothing", async () => {
    screenReplies = [answer("group_full")];
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useScreenInvitation(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });

    // A refusal is an answer here, not a failure.
    await expect(
      result.current.mutateAsync({ code: "abc12345", answers: PLACE.answers, attempt: ATTEMPT }),
    ).resolves.toBe("group_full");
    expect(screenArgs()).toEqual([
      { invitation_code: "abc12345", answers: { tf1: "Every day" }, attempt: ATTEMPT, take_place: false },
    ]);
    expect(invalidate).not.toHaveBeenCalled();
    expect(holder.fake.log).toEqual(["rpc screen_invitation"]);
  });

  it("fails as an unmade check when there is no answer", async () => {
    screenReplies = [answer(null)];
    await expect(
      screenInvitation({ code: "abc12345", answers: {}, attempt: ATTEMPT, takePlace: false }),
    ).rejects.toBeInstanceOf(ScreeningCheckFailedError);
  });
});

describe("useCreateInvitation", () => {
  const field = (id: string, sort_order: number) => ({
    id,
    template_id: "template-1",
    label: id === "tf1" ? "How often they take the bus" : "Phone",
    field_type: "select" as const,
    options: id === "tf1" ? ["Every day", "Every week", "Hardly ever"] : ["Android", "iPhone"],
    sort_order,
    rating_min: null,
    rating_max: null,
    created_at: "2026-01-01T00:00:00Z",
  });
  const FIELDS = [field("tf1", 0), field("tf2", 1)];
  const SCREENING: ScreeningDraft = [
    { fieldId: "tf1", accepted: { "Hardly ever": 3, "Every day": null } },
  ];
  beforeEach(() => {
    holder.fake.tables.template_participant_fields = FIELDS.map((f) => ({ ...f }));
  });

  function create(screening?: ScreeningDraft, max_responses: number | undefined = 12) {
    const { result } = renderHook(() => useCreateInvitation(), { wrapper });
    return result.current.mutateAsync({
      template_id: "template-1",
      evaluator_name: "The ticket app team",
      selected_task_ids: ["task-1"],
      collected_fields: ["name"],
      max_responses,
      screening,
    });
  }
  const accepted = () =>
    stored("invitation_accepted_answers").map(({ invitation_id, field_id, answer, cap }) => ({
      invitation_id,
      field_id,
      answer,
      cap,
    }));
  /** Makes every write of the link fail from the moment its answers are written. */
  function failTheDeleteToo() {
    const client = holder.fake.client as { from: (table: string) => unknown };
    const from = client.from;
    client.from = (table) => {
      if (table === "invitation_accepted_answers") holder.fake.failWrites.add("session_invitations");
      return from(table);
    };
    holder.fake.failWrites.add("invitation_accepted_answers");
  }

  it("saves the questions with the link and the accepted answers after it", async () => {
    const invitation = await create(SCREENING);
    expect(stored("session_invitations")).toHaveLength(1);
    expect(stored("session_invitations")[0]).toMatchObject({
      screening_field_ids: ["tf1"],
      max_responses: 12,
    });
    expect(accepted()).toEqual(acceptedAnswerRows(SCREENING, FIELDS, invitation.id));
    expect(accepted()).toHaveLength(2);
    expect(holder.fake.log).toEqual([
      "select template_participant_fields",
      "insert session_invitations",
      "insert invitation_accepted_answers",
    ]);
  });

  it("asks the questions in the template's order", async () => {
    await create([{ fieldId: "tf2", accepted: { iPhone: null } }, ...SCREENING]);
    expect(stored("session_invitations")[0].screening_field_ids).toEqual(["tf1", "tf2"]);
  });

  it.each([
    ["no screening", undefined],
    ["no questions", [] as ScreeningDraft],
  ])("writes only the link, as before, with %s", async (_name, screening) => {
    await create(screening);
    expect(holder.fake.log).toEqual(["insert session_invitations"]);
    expect(stored("session_invitations")[0]).not.toHaveProperty("screening_field_ids");
  });

  it("writes nothing when the template no longer fits the questions", async () => {
    stored("template_participant_fields")[0].options = ["Often", "Rarely"];
    await expect(create(SCREENING)).rejects.toBeInstanceOf(ScreeningSaveError);
    expect(holder.fake.log).toEqual(["select template_participant_fields"]);
  });

  it("writes nothing when one of the accepted answers was renamed, and reads the template again", async () => {
    stored("template_participant_fields")[0].options = ["Every day", "Every week", "Rarely"];
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useCreateInvitation(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });
    const error = await result.current
      .mutateAsync({
        template_id: "template-1",
        evaluator_name: "The ticket app team",
        selected_task_ids: ["task-1"],
        collected_fields: ["name"],
        screening: SCREENING,
      })
      .catch((e) => e);
    expect(error).toBeInstanceOf(ScreeningSaveError);
    expect(error.message).toContain("“Hardly ever” is no longer an answer");
    expect(holder.fake.log).toEqual(["select template_participant_fields"]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["templates", "template-1"] });
  });

  it.each([
    ["no questions", [] as ScreeningDraft],
    ["questions", SCREENING],
  ])("refuses a shared link for one person, with %s", async (_name, screening) => {
    await expect(create(screening, 1)).rejects.toThrow("For one person, use a personal link.");
    expect(holder.fake.log).toEqual([]);
  });

  it("makes a personal link for one person as before", async () => {
    await create(undefined, 1);
    expect(holder.fake.log).toEqual(["insert session_invitations"]);
    expect(stored("session_invitations")[0].max_responses).toBe(1);
  });

  it("writes nothing when the fields cannot be read", async () => {
    holder.fake.failReads.add("template_participant_fields");
    await expect(create(SCREENING)).rejects.toBeTruthy();
    expect(holder.fake.log).toEqual(["select template_participant_fields"]);
  });

  it("deletes the link when the accepted answers cannot be saved", async () => {
    holder.fake.failWrites.add("invitation_accepted_answers");
    const error = await create(SCREENING).catch((e) => e);
    expect(error).toBeInstanceOf(ScreeningSaveError);
    expect(error.message).toContain("no link was created");
    expect(stored("session_invitations")).toEqual([]);
    expect(holder.fake.log[holder.fake.log.length - 1]).toBe("delete session_invitations");
  });

  it("says so when the link cannot be deleted either", async () => {
    failTheDeleteToo();
    const error = await create(SCREENING).catch((e) => e);
    expect(error).toBeInstanceOf(ScreeningSaveError);
    expect(error.message).toContain("turns everyone away");
    expect(stored("session_invitations")).toHaveLength(1);
  });
});
