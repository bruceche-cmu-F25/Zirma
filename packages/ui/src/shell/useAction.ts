/** One request at a time from a control that stays busy until it answers (errors.md §4.1): the control's problem line
 * is cleared as the request starts and gets the failure, a refusal included. `act` answers whether it worked and never
 * fails, so a caller can `void act(…)`. Work that should follow success goes inside `work`, after its await. */
import { useState } from "react";

export interface Action {
  busy: boolean;
  act(work: () => Promise<unknown>): Promise<boolean>;
}

export function useAction(onProblem: (problem: unknown) => void): Action {
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    onProblem(null);
    try { await work(); return true; } catch (reason) { onProblem(reason); return false; } finally { setBusy(false); }
  };
  return { busy, act };
}
