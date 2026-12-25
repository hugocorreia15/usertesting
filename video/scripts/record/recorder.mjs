/**
 * Films the real app one frame at a time.
 *
 * The page's clock is stepped by 1/30 s for each picture, and its CSS animations
 * run SLOW times slower while the pictures are taken, so the film is smooth
 * however long a picture takes. The cursor is drawn in the page, because a
 * headless browser has none.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

export const FPS = 30;
const SLOW = 6;
const BASE = process.env.DEMO_URL ?? "http://localhost:5198";

const ARROW =
  '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M4 2l0 18.5 4.9-4.6 3.2 7.3 3.5-1.5-3.2-7.2 6.8-.4z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';

/** The same small irregularities on every recording. */
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Starts and lands softly, and spends more of its time landing, as a hand does. */
const reach = (t) => {
  const u = Math.pow(t, 0.8);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const glide = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export async function film({ name, path, ready, size = [760, 795], touch = false, start = [560, 640], before, take }, outDir) {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const context = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    deviceScaleFactor: 2,
    locale: "en-GB",
  });
  await context.addInitScript(() => {
    localStorage.setItem(
      "avalux-consent",
      JSON.stringify({ version: 1, decidedAt: "2026-09-08T09:00:00Z", monitoring: false, embeds: false }),
    );
    localStorage.setItem("theme", "light");
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-09-17T10:00:00Z") });
  await page.goto(BASE + path);
  await page.getByText(ready).first().waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);

  const cdp = await context.newCDPSession(page);
  const random = seeded(name);
  const marks = {};
  const at = { x: start[0], y: start[1] };
  let count = 0;

  const camera = spawn("ffmpeg", [
    "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-g", "15", "-vf", "scale=in_range=full:out_range=tv,format=yuv420p", `${outDir}/${name}.mp4`,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const developed = new Promise((ok, no) => camera.on("close", (code) => (code ? no(new Error(`ffmpeg ${code}`)) : ok())));

  const drawCursor = () =>
    page.evaluate(
      ({ x, y, touch, arrow }) => {
        let el = document.getElementById("film-cursor");
        if (!el) {
          el = document.createElement("div");
          el.id = "film-cursor";
          el.style.cssText = touch
            ? "position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(27,26,58,.28);z-index:2147483647;pointer-events:none;opacity:0"
            : "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))";
          if (!touch) el.innerHTML = arrow;
          document.documentElement.append(el);
        }
        // Over an open dialog too, which is put at the end of the page.
        el.style.translate = `${touch ? x : x - 4}px ${touch ? y : y - 2}px`;
      },
      { x: at.x, y: at.y, touch, arrow: ARROW },
    );

  let due = 0;
  const frame = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      await page.clock.runFor(count % 3 === 0 ? 34 : 33);
      const now = performance.now();
      if (due > now) await new Promise((r) => setTimeout(r, due - now));
      due = Math.max(due, now) + (1000 / FPS) * SLOW;
      const picture = await page.screenshot({ type: "jpeg", quality: 95, animations: "allow", caret: "initial" });
      if (!camera.stdin.write(picture)) await new Promise((r) => camera.stdin.once("drain", r));
      count++;
    }
  };

  const place = async (target) => {
    if (Array.isArray(target)) return { x: target[0], y: target[1] };
    const box = await target.boundingBox();
    if (!box) throw new Error(`${name}: nothing to point at`);
    return {
      x: box.x + box.width * (0.5 + (random() - 0.5) * 0.24),
      y: box.y + box.height * (0.5 + (random() - 0.5) * 0.24),
    };
  };

  const hand = {
    page,
    frame,
    wait: (seconds) => frame(Math.round(seconds * FPS)),
    mark: (id) => {
      marks[id] = count;
    },
    async move(target, seconds) {
      const to = await place(target);
      const from = { ...at };
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      const n = Math.max(6, Math.round((seconds ?? 0.32 + far / 1300) * FPS));
      const bend = (random() - 0.5) * 0.16;
      for (let i = 1; i <= n; i++) {
        const t = reach(i / n);
        const arc = Math.sin(Math.PI * t) * bend;
        at.x = from.x + (to.x - from.x) * t - (to.y - from.y) * arc;
        at.y = from.y + (to.y - from.y) * t + (to.x - from.x) * arc;
        await page.mouse.move(at.x, at.y);
        await drawCursor();
        await frame();
      }
    },
    async click(target, { settle = 0.35, seconds } = {}) {
      if (touch) {
        Object.assign(at, await place(target));
        await page.mouse.move(at.x, at.y);
        await drawCursor();
      } else if (target) {
        await hand.move(target, seconds);
        await frame(3 + Math.round(random() * 3));
      }
      const press = (down) =>
        page.evaluate(({ down, touch }) => {
          const el = document.getElementById("film-cursor");
          if (touch) el.style.opacity = down ? "1" : "0";
          else el.style.scale = down ? "0.88" : "1";
        }, { down, touch });
      await press(true);
      await page.mouse.down();
      await frame(3);
      await page.mouse.up();
      if (touch) await frame(2);
      await press(false);
      await frame(Math.round(settle * FPS));
    },
    async type(text) {
      for (const c of text) {
        await page.keyboard.type(c);
        await frame(1 + Math.round(random() * 2));
      }
    },
    async key(k, settle = 0.4) {
      await page.keyboard.press(k);
      await frame(Math.round(settle * FPS));
    },
    /** Scrolls what is under the cursor, or the page's main column. */
    async scroll(by, seconds) {
      const n = Math.round((seconds ?? 0.5 + Math.abs(by) / 900) * FPS);
      const from = await page.evaluate(() => {
        const main = document.querySelector("main");
        window.__roll = main && main.scrollHeight > main.clientHeight + 4 ? main : document.scrollingElement;
        return window.__roll.scrollTop;
      });
      for (let i = 1; i <= n; i++) {
        await page.evaluate((top) => window.__roll.scrollTo({ top, behavior: "instant" }), from + by * glide(i / n));
        await frame();
      }
    },
  };

  if (before) await before(page);
  await page.waitForTimeout(500);
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 50)));
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 / SLOW });
  if (!touch) await page.mouse.move(at.x, at.y);
  await drawCursor();
  await take(hand);
  camera.stdin.end();
  await developed;
  await browser.close();
  writeFileSync(`${outDir}/${name}.json`, JSON.stringify({ frames: count, size, marks }, null, 2) + "\n");
  return count;
}

/** Scrolls the main column without filming it. */
export const scrolled = (top) => (page) =>
  page.evaluate((y) => document.querySelector("main").scrollTo({ top: y, behavior: "instant" }), top);
