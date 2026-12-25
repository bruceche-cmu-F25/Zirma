/** The goals' operations (modules/goals), as this folder's pages run them: what one made (a goal's `id`, a `page`), the
 * history `entry` that takes it back, how many automations stopped or went on with it, or the place and the folders a
 * group had. A no is thrown (`ApiError`, docs/design/refusals.md §3.3), for the caller to
 * tell like any other failure. */
import { useCallback } from "react";
import type { GoalOp } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";

interface GoalAnswer { id?: string; page?: string; entry?: string | null; stopped?: number; started?: number; at?: number; goals?: string[] }

export function useGoalOp(): (op: GoalOp, input: unknown) => Promise<GoalAnswer> {
  const api = useClient();
  return useCallback(async (op, input) => ((await api.op(op, input)).result ?? {}) as GoalAnswer, [api]);
}
