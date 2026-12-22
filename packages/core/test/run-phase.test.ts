/** Run phases and their groups (docs/design/core-state-rules.md §3.1): every state in one phase, each named group the
 * same states the code listed by hand before it had a name, and no list of run states written anywhere else. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { RUN_GROUPS, RUN_PHASE, RUN_STATES, runIs } from "@zirma/protocol";
import { inPhase, statesIn } from "../src/index.ts";

test("every run state is in exactly one phase", () => {
  assert.deepEqual(Object.keys(RUN_PHASE).sort(), [...RUN_STATES].sort());
  for (const state of RUN_STATES) {
    const phases = (["queued", "working", "waiting", "interrupted", "ended"] as const).filter((phase) => runIs(state, phase));
    assert.deepEqual(phases, [RUN_PHASE[state]], state);
  }
});

test("each phase and group holds the states the code listed by hand before it had a name", () => {
  const same = (got: readonly string[], want: readonly string[]) => assert.deepEqual([...got].sort(), [...want].sort());
  same(statesIn("working"), ["running", "cancelling"]); // runs.ts LAPSING_SQL, events.ts assertRunStillOwned, the executor's slots
  same(statesIn("waiting"), ["waiting_input", "waiting_permission"]); // runs.ts WAITING, the executor's slots
  same(statesIn("ended"), ["completed", "failed", "cancelled"]); // runs.ts TERMINAL, conversationBefore
  same(statesIn("going"), ["queued", "running", "cancelling"]); // a conversation's busy; the UI's GOING and BUSY
  same(statesIn("unfinished"), ["queued", "running", "waiting_permission", "waiting_input", "cancelling"]); // schema.ts UNFINISHED_RUN_STATES
  same(statesIn("leased"), ["running", "cancelling", "waiting_input", "waiting_permission"]); // runs.ts LEASED
  same(statesIn("needsYou"), ["waiting_input", "waiting_permission", "interrupted"]); // a conversation's attention
  same(statesIn("stopped"), ["completed", "failed", "cancelled", "interrupted"]); // proposals.ts ENDED_RUN, the UI's DONE
  assert.deepEqual(Object.keys(RUN_GROUPS).sort(), ["going", "leased", "needsYou", "stopped", "unfinished"]);
});

test("a state this version does not know, or none, is in no phase", () => {
  assert.equal(runIs("paused", "going", "stopped", "unfinished", "ended"), false);
  assert.equal(runIs(null, "ended"), false);
  assert.equal(runIs(undefined, "ended"), false);
  assert.equal(runIs("toString", "ended"), false);
  assert.equal(runIs("cancelling", "waiting", "going"), true);
});

test("a phase as SQL names its states, so a query stays one statement", () => {
  assert.equal(inPhase("r.state", "going"), "r.state IN ('queued', 'running', 'cancelling')");
  assert.equal(inPhase("state", "ended"), "state IN ('completed', 'failed', 'cancelled')");
});

/** Where the code that asks about runs lives: the home node, the modules and the interface. The protocol, which says
 * the phases, is left out. */
const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const SOURCES = ["packages/core/src", "packages/server/src", "packages/module-kit/src", "packages/engine-pi/src", "packages/ui/src",
  ...readdirSync(join(ROOT, "modules")).map((module) => `modules/${module}/src`)];
/** Lists that stay, each for a reason of its own. */
const ALLOWED: Record<string, string> = {
  // How many results the welcome counts: a result is completed or failed; one interrupted is counted apart. A rule of
  // the digest, not a phase (core-state-rules.md §3.1).
  "packages/core/src/result-delivery.ts completed,failed": "the welcome digest's rule",
};

function sourceFiles(dir: string): string[] {
  const full = join(ROOT, dir);
  try { statSync(full); } catch { return []; }
  return readdirSync(full, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name)).map((name) => join(full, name));
}

test("no code outside the protocol lists run states: it asks by phase or group", () => {
  const states = new Set<string>(RUN_STATES);
  const lists = [/\[\s*((?:["'][a-z_]+["']\s*,\s*)+["'][a-z_]+["'])\s*,?\s*\]/g, /\bIN\s*\(\s*((?:'[a-z_]+'\s*,\s*)+'[a-z_]+')\s*\)/gi];
  const found: string[] = [];
  for (const file of SOURCES.flatMap(sourceFiles)) {
    const text = readFileSync(file, "utf8");
    for (const pattern of lists) {
      for (const match of text.matchAll(pattern)) {
        const items = [...match[1].matchAll(/["']([a-z_]+)["']/g)].map((item) => item[1]);
        if (items.length < 2 || !items.every((item) => states.has(item))) continue;
        const key = `${relative(ROOT, file)} ${items.join(",")}`;
        if (!ALLOWED[key]) found.push(key);
      }
    }
  }
  assert.deepEqual(found, [], "ask runIs (protocol) or inPhase (core) instead");
});
