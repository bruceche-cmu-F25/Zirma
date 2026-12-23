/** What was done to a goal's desks on this device (benchBook.ts), told to the home node. */
import type { GoalBench, GoalOp } from "@zirma/module-goals/types";
import { ApiError } from "../../api.ts";
import { failureKind } from "../../failure.ts";
import { nextOwed, settle } from "./benchBook.ts";

const sending = new Set<string>();

type Send = (op: GoalOp, input: unknown) => Promise<{ benches?: GoalBench[] }>;

/** Tells the home node what is owed for a goal, one thing after another. Answers whether to try again later: something
 * is still owed. What it will never do (the desk's page is gone) is let go and said; a desk that could not be made
 * stays, here, until it is. */
export async function sendOwed(goal: string, send: Send, failed: (error: unknown) => void): Promise<boolean> {
  if (sending.has(goal)) return false;
  sending.add(goal);
  try {
    for (let owed = nextOwed(goal); owed; owed = nextOwed(goal)) {
      const { op, ...input } = owed;
      try {
        const { benches } = await send(op, { id: goal, ...input });
        // Read back from the folder: a desk is there before it is no longer owed.
        if (op === "goal.bench_make" && !benches?.some((one) => one.id === owed.bench)) return true;
        settle(goal, owed, true);
      } catch (error) {
        if (failureKind(error) === "offline") return true;
        failed(error);
        if (op === "goal.bench_make" || !(error instanceof ApiError) || (error.code !== "missing" && error.code !== "invalid")) return true;
        settle(goal, owed, false);
      }
    }
    return false;
  } finally { sending.delete(goal); }
}
