/** The interface's browser tests (*.e2e.mjs) live beside it, in packages/ui/e2e, and nowhere else. They used to sit in
 * the Mac app's folder though none of them loads the Mac app; one added there now, or brought in by a branch cut
 * before they moved, would not be run: `npm run test:e2e` and CI (scripts/e2e-part.ts) read this one folder. */
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";

const packages = new URL("../../", import.meta.url);
const browserTests = (folder: URL) => (existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".e2e.mjs")) : []);

test("the browser tests are all in packages/ui/e2e", () => {
  assert.ok(browserTests(new URL("../e2e/", import.meta.url)).length > 0, "packages/ui/e2e has browser tests");
  const elsewhere: string[] = [];
  for (const name of readdirSync(packages)) {
    for (const folder of ["test", "e2e"]) {
      if (name === "ui" && folder === "e2e") continue;
      for (const file of browserTests(new URL(`${name}/${folder}/`, packages))) elsewhere.push(`packages/${name}/${folder}/${file}`);
    }
  }
  assert.deepEqual(elsewhere, [], "move these into packages/ui/e2e");
});
