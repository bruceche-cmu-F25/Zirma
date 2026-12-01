/** A failure said where it happened, by a field, a card or a settings row that has its own line for it
 * (docs/design/errors.md §4.1). It is said like the bottom line says it (§4.3): our own words as they are, a
 * request's failure by its kind and code, and the home node's own words only in the tooltip (§5). */
import { useState, type ReactNode } from "react";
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
