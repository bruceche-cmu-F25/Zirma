/** A folder put away and put back (docs/design/desk.md §17.1), from its own menu, from the page of those put away, or from
 * its card: each is said once, with how many automations stopped or went on with it, and can be taken back there. */
import { useMemo } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { useTell } from "../../shell/Tell.tsx";
import { useGoalOp } from "./goalOp.ts";

type Named = Pick<GoalSummary, "id" | "name">;

export function useArchiving(): { archive(goal: Named): Promise<boolean>; putBack(goal: Named): Promise<boolean> } {
  const op = useGoalOp(), tell = useTell();
  return useMemo(() => {
    const archive = async ({ id, name }: Named) => {
      try {
        const { stopped: n = 0 } = await op("goal.archive", { id });
        tell.say({ text: t(n ? "shelf.archived.stopped" : "shelf.archived.said", { name, n }), undo: () => void putBack({ id, name }) });
        return true;
      } catch (error) { tell.failed(error); return false; }
    };
    const putBack = async ({ id, name }: Named) => {
      try {
        const { started: n = 0 } = await op("goal.unarchive", { id });
        tell.say({ text: t(n ? "shelf.back.started" : "shelf.back.said", { name, n }), undo: () => void archive({ id, name }) });
        return true;
      } catch (error) { tell.failed(error); return false; }
    };
    return { archive, putBack };
  }, [op, tell]);
}
