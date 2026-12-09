/** One CI runner's part of the browser tests (docs/WORKFLOW.md §6):
 *
 *   node scripts/e2e-part.ts <part>/<parts> [folder]
 *
 * Takes every `parts`-th file of `folder` (default packages/desktop/test) ending in .e2e.mjs, in name order, and runs
 * them one at a time, each in its own `node --test`: on the runner's three cores two Chromes at once draw too slowly
 * for the tests that watch a movement or wait on a layout.
 *
 * Those tests still fail now and then on a slow runner, a different one each time, without anything being wrong. So a
 * file that fails is run once more. Passing then counts as passed, but it is said as unsteady (a warning on the run in
 * GitHub, and in the summary at the end) so the test can be made steady; failing twice fails the part.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const [which, folder = "packages/desktop/test"] = process.argv.slice(2);
const match = /^(\d+)\/(\d+)$/.exec(which ?? "");
const part = Number(match?.[1]);
const parts = Number(match?.[2]);
if (!match || part < 1 || part > parts) {
  console.error("Usage: node scripts/e2e-part.ts <part>/<parts> [folder], e.g. 2/4");
  process.exit(2);
}

const files = readdirSync(folder).filter((name) => name.endsWith(".e2e.mjs")).sort()
  .filter((_, index) => index % parts === part - 1)
  .map((name) => join(folder, name));

const passes = (file: string): boolean => spawnSync(process.execPath, ["--test", file], { stdio: "inherit" }).status === 0;
const onGitHub = process.env.GITHUB_ACTIONS === "true";

const unsteady: string[] = [];
const failed: string[] = [];
for (const file of files) {
  if (passes(file)) continue;
  console.log(`\n${file} failed; running it once more.\n`);
  if (passes(file)) {
    unsteady.push(file);
    if (onGitHub) console.log(`::warning file=${file},title=Unsteady browser test::Failed, then passed when run again.`);
  } else {
    failed.push(file);
  }
}

console.log(`\nPart ${part}/${parts}: ${files.length} files, ${files.length - unsteady.length - failed.length} passed, ${unsteady.length} passed the second time, ${failed.length} failed.`);
for (const file of unsteady) console.log(`  unsteady: ${file}`);
for (const file of failed) console.log(`  failed:   ${file}`);
// What the failing pages looked like (packages/desktop/test/browser.mjs): kept with the run on GitHub.
if ((unsteady.length || failed.length) && process.env.ZIRMA_E2E_FAILURES) {
  console.log(onGitHub ? `  pictures of the failing pages: this run's artifact e2e-failures-${part}` : `  pictures of the failing pages: ${process.env.ZIRMA_E2E_FAILURES}`);
}
process.exit(failed.length ? 1 : 0);
