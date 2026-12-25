/** What a turn did to an automation is said in words under it, in the user's language. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CoreEvent } from "@zirma/protocol";
import { setLocale } from "@zirma/words/dict";
import { describeReceipt } from "../src/conversation/receipts.ts";

const said = (kind: string, payload: Record<string, unknown>) =>
  describeReceipt({ seq: 1, id: "e1", at: "2026-12-25T09:00:00Z", kind, subject: "automation:a1", runId: "run-1", actor: "alfred", payload } satisfies CoreEvent);

test("an automation set up, changed, turned on or off reads as what happened, not as the record's own name", () => {
  const all = () => [
    said("automation.created", { name: "周报", template: null, enabled: true }), said("automation.updated", { changes: { schedule: [1, 2] } }),
    said("automation.toggled", { enabled: true }), said("automation.toggled", { enabled: false }),
  ];
  setLocale("zh");
  assert.deepEqual(all(), ["设了自动任务「周报」", "改了自动任务", "开了自动任务", "停了自动任务"]);
  setLocale("en");
  assert.deepEqual(all(), ["Set up the automation “周报”", "Changed an automation", "Turned an automation on", "Turned an automation off"]);
});
