/** A failure said where it happened, by a field, a card or a settings row that has its own line for it
 * (docs/design/errors.md §4.1). It is said like the bottom line says it (§4.3): our own words as they are, a
 * request's failure by its kind and code, and the home node's own words only in the tooltip (§5). */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTell } from "./Tell.tsx";
import { ProposalNotExecuted } from "../proposalResult.ts";
import { failureText } from "../failure.ts";

/** What to show for `problem`: nothing, our own words (a string), or a failure. */
export function said(problem: unknown): ReactNode {
  if (problem === null || problem === undefined || problem === "") return null;
  if (typeof problem === "string") return problem;
  const { text, detail } = failureText(problem);
  return detail ? <span title={detail}>{text}</span> : text;
}

/** A place's own failure line: set it to a caught failure, to words of our own, or to null to clear it. */
export function useProblem(): [ReactNode, (problem: unknown) => void] {
  const [problem, setProblem] = useState<unknown>(null);
  return [said(problem), setProblem];
}

/** A card's own failure line, for a card that can be put away while its request is on the way: what fails after that is
 * said on the bottom line, where there is still something to say it. `retry`: the same request again, as for
 * `Tell.failed`. */
export function useCardProblem(retry?: () => void): ReturnType<typeof useProblem> {
  const tell = useTell();
  const [problem, setProblem] = useProblem();
  const open = useRef(false);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  return [problem, (error) => {
    if (open.current) setProblem(error);
    else if (error !== null) tell.failed(error, { retry });
  }];
}

/** A decision removes its card from the next snapshot, sometimes before the HTTP
 * response arrives. Tell the result outside that card. Field errors stay in place. */
export function useDecisionProblem(): ReturnType<typeof useProblem> {
  const tell = useTell();
  const [problem, setProblem] = useProblem();
  return [problem, (error) => {
    if (error instanceof ProposalNotExecuted) tell.failed(error);
    else setProblem(error);
  }];
}
