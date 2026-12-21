import { useCallback, useRef } from "react";
import type { StateResponse } from "@zirma/protocol";
import { thingOf } from "../modules.ts";
import { availablePages, listedPages, type PageDef } from "../shell/pages.tsx";
import type { Mode } from "../shell/Topbar.tsx";
import { useRoute } from "../shell/useRoute.ts";

export type Route = ReturnType<typeof useRoute>;

export interface Pages {
  route: Route;
  /** Every page this home node has; `listed` are the ones the user has not hidden. */
  all: PageDef[];
  listed: PageDef[];
  /** The page on screen; undefined only when the node has none at all. */
  current: PageDef | undefined;
  /** The workspace the page on screen belongs to (Settings keeps the one it was opened from). */
  mode: Mode;
  /** The workspaces this home node has: daily always, Code and Goals when their pages exist. */
  modes: Mode[];
  /** To a workspace: the page it was last left on, else its first. */
  switchMode(next: Mode): void;
  goPage(key: string): void;
  /** From one page to another, and to one thing on it. An Inbox item goes the way a notification's does. */
  goTo(key: string, item?: string): void;
  /** Opens a waiting thing or a result in its card on Today. */
  showItem(item: string): void;
  clearItem(): void;
  /** The page has brought the thing it was sent to into view. */
  onFocused(): void;
}

/** Which page is on screen, and going from one to another. `revealPage` takes away whatever covers the page (a
 * phone's sheet), so that going somewhere always ends with the place in view. */
export function usePages(state: StateResponse, revealPage: () => void): Pages {
  const route = useRoute(revealPage);
  const go = route.go;
  // Every page can be opened; the sidebar and the dock list the ones the user has not hidden.
  const all = availablePages(state);
  const listed = listedPages(state, all);
  const current = all.find((page) => page.key === route.page) ?? all[0];

  const goPage = useCallback((key: string) => {
    go({ page: key, item: null });
    revealPage();
  }, [go, revealPage]);
  const showItem = useCallback((item: string) => {
    go({ page: "core.today", item });
    revealPage();
  }, [go, revealPage]);
  // A page of the notes that is in a long-term thing's folder opens in that thing's own place (docs/design/
  // workbench.md §3), from wherever it was asked for: a link, ⌘K, a to-do's source, the notes themselves.
  const latest = useRef(state);
  latest.current = state;
  const goTo = useCallback((key: string, item?: string) => {
    const thing = key === "note.list" && item ? thingOf(latest.current, item) : null;
    go(thing ? { page: "goal.home", item: thing.item } : { page: key, item: item ?? null });
    revealPage();
  }, [go, revealPage]);
  const clearItem = useCallback(() => { go({ item: null }); }, [go]);
  const onFocused = useCallback(() => {
    revealPage();
    go({ item: null });
  }, [go, revealPage]);

  // Settings keeps the current workspace. Each workspace remembers its last page.
  const pageMode: Mode | null = !current || current.group === "system" ? null : current.group === "dev" ? "dev" : current.group === "goals" ? "goals" : "daily";
  const lastMode = useRef<Mode>("daily");
  const lastPage = useRef<Record<Mode, string>>({ daily: "", dev: "", goals: "" });
  if (pageMode && current) { lastMode.current = pageMode; lastPage.current[pageMode] = current.key; }
  // In Goals, the folder list, Home and each desk share a page key. Keep their
  // location on a mode switch, including an intentional return to the list.
  const goalLocation = useRef<string | null>(null);
  if (pageMode === "goals") goalLocation.current = route.item === "new" ? null : route.item;
  const mode = pageMode ?? lastMode.current;
  const modes: Mode[] = ["daily", ...(all.some((page) => page.group === "dev") ? ["dev" as const] : []), ...(all.some((page) => page.group === "goals") ? ["goals" as const] : [])];
  const switchMode = (next: Mode) => {
    const first = listed.find((page) => (next === "daily" ? page.group === "today" || page.group === "work" || page.group === "modules" : page.group === next));
    const key = lastPage.current[next] || first?.key;
    if (key && next === "goals") goTo(key, goalLocation.current ?? undefined);
    else if (key) goPage(key);
  };

  return { route, all, listed, current, mode, modes, switchMode, goPage, goTo, showItem, clearItem, onFocused };
}
