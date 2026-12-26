/** The middle of an open goal in the page (docs/design/desk.md §17.4): what is out, as middle.ts has it, stored on this
 * device and said in the address. A change is drawn at once and the address made to follow; an address come from elsewhere
 * is followed by the middle. What is no longer in the notes leaves it, but never a page whose words may not be saved. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import type { GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { itemAddress, pageAt, type GoalPlace } from "../../modules.ts";
import { useTell } from "../../shell/Tell.tsx";
import type { PageBar } from "../../shell/page.ts";
import type { NotesShared } from "../note/Notes.tsx";
import { asMain } from "./benchBook.ts";
import { arrived, back, everyItem, forward, inUse, storeMiddle, movedTo, placesMoved, readMiddle, remembered, stillThere, webItem, type MiddleState } from "./middle.ts";

const PAGE = "goal.home";
/** How long a sheet the middle opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;
/** How long a page made, renamed or moved here a moment ago counts as there while no list has it yet. */
const KNOWN_MS = 5000;

export type Change = (state: MiddleState) => MiddleState;

export interface Middle {
  state: MiddleState;
  /** What the address names; null on the overview. */
  named: string | null;
  /** A change to what is out. `step`: the view it replaces is kept for ‹ (not for what the notes did by themselves). */
  apply(change: Change, step?: boolean): void;
  /** The same for an address that names no one item: whatever comes of it, the address says it from then on. */
  arrive(change: Change): void;
  /** What is out as of now, a change made a moment ago included: for what comes later than the press that asked for it. */
  now(): MiddleState;
  /** Whether a page is in the notes, or was made or renamed here a moment ago. */
  there(page: string): boolean;
  /** A page moved or renamed, with the pages under it: what is out follows it, and what ‹ › go back to. */
  moved(from: string, to: string): void;
  /** Each sheet's way to save its words now. */
  holds: Map<number, () => Promise<boolean>>;
  flush(): Promise<boolean>;
  /** Goes elsewhere, once every sheet has its words saved. */
  leave(then: () => void): void;
}

/** The middle with the conversation that is the main thread by now said to be that, wherever it was named by its id. */
const withThread = (state: MiddleState, thread: string | null): MiddleState =>
  everyItem(state).reduce((next, one) => { const main = asMain(thread)(one); return main === one ? next : movedTo(next, one, main); }, state);
/** The address of what is in use. */
const addressOf = (goal: GoalSummary, state: MiddleState) => { const used = inUse(state); return used === null ? goal.id : itemAddress(goal, used); };

export function useMiddle({ goal, thread, where, pages, covers, shared, bar, go }: {
  goal: GoalSummary;
  /** The conversation its main thread is by now; null until it is known, or while there is none. */
  thread: string | null;
  where: GoalPlace;
  pages: readonly NotePage[] | undefined; covers: ReadonlySet<string>; shared: NotesShared;
  bar: PageBar | null;
  go(page: string, item?: string): void;
}): Middle {
  const tell = useTell();
  const written = (where.web && webItem(where.web)) ?? where.chat ?? pageAt(goal, where), named = written && asMain(thread)(written);
  // An address of a workbench, or of what was open last, names no one item: Inside lays it out, and the address then
  // says what is in use.
  const pending = where.open && (written === null || !!where.benchId);
  const [state, setState] = useState<MiddleState>(() => {
    const stored = readMiddle(goal.id);
    return pending ? stored : arrived(stored, named);
  });
  const [had, setHad] = useState({ named, folder: goal.folder });
  if (had.folder !== goal.folder || (!pending && had.named !== named)) {
    // The goal renamed: its folder has another name, and every page in it.
    setHad({ named, folder: goal.folder });
    setState((before) => { const was = withThread(movedTo(before, had.folder, goal.folder), thread); return pending ? was : remembered(was, arrived(was, named)); });
  }
  const latest = useRef({ state, named });
  latest.current = { state, named };
  // An answer to where a question went comes after it was sent: by then the user may have left.
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  useEffect(() => storeMiddle(goal.id, state), [goal.id, state]);

  const apply = useCallback((change: Change, step = true) => {
    if (left.current) return;
    const was = latest.current, changed = change(was.state), next = step ? remembered(was.state, changed) : changed;
    if (next === was.state) return;
    latest.current = { ...was, state: next };
    setState(next);
    if (inUse(next) !== was.named) go(PAGE, addressOf(goal, next));
  }, [go, goal]);
  const arrive = useCallback((change: Change) => {
    if (left.current) return;
    apply(change);
    go(PAGE, addressOf(goal, latest.current.state));
  }, [apply, go, goal]);
  useEffect(() => apply((was) => withThread(was, thread), false), [thread, apply]);
  useEffect(() => { if (!pending && written !== named && named) go(PAGE, itemAddress(goal, named)); }, [pending, written, named, goal, go]);

  // The app's ‹ › go back through what the middle showed, then on to the page before.
  const stepBack = state.past.length > 0, stepOn = state.ahead.length > 0;
  useEffect(() => {
    if (!bar) return;
    bar.steps({ back: stepBack ? () => apply(back) : undefined, forward: stepOn ? () => apply(forward) : undefined });
    return () => bar.steps(null);
  }, [bar, stepBack, stepOn, apply]);

  // What is no longer in the notes leaves the middle. A sheet stays: it may hold words not saved yet, and says itself what
  // happened to its page. Only the sheets this opened with (as it was left, or as the address named) are let go when their
  // page is not there, and only after a moment: a page moved here a moment ago is named by the address before any list has
  // it.
  const listed = useMemo(() => new Set((pages ?? []).filter((one) => !covers.has(one.id)).map((one) => one.id)), [pages, covers]);
  const there = useCallback((page: string) => listed.has(page) || Date.now() - (shared.known.get(page) ?? 0) < KNOWN_MS, [listed, shared]);
  const unsure = useRef<Set<number> | null>(null);
  unsure.current ??= new Set([state.left, state.right].flatMap((one) => (one ? [one.key] : [])));
  const since = useRef(Date.now());
  const settle = useCallback(() => {
    if (!pages) return;
    const waiting = unsure.current!, late = Date.now() - since.current >= UNSURE_MS;
    apply((was) => {
      for (const one of [was.left, was.right]) if (one && listed.has(one.page)) waiting.delete(one.key);
      return stillThere(was, there, (one) => !waiting.has(one.key) || !late);
    }, false);
  }, [pages, listed, there, apply]);
  useEffect(settle, [settle]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  // Once the wait is over, a last look, in case no list came since (just after it, so it counts as late).
  useEffect(() => { const timer = setTimeout(() => settleNow.current(), UNSURE_MS + 100); return () => clearTimeout(timer); }, []);

  const folder = useRef(goal.folder);
  useEffect(() => { if (folder.current !== goal.folder) placesMoved(goal.id, folder.current, goal.folder); folder.current = goal.folder; }, [goal.id, goal.folder]);

  const [holds] = useState(() => new Map<number, () => Promise<boolean>>());
  const flush = useCallback(() => Promise.all([...holds.values()].map((save) => save())).then((saved) => saved.every(Boolean)), [holds]);
  const asked = useRef(0);
  const leave = useCallback((then: () => void) => {
    const ticket = ++asked.current;
    flush().then((saved) => {
      if (left.current || ticket !== asked.current) return;
      if (saved) then(); else tell.say({ text: t("desks.draft") });
    }, (error: unknown) => tell.failed(error));
  }, [flush, tell]);
  const moved = useCallback((from: string, to: string) => {
    placesMoved(goal.id, from, to);
    // The home node's lists follow a moment later: until then the old name is not taken for a page that is gone, nor the
    // new one for a page that is not there.
    for (const one of everyItem(latest.current.state)) if (one === from || one.startsWith(`${from}/`)) { shared.known.set(one, Date.now()); shared.known.set(to + one.slice(from.length), Date.now()); }
    apply((was) => movedTo(was, from, to), false);
  }, [apply, goal.id, shared]);
  const now = useCallback(() => latest.current.state, []);
  return { state, named, apply, arrive, now, there, moved, holds, flush, leave };
}
