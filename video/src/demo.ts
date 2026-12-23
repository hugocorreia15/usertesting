/**
 * The names, titles and sentences of a study that the drawn parts of the videos
 * show. They come from the invented studies in `../../scripts/help-screenshots/`,
 * or are invented here, and `src/lib/__tests__/walkthrough-demo.test.ts` in the
 * app holds them to it.
 */

type DemoTask = {
  title: string;
  optimal: string;
  actions: number;
  group?: string;
  practice?: boolean;
};

export const DEMO: {
  errorTypes: readonly { code: string; label: string }[];
  liveTask: { n: number; of: number; title: string; body: string; optimalSeconds: number; actions: number };
  timelineTask: { n: number; title: string; seconds: number; errors: readonly number[]; hesitations: readonly number[] };
  /** Average seconds on each task of the completed sessions. */
  taskTimes: readonly number[];
  sus: { score: number; margin: number };
  templateCard: { title: string; tasks: DemoTask[] };
  org: { name: string; groups: { name: string; students: number; projects: string[] }[] };
  classTeams: readonly [string, string, string];
  consentPurpose: string;
  consentClauses: readonly { label: string; sentence: string }[];
  /** Some of the notes on the session: one would contradict what `synthesis` says was not observed. */
  observerNotes: readonly { task: number; text: string }[];
  findings: readonly { who: string; text: string }[];
  mergedProblem: string;
  /** What the evaluators of that inspection found. `anyTwo` is a percentage. */
  inspection: { evaluators: number; findings: number; problems: number; anyTwo: number };
  synthesis: { hit: readonly [string, string]; notObserved: string; onlyTesting: string };
  suggestions: readonly [string, string];
} = {
  errorTypes: [
    { code: "WB", label: "Wrong button" },
    { code: "NAV", label: "Lost in navigation" },
    { code: "MIS", label: "Misread a label" },
    { code: "PAY", label: "Payment step repeated" },
  ],
  liveTask: {
    n: 3,
    of: 5,
    title: "Read the next departures",
    body: "Say how many minutes each line takes to leave from City Hall.",
    optimalSeconds: 40,
    actions: 4,
  },
  timelineTask: { n: 2, title: "Add a monthly pass", seconds: 131.6, errors: [40, 88], hesitations: [52, 101] },
  taskTimes: [81, 135, 50, 15, 99],
  sus: { score: 71, margin: 24.5 },
  templateCard: {
    title: "Transit ticket app",
    tasks: [
      { title: "Warm-up: find your nearest stop", optimal: "30s", actions: 2, practice: true },
      { title: "Buy a single ticket to the airport", optimal: "60s", actions: 6, group: "Tickets" },
      { title: "Add a monthly pass", optimal: "75s", actions: 8, group: "Tickets" },
      { title: "Read the next departures", optimal: "40s", actions: 4, group: "On the way" },
    ],
  },
  org: {
    name: "HCI 2026 · Class A",
    groups: [
      { name: "Team Aurora", students: 2, projects: ["Campus library kiosk"] },
      { name: "Team Delta", students: 2, projects: ["SmartHome thermostat app"] },
    ],
  },
  classTeams: ["Team Aurora", "Team Boreal", "Team Cirrus"],
  consentPurpose: "This study records how you use a thermostat app.",
  consentClauses: [
    { label: "Taking part is voluntary", sentence: "Taking part is voluntary." },
    {
      label: "They may stop at any time",
      sentence:
        "You may stop at any time, without giving a reason, and nothing you have done so far will be used.",
    },
    {
      label: "We are testing the system, not them",
      sentence:
        "We are testing the system, not you. There are no wrong answers, and any difficulty you have is useful to us.",
    },
    {
      label: "Results are reported without names",
      sentence:
        "Results are reported without your name, and nothing that identifies you appears in any report.",
    },
  ],
  observerNotes: [
    { task: 2, text: "Stalled on the schedule screen for a minute; Bruno pointed at the Save icon." },
    { task: 3, text: "Said away mode was easy, but only half turned it on." },
  ],
  findings: [
    { who: "Bruno", text: "Saving a schedule gives no confirmation" },
    { who: "Carla", text: "Can't tell whether the schedule was saved" },
    { who: "Diogo", text: "No success message on save" },
    { who: "Eva", text: "Save has no visible result" },
  ],
  mergedProblem: "No feedback after saving a schedule",
  inspection: { evaluators: 4, findings: 16, problems: 9, anyTwo: 27 },
  synthesis: {
    hit: ["No feedback after saving a schedule", "A deleted schedule cannot be restored"],
    notObserved: "Temperature unit is not shown",
    onlyTesting: "Nobody noticed the schedule could be copied to other days",
  },
  suggestions: [
    "The away temperature reads as the current temperature",
    "Nobody expects the schedule to need saving on each day",
  ],
};
