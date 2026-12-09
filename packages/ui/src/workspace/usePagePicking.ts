/** The pages the next message is about (docs/design/notes-agent.md §3.5; shell/pagePick.ts): one set for the window,
 * which the bar and Zirma's panel both show and change, and which follows the open conversation: opening one that is
 * about some pages shows those, and the next message changes them for it only if the chips were changed. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Scope } from "../shell/about.ts";
import type { PageOffer, PagePick } from "../shell/pagePick.ts";

/** The most pages one message is about (core SCOPE_PAGES). */
export const PICK_MOST = 200;

export interface PagePicking extends PagePick {
  /** The page in view offers its pages. Answers with what takes the offer back: only this offer, not one a page
   * mounted since has made. */
  offerPages(offer: PageOffer): () => void;
  /** Puts these pages in as they are (the 规整 row in the notes tree); null takes them all out. */
  set(ids: readonly string[] | null): void;
}

export function usePagePicking({ selected, scope: open, pageKey, onCleared }: {
  selected: string | null;
  /** The open conversation's pages, if it is about some. */
  scope: Scope | null;
  pageKey: string | undefined;
  /** The last chip of a conversation about some pages was taken out: the next question is a new conversation. */
  onCleared(): void;
}): PagePicking {
  const [offer, setOffer] = useState<PageOffer | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [editing, setEditing] = useState<"bar" | "panel" | null>(null);
  const openKey = open ? open.pages.join("\n") : "";
  // A conversation about some pages opened: those. Left for one that is not: none. Between two that are not (a new
  // one just started with the pages picked, before its first turn is known) what is picked stays.
  const before = useRef("");
  useEffect(() => {
    if (openKey) setPicked(openKey.split("\n"));
    else if (before.current) setPicked([]);
    before.current = openKey;
  }, [selected, openKey]);
  // Another page: what was picked for a question not asked yet goes with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another page opens
  useEffect(() => { if (!openKey) setPicked([]); setEditing(null); }, [pageKey]);

  const set = useCallback((ids: readonly string[] | null) => {
    // Put in on purpose, maybe as the conversation about other pages is left: leaving it does not take these out.
    before.current = "";
    setPicked(ids ? [...new Set(ids)].slice(0, PICK_MOST) : []);
  }, []);
  const remove = useCallback((id: string) => {
    setPicked((was) => {
      const next = was.filter((one) => one !== id);
      if (!next.length && openKey) queueMicrotask(onCleared);
      return next;
    });
  }, [openKey, onCleared]);
  const toggle = useCallback((id: string) => {
    setPicked((was) => (was.includes(id) ? was.filter((one) => one !== id) : was.length >= PICK_MOST ? was : [...was, id]));
  }, []);
  const edit = useCallback((where: "bar" | "panel" | null) => {
    setEditing(where);
    // Picking starts with the page open now: a question asked here is about it too, unless its chip is taken out.
    if (where && offer?.at && offer.pages.some((page) => page.id === offer.at)) setPicked((was) => (was.length ? was : [offer.at!]));
  }, [offer]);
  const titleOf = useCallback((id: string) => offer?.pages.find((page) => page.id === id)?.title ?? id.split("/").pop() ?? id, [offer]);
  const scope = useMemo<Scope | null>(() => (picked.length && offer ? { title: offer.titleOf(picked), pages: [...picked] } : null), [picked, offer]);
  const offerPages = useCallback((made: PageOffer) => {
    setOffer(made);
    return () => setOffer((now) => (now === made ? null : now));
  }, []);
  return { offer, picked, scope, started: !!openKey, editing, edit, toggle, remove, titleOf, offerPages, set };
}
