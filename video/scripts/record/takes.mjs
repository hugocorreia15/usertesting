/** What is done in each take, in the order of the video. */
import { scrolled } from "./recorder.mjs";

const tab = (page, name) => page.getByRole("tab", { name }).first();
const button = (page, name, exact = false) => page.getByRole("button", { name, exact }).first();

/**
 * The number typed on the phone in take 07 reaches the evaluator: the page reads
 * its invented data from this module, and asks again every two seconds.
 */
const answerArrives = (page) =>
  page.evaluate(async () => {
    const { DB } = await import("/scripts/help-screenshots/fixtures.ts");
    const last = DB.task_question_answers.find((a) => a.question_id === "tt3-q1" && a.id === "live-a1");
    DB.task_question_answers.push({
      ...last, id: "live-a2", question_id: "tt3-q2", answer_text: "5", number_value: 5,
    });
  });

/** Starts with the tabs of the template's editor at the top. */
const atEditorTabs = (page) =>
  page.getByRole("tablist").last().evaluate((tabs) => {
    const main = document.querySelector("main");
    main.scrollTop += tabs.getBoundingClientRect().top - main.getBoundingClientRect().top - 24;
  });

export const TAKES = [
  {
    name: "01-dashboard",
    path: "/?as=bruno",
    ready: "Resume",
    async take(h) {
      await h.wait(1.4);
      await h.click(h.page.getByRole("link", { name: "New Template" }).first(), { settle: 0.8 });
      await h.click(h.page.getByPlaceholder(/e\.g\./).first(), { settle: 0.1 });
      await h.type("Transit ticket app");
      await h.wait(0.6);
    },
  },
  {
    name: "02-tasks",
    path: "/templates/tpl-transit?as=bruno&tab=edit",
    ready: "Basic Info",
    start: [330, 420],
    before: atEditorTabs,
    async take(h) {
      await h.wait(0.3);
      await h.click(tab(h.page, /^Tasks/), { settle: 0.5 });
      await h.scroll(190);
      await h.move(h.page.getByPlaceholder("Optimal time (s)").first());
      await h.wait(1);
      await h.scroll(430);
      await h.wait(0.9);
    },
  },
  {
    name: "03-errors",
    path: "/templates/tpl-transit?as=bruno&tab=edit",
    ready: "Basic Info",
    start: [420, 330],
    before: async (page) => {
      await tab(page, /^Error Types/).click();
      await atEditorTabs(page);
    },
    async take(h) {
      await h.wait(0.3);
      await h.click(button(h.page, "Add Error Type"), { settle: 0.3 });
      await h.click(h.page.getByPlaceholder(/^Code/).last(), { settle: 0.1 });
      await h.type("BACK");
      await h.click(h.page.getByPlaceholder(/^Label/).last(), { settle: 0.1 });
      await h.type("Went back a screen");
      await h.wait(0.6);
    },
  },
  {
    name: "04-link",
    path: "/sessions/new?as=bruno&templateId=tpl-transit",
    ready: "Shared Link",
    start: [480, 420],
    before: scrolled(200),
    async take(h) {
      await h.wait(0.4);
      await h.click(tab(h.page, "Shared Link"), { settle: 0.5 });
      await h.scroll(420);
      h.mark("screening");
      await h.click(h.page.locator("fieldset label").filter({ hasText: "Ask before joining" }).first().locator("button"), { settle: 0.5 });
      await h.click(h.page.getByLabel("Accept Every day"), { settle: 0.15 });
      await h.click(h.page.getByLabel("Accept Hardly ever"), { settle: 0.9 });
    },
  },
  {
    name: "05-join",
    path: "/join/screen01?as=bruno&lang=en",
    ready: "A few questions first",
    size: [375, 812],
    touch: true,
    async take(h) {
      await h.wait(0.9);
      await h.click(h.page.getByRole("combobox").first(), { settle: 0.5 });
      await h.click(h.page.getByRole("option").first(), { settle: 0.5 });
      await h.click(button(h.page, "Continue"), { settle: 1 });
      h.mark("consent");
      await h.scroll(330);
      await h.wait(0.3);
      await h.click(h.page.getByRole("checkbox").first(), { settle: 0.9 });
    },
  },
  {
    name: "06-live",
    path: "/sessions/tr-live/live?as=bruno",
    ready: "Log Hesitation",
    start: [470, 560],
    before: scrolled(560),
    async take(h) {
      await h.wait(0.5);
      await h.click(button(h.page, "Start the timer"), { settle: 0.7 });
      h.mark("count");
      const more = button(h.page, "Add one action");
      await h.click(more, { settle: 0.45 });
      await h.click(more, { settle: 0.5, seconds: 0.2 });
      await h.click(button(h.page, /Lost in navigation/), { settle: 0.7 });
      await h.click(button(h.page, "Log Hesitation"), { settle: 0.8 });
      await h.click(more, { settle: 0.4 });
      await h.scroll(-190);
      h.mark("answers");
      await h.wait(1.6);
      await answerArrives(h.page);
      await h.wait(3);
      await h.scroll(-370);
      h.mark("done");
      await h.click(button(h.page, "Success", true), { settle: 0.8 });
      await h.wait(0.8);
    },
  },
  {
    name: "07-phone-task",
    path: "/join/live0001?as=bruno&lang=en",
    ready: "I didn't catch it",
    size: [375, 812],
    touch: true,
    async take(h) {
      await h.wait(0.9);
      await h.click(button(h.page, "5", true), { settle: 0.9 });
      h.mark("typed");
      await h.wait(1.6);
    },
  },
  {
    name: "08-phone-sus",
    path: "/join/end00001?as=bruno&lang=en",
    ready: "I think that I would like",
    size: [375, 812],
    touch: true,
    async take(h) {
      const rate = (item, n) => h.page.getByRole("button", { name: `Rating ${n} of 5` }).nth(item);
      await h.wait(0.7);
      await h.click(rate(0, 4), { settle: 0.5 });
      await h.click(rate(1, 2), { settle: 0.4 });
      await h.scroll(330);
      await h.click(rate(2, 5), { settle: 0.4 });
      await h.click(rate(3, 1), { settle: 0.4 });
      await h.scroll(380);
      await h.click(rate(4, 4), { settle: 0.7 });
    },
  },
  {
    name: "09-results",
    path: "/sessions/tr-s1?as=bruno",
    ready: "Succeeded",
    start: [600, 660],
    async take(h) {
      await h.wait(1.3);
      await h.scroll(300);
      await h.wait(0.6);
      h.mark("events");
      await h.click(tab(h.page, "Errors and hesitations"), { settle: 0.8 });
      await h.move([420, 420]);
      await h.wait(1);
      h.mark("sus");
      await h.click(tab(h.page, "Questionnaires"), { settle: 1.3 });
    },
  },
  {
    name: "10-analytics",
    path: "/analytics?as=bruno",
    ready: "Task Completion",
    start: [620, 500],
    async take(h) {
      await h.wait(1);
      await h.scroll(520, 1.3);
      await h.wait(0.7);
      await h.scroll(560, 1.3);
      await h.wait(0.7);
    },
  },
  {
    name: "11-compare",
    path: "/analytics/compare?as=diogo&before=tpl-transit&after=tpl-transit-v2",
    ready: "SUS after",
    start: [560, 420],
    async take(h) {
      await h.wait(1.2);
      await h.scroll(250);
      await h.click(button(h.page, "Time", true), { settle: 0.6 });
      await h.scroll(330, 1);
      await h.wait(1.2);
    },
  },
  {
    name: "12-coding",
    path: "/templates/tpl-confidence?as=gil&tab=coding",
    ready: "Code frequency matrix",
    start: [600, 520],
    before: scrolled(330),
    async take(h) {
      await h.wait(0.8);
      await h.scroll(420, 1.1);
      await h.wait(2.3);
    },
  },
  {
    name: "13-inspection",
    path: "/inspections/i1?as=bruno",
    ready: "What the passes showed",
    start: [600, 520],
    before: scrolled(370),
    async take(h) {
      await h.wait(1.2);
      await h.scroll(620, 1.5);
      await h.wait(2.4);
    },
  },
  {
    name: "14-class",
    path: "/organizations/org-hci?as=ana",
    ready: "Class overview",
    start: [610, 640],
    async take(h) {
      await h.wait(0.8);
      await h.move([260, 380], 0.9);
      await h.wait(0.4);
      await h.move([270, 500], 0.6);
      await h.wait(1.8);
    },
  },
  {
    name: "15-export",
    path: "/templates/tpl-transit?as=bruno&tab=sessions",
    ready: "Marta Nunes",

    async take(h) {
      await h.wait(0.6);
      await h.move(button(h.page, "Export Report"));
      await h.wait(0.5);
      await h.click(button(h.page, "Export Data"), { settle: 2 });
    },
  },
];
