/** The tidying line at the top of the open page (docs/design/notes-zirma.md 2.2), apart from the page that draws it.
 * The home node's list of tidyings says what is running and what is done; this window knows a few things before the
 * list does (a tidying just asked for, words just pasted, a page the assistant just made) and puts each down once the
 * list has overtaken it. The rules are plain functions, read by a test without React; `useTidying` holds the state. */
import { ASSISTANT_ACTOR } from "@zirma/protocol";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CoreEvent, Run } from "@zirma/protocol";
import type { TidyState } from "@zirma/module-notes/types";
import { useTransient } from "../../transient.ts";
import type { Pasted } from "./Tidy.tsx";
import type { Material } from "./square.ts";

/** A tidying the open page goes after, and the page it was on when last seen there. */
export interface Followed { id: string; page: string }
/** A tidying asked for here; `id` once the home node has answered. Until its list carries it, the line says running. */
export interface Starting { page: string; id: string | null }

/** Which tidying the open page follows: the one on it now; else the one it followed while that was still on this
 * page, so that a tidying which gave the page its name can be followed to it. The same object when nothing changed. */
export function followTidy(tidy: TidyState | null, followed: Followed | null, at: string | null): Followed | null {
  if (tidy) return followed?.id === tidy.id && followed.page === tidy.page ? followed : { id: tidy.id, page: tidy.page };
  return followed?.page === at ? followed : null;
}

/** The followed tidying, now under another name than the open page's: the page was renamed by it. */
export function renamedBy(tidyAll: readonly TidyState[], followed: Followed | null, at: string | null): TidyState | undefined {
  return at && followed?.page === at ? tidyAll.find((one) => one.id === followed.id && one.page !== at) : undefined;
}

/** What the home node's list has overtaken: a start it now carries, and pages offered for tidying that were tidied
 * (done, or held for the user's yes). */
export function overtaken(tidyAll: readonly TidyState[], starting: Starting | null, offers: Readonly<Record<string, Pasted>>): { started: boolean; tidied: string[] } {
  return {
    started: !!starting?.id && tidyAll.some((one) => one.id === starting.id),
    // A page's last tidying, finished or waiting, when it is not the one the page had already when the offer was made
    // (a file put in after a tidying was taken back is offered all the same).
    tidied: [...new Map(tidyAll.map((one) => [one.page, one])).values()]
      .filter((one) => (one.state === "done" || one.state === "held") && offers[one.page] && offers[one.page].after !== one.id).map((one) => one.page),
  };
}

/** A file's name, from the path it is kept at. */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** An answer Zirma put into a page from here (「放进这一页」, notes-agent.md §3.4), or wrote into it when asked in
 * words: the change in its history, to take back; the words it added, to tidy the page with; and whether the page
 * had no words before (it drafted it). */
export interface PutFor { page: string; entry: string; added?: number; text?: string; drafted?: boolean }

/** The one line at the top of the open page (Tidy.tsx `TidyLine`): which of its kinds, and what that one says. */
export type TopLine =
  | { kind: "running"; merging: boolean; explaining?: string }
  | { kind: "done" | "held" | "failed"; tidy: TidyState }
  | { kind: "note"; text: string }
  | { kind: "drafted" | "put"; put: PutFor }
  | { kind: "keep"; material: Material }
  | { kind: "found"; id: string; n: number }
  | { kind: "made"; pasted: boolean }
  | { kind: "offer"; pasted: Pasted };

/** Which line is at the top of the open page `at`, or none: one at a time. What the home node knows comes first (a
 * tidying running, done, held for a yes, or failed); then what this window knows, newest kind first (a line said
 * once, an answer put in, a material dropped to keep, an offer Zirma found and the user set aside, a page Zirma just
 * made, something pasted to tidy). */
export function topLine(at: string, now: {
  tidy: TidyState | null;
  starting: Starting | null;
  /** The tidying that renamed the open page: it is followed there, so its start says nothing here. */
  renamed: TidyState | undefined;
  offers: Readonly<Record<string, Pasted>>;
  note: { page: string; text: string } | null;
  put: PutFor | null;
  /** Materials dropped on pages, waiting for what to keep of them; asked about only where there is a bar to ask in. */
  toKeep: Readonly<Record<string, Material>>;
  bar: boolean;
  /** What Zirma found to bring into the page (notesModel.ts `proposedOffer`), and whether the user set it aside. */
  found: { id: string; things: readonly unknown[] } | null;
  foundAside: { id: string; decided: boolean } | null;
  madeFor: { page: string; pasted: boolean } | null;
}): TopLine | null {
  const { tidy, put, found } = now;
  const offered = now.offers[at];
  if (tidy?.state === "running" || (now.starting?.page === at && !now.renamed)) {
    return {
      kind: "running", merging: !!(tidy?.material || tidy?.pasted || offered?.file || offered?.added !== undefined),
      explaining: tidy?.mode === "explain" && tidy.material ? fileName(tidy.material) : !tidy && offered?.explain ? offered.file?.name : undefined,
    };
  }
  if (tidy?.state === "done" || tidy?.state === "held" || tidy?.state === "failed") return { kind: tidy.state, tidy };
  if (now.note?.page === at) return { kind: "note", text: now.note.text };
  if (put?.page === at) return { kind: put.drafted ? "drafted" : "put", put };
  const material = now.toKeep[at];
  if (material && now.bar) return { kind: "keep", material };
  if (found && now.foundAside?.id === found.id && !now.foundAside.decided) return { kind: "found", id: found.id, n: found.things.length };
  if (now.madeFor?.page === at) return { kind: "made", pasted: now.madeFor.pasted };
  if (offered) return { kind: "offer", pasted: offered };
  return null;
}

/** A turn asked from a page that shows the notes: the notes' own page, or another module's page that shows them (a
 * long-term thing's desk, whose sheets are pages of the notes: ViewContext.things; workbench.md §16.6). */
export const askedOfNotes = (run: Run): boolean => run.context?.view === "note.list" || run.context?.things === "note";

/** Pages the assistant made from what was said in the bar under the notes page, as the turns' receipts tell. */
export function madeFromNotes(runs: readonly Run[] | undefined, receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined): CoreEvent[] {
  return (runs ?? []).filter(askedOfNotes)
    .flatMap((run) => (receipts?.[run.id] ?? []).filter((event) => event.kind === "note.created" && event.actor === ASSISTANT_ACTOR));
}

/** What the assistant wrote into a page the user has (note_put) in a turn asked on the notes page, as the turns'
 * receipts tell: the page, the change in its history, and whether the page had no words before (it drafted it). */
export interface Written { id: string; page: string; entry: string; drafted: boolean }

export function writtenFromNotes(runs: readonly Run[] | undefined, receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined): Array<Written & { at: string }> {
  return (runs ?? []).filter(askedOfNotes)
    .flatMap((run) => (receipts?.[run.id] ?? []).filter((event) => event.kind === "note.edited" && event.actor === ASSISTANT_ACTOR && (event.payload.summary === "put" || event.payload.summary === "merged") && typeof event.payload.entry === "string"))
    .map((event) => ({ id: event.id, at: event.at, page: String(event.payload.page), entry: String(event.payload.entry), drafted: event.payload.drafted === true }));
}

/** Calls `onWritten` with what the assistant has just written into a page from the bar or the panel (notes-agent.md
 * §3.3: 「Zirma 起草了这一页 · 撤回」). As for pages made: only the last minute counts, not what was there at first. */
export function useWrittenFromNotes(runs: readonly Run[] | undefined, receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined, onWritten: (written: Written) => void): void {
  const seen = useRef<Set<string> | null>(null);
  const written = useEffectEvent(onWritten);
  useEffect(() => {
    const events = writtenFromNotes(runs, receipts);
    if (!seen.current) { seen.current = new Set(events.map((event) => event.id)); return; }
    const was = seen.current;
    const fresh = events.filter((event) => !was.has(event.id) && Date.now() - Date.parse(event.at) < 60_000);
    for (const event of events) was.add(event.id);
    const last = fresh.at(-1);
    if (last) written(last);
  }, [runs, receipts]);
}

/** Calls `onMade` with the page the assistant has just made from the bar. What was there when the notes page first
 * looked is not new, nor is an older turn read in later (a conversation scrolled back): only the last minute counts. */
export function useMadeFromNotes(runs: readonly Run[] | undefined, receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined, onMade: (page: string) => void): void {
  const seen = useRef<Set<string> | null>(null);
  const made = useEffectEvent(onMade);
  useEffect(() => {
    const events = madeFromNotes(runs, receipts);
    if (!seen.current) { seen.current = new Set(events.map((event) => event.id)); return; }
    const was = seen.current;
    const fresh = events.filter((event) => !was.has(event.id) && Date.now() - Date.parse(event.at) < 60_000);
    for (const event of events) was.add(event.id);
    const page = String(fresh.at(-1)?.payload.page ?? "");
    if (page) made(page);
  }, [runs, receipts]);
}

export interface Tidying {
  /** The newest tidying on the open page, as the home node has it. */
  tidy: TidyState | null;
  /** The tidying the open page followed, now under the page's new name. */
  renamed: TidyState | undefined;
  starting: Starting | null;
  setStarting(starting: Starting | null): void;
  /** Goes after this tidying from now on: one that finishes quickly may come back already under a new name. */
  follow(followed: Followed): void;
  /** Pages something was pasted into while they were empty: each may be tidied, until the user says no. */
  offers: Readonly<Record<string, Pasted>>;
  /** Offers to tidy a page, or (null) takes the offer back. */
  offer(page: string, pasted: Pasted | null): void;
  /** What was last pasted into a page, kept after its offer is gone: a tidying taken back offers it again. */
  pasted(page: string): Pasted | undefined;
  /** A line the page says once instead of tidying (the web is off for a page that is only an address). */
  note: { page: string; text: string } | null;
  setNote(note: { page: string; text: string } | null): void;
  /** The page the assistant just made from what was said in the bar, and whether pasted words went with it. */
  madeFor: { page: string; pasted: boolean } | null;
  setMadeFor(made: { page: string; pasted: boolean } | null): void;
}

export function useTidying({ at, tidyAll, close, onRenamed }: {
  /** The open page, or null on Recent. */
  at: string | null;
  tidyAll: readonly TidyState[];
  /** Puts away a tidying's line on the home node. */
  close(id: string): void;
  /** The open page `from` was given another name by its tidying: the window goes with it. */
  onRenamed(from: string, to: string): void;
}): Tidying {
  const tidy = at ? tidyAll.findLast((one) => one.page === at) ?? null : null;
  const [followed, setFollowed] = useState<Followed | null>(null);
  const [starting, setStarting] = useTransient<Starting>(8000);
  const [offers, setOffers] = useState<Record<string, Pasted>>({});
  const pastedInto = useRef(new Map<string, Pasted>());
  const [note, setNote] = useState<{ page: string; text: string } | null>(null);
  const [madeFor, setMadeFor] = useState<{ page: string; pasted: boolean } | null>(null);

  // What the home node's list now says is put down while rendering, so no frame shows it twice
  // (react.dev, "Adjusting some state when a prop changes").
  const following = followTidy(tidy, followed, at);
  if (following !== followed) setFollowed(following);
  const { started, tidied } = overtaken(tidyAll, starting, offers);
  if (started) setStarting(null);
  if (tidied.length) setOffers((was) => Object.fromEntries(Object.entries(was).filter(([page]) => !tidied.includes(page))));
  const renamed = renamedBy(tidyAll, following, at);

  const goWith = useEffectEvent(onRenamed);
  const renamedTo = renamed?.page;
  // Renamed is only ever the open page (`renamedBy`), so `at` is the name it had.
  const renamedFrom = renamed ? at : null;
  useEffect(() => { if (renamedFrom && renamedTo) goWith(renamedFrom, renamedTo); }, [renamedFrom, renamedTo]);

  // Leaving a page, the line a finished tidying left there goes with it, and so do this window's own lines about it.
  // `ended` is the last commit's: a cleanup runs before the effects of the commit that made it run.
  const ended = tidy && (tidy.state === "done" || tidy.state === "failed") ? tidy : null;
  const lastEnded = useRef<TidyState | null>(null);
  useEffect(() => { lastEnded.current = ended; }, [ended]);
  const closeLine = useEffectEvent(close);
  useEffect(() => () => {
    if (at && lastEnded.current?.page === at) closeLine(lastEnded.current.id);
    setNote(null);
    setMadeFor((was) => (was?.page === at ? null : was));
  }, [at]);

  return {
    tidy, renamed, starting, setStarting, follow: setFollowed, offers,
    offer: (page, pasted) => {
      if (pasted) pastedInto.current.set(page, pasted);
      const after = tidyAll.findLast((one) => one.page === page)?.id ?? null;
      setOffers((was) => { const next = { ...was }; if (pasted) next[page] = { ...pasted, after }; else delete next[page]; return next; });
    },
    pasted: (page) => pastedInto.current.get(page),
    note, setNote, madeFor, setMadeFor,
  };
}
