/** A read the interface shows goes through reads.ts (docs/design/reads.md §3), which keeps a late answer away from a
 * component that has moved on. A hand-written guard for that (`let live = true … return () => { live = false }`) is
 * how each place used to do it, each a little differently; a new one is a read that belongs in the store. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const GUARD = /\blet (?:live|alive|active|current|cancelled|stale) = (?:true|false)\b/g;
/** Where such a flag guards something that is not a read the store keeps (§3.6), each for its reason. */
const NOT_A_READ = new Map([
  ["useZirma.ts", "reads the snapshot, which feeds the store"],
  ["shell/lazyPage.tsx", "loads a page's code"],
  ["views/dev/Terminal.tsx", "a terminal's lifetime"],
  ["conversation/ConversationReply.tsx", "marks a reply read as it is seen"],
  ["views/dev/DevWork.tsx", "a process's output, asked for while it runs"],
  ["views/automations/AutomationHistory.tsx", "paged back a page at a time"],
  ["conversation/Conversation.tsx", "paged back a page at a time"],
]);

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
});

test("no read keeps its own guard against a late answer: it is a read in the store", () => {
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const name = relative(SRC, path).split("\\").join("/");
    if (NOT_A_READ.has(name)) continue;
    const count = readFileSync(path, "utf8").match(GUARD)?.length ?? 0;
    if (count) found.push(`${name} (${count})`);
  }
  assert.deepEqual(found, [], "A late answer is guarded by hand. Read it with useRead (useRead.ts, docs/design/reads.md §3.2).");
});

test("each place let off the rule still has a guard to be let off for", () => {
  const stale = [...NOT_A_READ.keys()].filter((name) => !(readFileSync(join(SRC, name), "utf8").match(GUARD)?.length));
  assert.deepEqual(stale, [], "Take these off NOT_A_READ: they no longer guard by hand.");
});
