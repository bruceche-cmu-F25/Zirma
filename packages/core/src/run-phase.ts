/** The run phases and groups of the protocol (docs/design/core-state-rules.md §3.1) as SQL, for the queries that pick
 * runs by them. Made only from the protocol's constants, never from input, so each query stays one cached statement. */
import { RUN_STATES, runIs, type RunGroup, type RunPhase, type RunState } from "@zirma/protocol";

/** The states in any of these phases or groups. */
export function statesIn(...where: readonly (RunPhase | RunGroup)[]): RunState[] {
  return RUN_STATES.filter((state) => runIs(state, ...where));
}

/** `column IN (…)` for the states in any of these phases or groups: `inPhase("r.state", "going")`. */
export function inPhase(column: string, ...where: readonly (RunPhase | RunGroup)[]): string {
  const states = statesIn(...where);
  if (!states.length) throw new Error("No run state is in these phases");
  return `${column} IN (${states.map((state) => `'${state}'`).join(", ")})`;
}
