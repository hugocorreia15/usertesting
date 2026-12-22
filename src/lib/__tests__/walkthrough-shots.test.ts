import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { beatCount, beatFrames, beatStart } from "../../../video/src/chapters";
import { checkFrames } from "../../../video/src/checks";
import { LAMP_BULB, SHOTS } from "../../../video/src/shots";

const root = resolve(__dirname, "../../..");
const shots = Object.entries(SHOTS);
const rings = shots.flatMap(([id, shot]) =>
  (shot.annotations ?? []).map((a, j) => ({ id: `${id}.ring${j + 1}`, shot, a })),
);

/** The help pictures are the app's own; the extra ones exist only for the video. */
const path = (file: string) =>
  resolve(root, file.startsWith("help/") ? "public" : "video/public", file);

/** The last frame of a beat before it starts to fade. */
const fade = (shot: (typeof shots)[number][1]) => beatFrames(shot.chapter) - 14;

/** The top-level entries of the array that starts at `open`, as source text. */
function entries(source: string, open: number): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (depth === 0 || (depth === 1 && c === ",")) {
      out.push(source.slice(from, i).trim());
      from = i + 1;
    }
    if (depth === 0) break;
  }
  return out.filter(Boolean);
}

/** Rounding: 0.14 + 0.86 must count as 1. */
const E = 1e-9;

describe("walkthrough shots", () => {
  it("plays each picture in a beat its chapter has", () => {
    for (const [id, shot] of shots) expect(shot.beat, id).toBeLessThan(beatCount(shot.chapter));
  });

  // The timing of a shot is read from its entry; the scene decides where it is seen.
  it("shows each picture in the chapter and beat its entry names", () => {
    const folder = resolve(root, "video/src/scenes/tutorial");
    const shown = readdirSync(folder).flatMap((name) => {
      const source = readFileSync(resolve(folder, name), "utf8");
      const chapter = source.match(/chapter="(\w+)"/)?.[1];
      if (!chapter) return [];
      const visuals = entries(source, source.indexOf("[", source.indexOf("visuals={")));
      return visuals.flatMap((visual, beat) =>
        [...visual.matchAll(/SHOTS\.(\w+)/g)].map(([, id]) => ({ id, chapter, beat })),
      );
    });
    const named = shots.map(([id, { chapter, beat }]) => ({ id, chapter, beat }));
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect(shown.sort(byId)).toEqual(named.sort(byId));
  });

  it("never crops past the edge of a picture", () => {
    for (const [id, { from, to = from }] of shots) {
      for (const r of [from, to]) {
        expect(Math.min(r.x, r.y), id).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w, id).toBeLessThanOrEqual(1 + E);
        expect(r.y + r.w, id).toBeLessThanOrEqual(1 + E);
      }
    }
  });

  // Each edge of the view moves in a straight line, so what both ends show is shown all the way.
  it("keeps every ring in view for the whole move", () => {
    for (const { id, shot, a } of rings) {
      const { from, to = from } = shot;
      expect(a.x, id).toBeGreaterThanOrEqual(Math.max(from.x, to.x) - E);
      expect(a.y, id).toBeGreaterThanOrEqual(Math.max(from.y, to.y) - E);
      expect(a.x + a.w, id).toBeLessThanOrEqual(Math.min(from.x + from.w, to.x + to.w) + E);
      expect(a.y + a.h, id).toBeLessThanOrEqual(Math.min(from.y + from.w, to.y + to.w) + E);
    }
  });

  it("leaves every ring readable for two seconds", () => {
    for (const { id, shot, a } of rings) {
      const drawn = (a.delay ?? 0) + 30;
      expect((a.fadeOutAt ?? fade(shot)) - drawn, id).toBeGreaterThanOrEqual(60);
    }
  });

  // The dark page grows out of the bulb, so the ring has to be on the same place.
  it("spreads the dark page from the lamp it rings", () => {
    const [ring] = SHOTS.aroundLamp.annotations!;
    expect(LAMP_BULB.x).toBeCloseTo(ring.x + ring.w / 2, 2);
    expect(LAMP_BULB.y).toBeGreaterThan(ring.y);
    expect(LAMP_BULB.y).toBeLessThan(ring.y + ring.h);
  });

  it("finishes each move before its beat fades", () => {
    for (const [id, shot] of shots) expect(shot.delay + shot.duration, id).toBeLessThanOrEqual(fade(shot));
  });

  it("takes one still of every ring while it is on screen", () => {
    const frames = new Map(checkFrames().map((f) => [f.id, f.frame]));
    for (const { id, shot, a } of rings) {
      const since = (frames.get(id) ?? Number.NaN) - beatStart(shot.chapter, shot.beat);
      expect(since, id).toBeGreaterThanOrEqual((a.delay ?? 0) + 30);
      expect(since, id).toBeLessThanOrEqual(a.fadeOutAt ?? fade(shot));
    }
  });

  it("names pictures that exist, at 1440x900", () => {
    for (const [id, shot] of shots) {
      for (const file of [shot.file, shot.dark]) {
        if (!file) continue;
        expect(existsSync(path(file)), `${id} ${file}`).toBe(true);
        const png = readFileSync(path(file));
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], `${id} ${file}`).toEqual([1440, 900]);
      }
    }
  });

  it("lists in the capture README every picture the walkthrough rings", () => {
    const readme = readFileSync(resolve(root, "scripts/help-screenshots/README.md"), "utf8");
    const list = readme.match(/draws rings on ([\d,\sand]+)\./)?.[1] ?? "";
    const listed = list.match(/\d+/g) ?? [];
    for (const { id, shot } of rings) expect(listed, id).toContain(shot.file.match(/\/(\d+)-/)?.[1]);
  });
});
