/** node scripts/record/index.mjs [01 06 ...]: films all the takes, or only these. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { film } from "./recorder.mjs";
import { TAKES } from "./takes.mjs";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/takes");
const only = process.argv.slice(2);
let failed = 0;
for (const take of TAKES) {
  if (only.length && !only.some((n) => take.name.startsWith(n))) continue;
  try {
    const frames = await film(take, out);
    console.log(`${take.name}: ${(frames / 30).toFixed(1)} s`);
  } catch (error) {
    failed++;
    console.error(`${take.name}: ${error.message.split("\n").slice(0, 6).join(" ")}`);
  }
}
process.exit(failed ? 1 : 0);
