/** What makes the core's own reads old (docs/design/reads.md §3.1): a development session's work is read again however
 * its run stopped, Stop pressed by the user included. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { RUN_PHASE, runStopped, type CoreEvent, type RunState } from "@zirma/protocol";
import { sessionBranch, sessionChanges, sessionPullRequest } from "../src/coreReads.ts";

const event = (kind: string) => ({ kind }) as CoreEvent;

test("a session's changes, branch and pull request are read again when its run stops, whichever way it does", () => {
  for (const kind of ["run.completed", "run.failed", "run.cancelled", "run.interrupted"]) {
    for (const read of [sessionChanges("s"), sessionBranch("s"), sessionPullRequest("s", "fix/x")]) assert.equal(read.after?.(event(kind)), true, `${read.key} after ${kind}`);
  }
  // GitHub is not asked for each file written, nor any of them for each step of a run that goes on.
  assert.equal(sessionChanges("s").after?.(event("file.changed")), true);
  assert.equal(sessionPullRequest("s", "fix/x").after?.(event("file.changed")), false);
  for (const kind of ["run.queued", "run.started", "run.step", "run.waiting", "run.cancel_requested", "run.resumed", "todo.completed"]) {
    assert.equal(sessionChanges("s").after?.(event(kind)), false, kind);
  }
});

test("an event says a run stopped exactly when it names a state a run stops in", () => {
  const stopping = (Object.keys(RUN_PHASE) as RunState[]).filter((state) => runStopped(event(`run.${state}`)));
  assert.deepEqual(stopping.sort(), ["cancelled", "completed", "failed", "interrupted"]);
  assert.equal(runStopped(event("completed")), false);
  assert.equal(runStopped(event("automation.completed")), false);
});
