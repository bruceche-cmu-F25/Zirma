/** The goals' operations (modules/goals), as this folder's pages run them: what one made (a goal's `id`, a `page`) or
 * the history `entry` that takes it back. A no is thrown (`ApiError`, docs/design/refusals.md §3.3), for the caller to
 * tell like any other failure. */
import { useCallback } from "react";
import type { GoalOp } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";

export interface GoalAnswer { id?: string; page?: string; entry?: string | null }

export function useGoalOp(): (op: GoalOp, input: unknown) => Promise<GoalAnswer> {
  const api = useClient();
  return useCallback(async (op, input) => ((await api.op(op, input)).result ?? {}) as GoalAnswer, [api]);
}
