/**
 * The names the drawn parts of the videos use. All of them come from the
 * invented studies in `../../scripts/help-screenshots/`, and
 * `src/lib/__tests__/walkthrough-demo.test.ts` in the app holds them to it.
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
  liveTask: { title: string; optimalSeconds: number; actions: number };
  timelineTask: { n: number; title: string };
  templateCard: { title: string; tasks: DemoTask[] };
  org: { name: string; groups: { name: string; projects: string[] }[] };
} = {
  errorTypes: [
    { code: "WB", label: "Wrong button" },
    { code: "NAV", label: "Lost in navigation" },
    { code: "MIS", label: "Misread a label" },
    { code: "PAY", label: "Payment step repeated" },
  ],
  liveTask: { title: "Read the next departures", optimalSeconds: 40, actions: 4 },
  timelineTask: { n: 2, title: "Add a monthly pass" },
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
      { name: "Team Aurora", projects: ["Campus library kiosk"] },
      { name: "Team Delta", projects: ["SmartHome thermostat app"] },
    ],
  },
};
