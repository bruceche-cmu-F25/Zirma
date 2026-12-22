/** A module says no one way (docs/design/refusals.md §3.1): it throws `Refused`, and an answer holds only what was
 * done. This guards against the old ways, an answer of `{ error: … }` or `{ ok: false, … }`: written in a module's
 * source, they are counted. The files below still have some and are changed step by step (§7, R2–R5); a count may
 * only go down, and the list ends empty. Not every match is an answer to a device (a few are a module's own
 * results inside it); the step that reaches a file looks at each. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
/** `{ error: …` (but not the type `{ error: string }`) and `{ ok: false, …`, in object literals. */
const OLD_SHAPES = [/[{,]\s*error: (?!string\b)/g, /[{,]\s*ok: false\s*[,}]/g];

/** What each file has left, by its path from the repository's root. */
const ALLOWED: Record<string, number> = {
  "modules/calendar/src/index.ts": 2,
  "modules/calendar/src/mirror.ts": 1,
  "modules/calendar/src/write.ts": 43,
  "modules/links/src/domain.ts": 41,
  "modules/links/src/filing.ts": 2,
  "modules/mail/src/index.ts": 4,
  "modules/mail/src/labels.ts": 5,
  "modules/mail/src/write.ts": 10,
  "modules/notes/src/batch.ts": 11,
  "modules/notes/src/connect.ts": 6,
  "modules/notes/src/context.ts": 1,
  "modules/notes/src/domain.ts": 11,
  "modules/notes/src/history.ts": 13,
  "modules/notes/src/index.ts": 2,
  "modules/notes/src/jot.ts": 4,
  "modules/notes/src/layer.ts": 25,
  "modules/notes/src/level-orders.ts": 1,
  "modules/notes/src/markdown/compose.ts": 1,
  "modules/notes/src/material.ts": 3,
  "modules/notes/src/offer.ts": 8,
  "modules/notes/src/ops.ts": 6,
  "modules/notes/src/put.ts": 11,
  "modules/notes/src/routes.ts": 9,
  "modules/notes/src/tidy.ts": 10,
  "modules/notes/src/tools.ts": 5,
  "modules/notes/src/types.ts": 1,
  "modules/todo/src/domain.ts": 7,
  "modules/todo/src/index.ts": 2,
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("modules say no by throwing Refused: the answers that still say it in their result only go down", () => {
  const found: Record<string, number> = {};
  for (const module of readdirSync(join(ROOT, "modules"), { withFileTypes: true })) {
    if (!module.isDirectory()) continue;
    for (const file of sources(join(ROOT, "modules", module.name, "src"))) {
      const text = readFileSync(file, "utf8");
      const count = OLD_SHAPES.reduce((sum, shape) => sum + (text.match(shape)?.length ?? 0), 0);
      if (count) found[relative(ROOT, file)] = count;
    }
  }
  for (const [file, count] of Object.entries(found)) {
    assert.ok(count <= (ALLOWED[file] ?? 0), `${file} says no in its answer ${count} times: throw Refused instead (refusals.md §3.1)`);
  }
  // A file that has fewer now lowers its number here, so the list keeps shrinking.
  assert.deepEqual(found, ALLOWED, "lower ALLOWED to what is left");
});
