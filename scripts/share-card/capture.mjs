/**
 * Saves card.html as public/share-card.png. Uses the browser and the
 * playwright-core named by CHROMIUM and PLAYWRIGHT_CORE, as video/scripts/record.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { PLAYWRIGHT_CORE = "playwright-core", CHROMIUM } = process.env;
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT_CORE);
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

const browser = await chromium.launch({ executablePath: CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`file://${at("card.html")}`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: at("../../public/share-card.png") });
await browser.close();
