/** What was done to a goal's workbenches and lists on this device (benchBook.ts), told to the home node. */
import type { GoalBench, GoalOp } from "@zirma/module-goals/types";
import { ApiError } from "../../api.ts";
import { failureKind } from "../../failure.ts";
import { aboutOf, nextOwed, settle } from "./benchBook.ts";

const sending = new Set<string>();

type Send = (op: GoalOp, input: unknown) => Promise<{ benches?: GoalBench[] }>;

/** Whether the home node will never do it, however often it is asked: it cannot be done as asked, or its workbench is gone
 * (`detail.gone`). Not so while the goal itself is not there: its folder may be away for a moment, with all the notes. */
const isFinal = (error: unknown): boolean => error instanceof ApiError && (error.status === 400 || (error.code === "missing" && !!error.detail?.gone));

/** Tells the home node what is owed for a goal, one thing after another. What does not go through stays owed, and with it
 * what was done later to the same workbench or list; the rest goes on. What the home node will never do is let go, but for
 * a workbench that could not be made: that one stays, here, until it is. `failed` hears of each, and whether it was let go.
 * Answers whether to try again later. */
export async function sendOwed(goal: string, send: Send, failed: (error: unknown, letGo: boolean) => void): Promise<boolean> {
  if (sending.has(goal)) return false;
  sending.add(goal);
  const stuck = new Set<string>();
  try {
    for (let owed = nextOwed(goal, stuck); owed; owed = nextOwed(goal, stuck)) {
      const { op, ...input } = owed;
      try {
        const { benches } = await send(op, { id: goal, ...input });
        // Read back from the folder: a workbench is there before it is no longer owed.
        if (op === "goal.bench_make" && !benches?.some((one) => one.id === owed.bench)) stuck.add(aboutOf(owed));
        else settle(goal, owed, true);
      } catch (error) {
        if (failureKind(error) === "offline") return true;
        const letGo = op !== "goal.bench_make" && isFinal(error);
        failed(error, letGo);
        if (letGo) settle(goal, owed, false); else stuck.add(aboutOf(owed));
      }
    }
    return stuck.size > 0;
  } finally { sending.delete(goal); }
}
