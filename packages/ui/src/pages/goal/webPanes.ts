/** The web pages of a goal in the Mac app's browser panes (docs/design/desk.md §17.5, dev-terminal-browser.md §5.1).
 * Each link has a pane of its own, so its history, its scroll and a form half filled in are as they were when it is come
 * back to. The app says which panes stay loaded; here is which pane a link has, and when it needs none any more.
 *
 * Without such panes (another device, an app from before there were several) a web page is a card (WebSheet.tsx), and a
 * link pressed opens in the user's browser. */
import { useEffect } from "react";
import { browserPane, desktop, type BrowserPane } from "../../desktop.ts";
import { everyItem, isWeb, type MiddleState } from "./middle.ts";

export const hasPanes = !!desktop?.browser?.close;

/** The name of a link's pane. An address may be far longer than a pane's name, so it is told by a number made from it:
 * two that got the same one would only share a history. */
export function paneId(goal: string, item: string): string {
  let hash = 5381;
  for (let at = 0; at < item.length; at++) hash = ((hash << 5) + hash + item.charCodeAt(at)) | 0;
  return `goal.${goal}.${(hash >>> 0).toString(36)}`;
}
export const paneOf = (goal: string, item: string): BrowserPane | undefined => (hasPanes ? browserPane(paneId(goal, item)) : undefined);

/** The links that had a pane in each goal since this window was opened. */
const opened = new Map<string, Set<string>>();
/** Closes the pane of a link nothing leads to any more: it is not the goal's (`theirs`), not out, and in none of the
 * views ‹ › go back to. `theirs` is null until the goal's lists are read. */
export function usePanesClosed(goal: string, middle: MiddleState, theirs: ((item: string) => boolean) | null): void {
  useEffect(() => {
    if (!hasPanes || !theirs) return;
    const named = new Set(everyItem(middle)), had = opened.get(goal) ?? new Set<string>();
    for (const item of had) if (!named.has(item) && !theirs(item)) { had.delete(item); paneOf(goal, item)?.close(); }
    for (const one of [middle.left, middle.right]) if (one && isWeb(one.page)) had.add(one.page);
    opened.set(goal, had);
  }, [goal, middle, theirs]);
}
