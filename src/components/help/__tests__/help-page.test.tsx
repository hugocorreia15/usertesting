import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/help/help-video", () => ({ HelpVideo: () => null }));

import { HelpToc } from "../help-toc";
import { DuringAnswersPanel } from "@/components/live/during-answers-panel";
import { DICTIONARIES } from "@/lib/i18n";
import { PARTICIPANT_FIELD_TYPES } from "@/lib/participant-fields";
import { Route } from "@/routes/help/index";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the help page's screenshots", () => {
  it("reserve their place before they load, so an anchor below them is not pushed away", () => {
    render(<Page />);
    const images = screen.getAllByRole("img").filter((i) => i.getAttribute("src")?.startsWith("/help/"));
    expect(images.length).toBeGreaterThan(15);
    for (const img of images) {
      const src = img.getAttribute("src")!;
      const png = readFileSync(join(process.cwd(), "public", src));
      expect([img.getAttribute("width"), img.getAttribute("height")], src).toEqual([
        String(png.readUInt32BE(16)),
        String(png.readUInt32BE(20)),
      ]);
    }
  });
});

describe("the section on numbers entered during a task", () => {
  /** The page writes curly apostrophes where the app has straight ones. */
  const section = () => {
    render(<Page />);
    return document.getElementById("during-task")!.textContent!.replace(/’/g, "'").replace(/\s+/g, " ");
  };

  it("quotes both messages of a tablet without a connection, in the order they come", () => {
    const text = section();
    const open = text.indexOf(DICTIONARIES.en.live.stepsOffline);
    const after = text.indexOf(DICTIONARIES.en.live.stepsUnsent);
    expect(open).toBeGreaterThan(-1);
    expect(after).toBeGreaterThan(open);
  });

  it("says that a reset asks for confirmation first", () => {
    expect(section()).toContain("Reset Task asks for confirmation first");
  });

  it("shows the fields and keypad on a participant's phone", () => {
    render(<Page />);
    expect(document.querySelector('#during-task img[src="/help/33-during-task-mobile.png"]')).not.toBeNull();
  });

  it("quotes what the panel says while the fields are not on the participant's screen", () => {
    render(<DuringAnswersPanel questions={[]} answers={[]} notOnScreen />);
    const said = document.querySelector("p")!.textContent!;
    cleanup();
    expect(said).not.toBe("");
    expect(section()).toContain(said);
  });
});

describe("the section on screening", () => {
  const section = () => {
    render(<Page />);
    return document.getElementById("screening")!.textContent!.replace(/’/g, "'").replace(/\s+/g, " ");
  };

  it("quotes what the participant's screens say", () => {
    const text = section();
    expect(text).toContain(DICTIONARIES.en.screening.title);
    expect(text).toContain(DICTIONARIES.en.screening.studyFullTitle);
  });

  it("says what anonymizing leaves on the link", () => {
    expect(section()).toContain(
      "Anonymizing does not change the numbers on the link, so an answer to a screening question can sometimes still be worked out.",
    );
  });

  it("says what to do when a place is lost, by what is missing", () => {
    const text = section();
    expect(text).toContain("Deleting that person's session does not free the place.");
    expect(text).toContain("raise the limit of the answer that is short");
    expect(text).toContain("it counts from zero");
    expect(text).toContain("it asks no screening questions");
  });

  it("says where the answers of somebody without a name are", () => {
    const text = section();
    expect(text).toContain("open their page from the template's Participants tab");
    expect(text).toContain("The data export (CSV or JSON) lists them in participant_fields. The PDF report does not include them.");
  });

  it("says that it is no lock, and that the counts are of attempts", () => {
    const text = section();
    expect(text).toContain("It is a filter, not a lock.");
    expect(text).toContain("attempts, not people");
  });
});

describe("the section on templates", () => {
  it("names the types of participant field as the editor does", () => {
    render(<Page />);
    const text = document.getElementById("templates")!.textContent!.replace(/\s+/g, " ");
    const names = PARTICIPANT_FIELD_TYPES.map((t) => t.label);
    expect(text).toContain(`(${names.slice(0, -1).join(", ")} or ${names[names.length - 1]})`);
  });
});

describe("the section on instructor review and consent", () => {
  it("the consent paragraph says an edit applies to new sessions only", () => {
    render(<Page />);
    const text = document.getElementById("review")!.textContent!.replace(/’/g, "'").replace(/\s+/g, " ");
    expect(text).toContain("keeps the exact text");
    expect(text).toContain("applies to new sessions only");
  });
});

describe("the readings of a comparison of two versions", () => {
  const readings = () => {
    render(<Page />);
    const item = [...document.querySelectorAll("li")].find((li) => li.textContent!.trim().startsWith("Readings."));
    return item!.textContent!.replace(/\s+/g, " ");
  };

  it("say that some of many intervals read better or worse by chance", () => {
    const text = readings();
    expect(text).toContain(
      "A page holds many intervals, and even with no real change about one in twenty reads Better after or Worse after by chance",
    );
    expect(text).toContain("other measures of the same task agree with it and it matches what you saw in the sessions");
  });

  it("say why the completion interval is not centred on the change shown", () => {
    expect(readings()).toContain(
      "For completion the interval adds one success and one failure to each side, so it is not centred on the change shown.",
    );
  });
});

describe("the list of sections", () => {
  const entries = Array.from({ length: 17 }, (_, i) => ({ id: `s${i}`, label: `Section ${i}` }));
  const rect = (top: number, height: number) =>
    ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;

  it("scrolls within the window, and keeps the current section in sight", () => {
    render(
      <main>
        <HelpToc entries={entries} />
        {entries.map((e) => <div key={e.id} id={e.id} />)}
      </main>,
    );
    const links = within(screen.getAllByRole("navigation")[0]).getAllByRole("link");
    const list = links[0].closest<HTMLElement>(".overflow-y-auto")!;
    expect(list).toBeTruthy();
    // The list shows 400 px of its links, each 36 px high.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === list) return rect(100, 400);
      const i = links.indexOf(this as HTMLElement);
      return i >= 0 ? rect(100 + i * 36 - list.scrollTop, 36) : rect(0, 0);
    });
    document.querySelector("main")!.scrollTo = () => {};
    const inSight = (i: number) => {
      const { top, bottom } = links[i].getBoundingClientRect();
      return top >= 100 && bottom <= 500;
    };
    expect(inSight(15)).toBe(false);
    fireEvent.click(links[15]);
    expect(inSight(15)).toBe(true);
    const kept = list.scrollTop;
    fireEvent.click(links[14]); // in sight already: nothing moves
    expect(list.scrollTop).toBe(kept);
    fireEvent.click(links[0]);
    expect(inSight(0)).toBe(true);
  });
});
