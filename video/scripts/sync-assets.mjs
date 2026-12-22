/**
 * Copies the product screenshots the compositions reference out of the app's
 * `public/` folder. They are the same files the app ships, so they
 * are not tracked twice: this runs before studio and before a render.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appPublic = join(here, "..", "..", "public");
const videoPublic = join(here, "..", "public");

// Emptied first, so a picture removed or renamed in the app cannot linger.
await rm(join(videoPublic, "help"), { recursive: true, force: true });
await mkdir(join(videoPublic, "help"), { recursive: true });
await cp(join(appPublic, "help"), join(videoPublic, "help"), { recursive: true });

console.log("Synced screenshots from ../public");
