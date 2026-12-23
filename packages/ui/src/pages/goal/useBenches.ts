/** A goal's desks (benchBook.ts) in the page: the list as it is now, and what was done to it here sent to the home node. */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { GoalBench } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { booksVersion, deskBook, listed, onBooks, type GoalBenches } from "./benchBook.ts";
import { sendOwed } from "./benchSend.ts";
import type { Desks } from "./desks.ts";

export const useBooksVersion = (): number => useSyncExternalStore(onBooks, booksVersion);

export function useDeskBook(goal: GoalBenches): Desks {
  const version = useBooksVersion();
  return useMemo(() => deskBook(goal), [goal, version]);
}

/** Tried again after this long when it did not go through. */
const AGAIN_MS = 8000;

/** What was done to the goals' desks on this device, sent: when it is done, when the goals change, and again after a
 * while when it did not go through. A failure is said once a goal, not each time. */
export function useBenchesSent(goals: readonly GoalBenches[]): void {
  const api = useClient();
  const tell = useTell();
  const version = useBooksVersion();
  const [again, setAgain] = useState(0);
  const [said] = useState(() => new Set<string>());
  useEffect(() => { for (const goal of goals) listed(goal); }, [goals]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    for (const { id } of goals) {
      const failed = (error: unknown) => { if (!said.has(id)) { said.add(id); tell.failed(error); } };
      void sendOwed(id, async (op, input) => ((await api.op(op, input)).result ?? {}) as { benches?: GoalBench[] }, failed)
        .then((later) => { if (later) timer ??= setTimeout(() => setAgain((n) => n + 1), AGAIN_MS); });
    }
    return () => clearTimeout(timer);
  }, [goals, version, again, api, tell, said]);
}
