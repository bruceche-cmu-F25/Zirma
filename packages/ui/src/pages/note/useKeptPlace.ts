/** A page on a Desk opens where it was read and written (docs/design/desk.md §3.2 step 2, §9): where it stands is kept
 * as it is scrolled and written in, and when the page is drawn again it goes back there. Not where a link, a to-do or
 * Zirma's words ask to be shown: those are brought into view instead. */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { EditorHandle } from "./NoteEditor.tsx";
import type { NotePlace } from "./place.ts";

/** Where a Desk keeps each page's place: its own for each thing. */
export interface PlaceKeeper { read(page: string): NotePlace | null; keep(page: string, place: NotePlace): void }

/** How long a page's blocks are waited for to be drawn and to stop growing (pictures, embeds). */
const SETTLE_MS = 1200;

export function useKeptPlace({ keeper, page, scroller, editor, elsewhere, active }: {
  keeper: PlaceKeeper | undefined;
  /** The page shown, once its words are in the editor; null before. */
  page: string | null;
  scroller: RefObject<HTMLElement | null>;
  editor: RefObject<EditorHandle | null>;
  /** The page is opened to show something else (a heading, a to-do, words): it is not moved back. */
  elsewhere: boolean;
  /** The one in use on the Desk: the cursor put back is in it, so typing goes on there. */
  active: boolean;
}): void {
  const now = useRef({ keeper, elsewhere, active });
  now.current = { keeper, elsewhere, active };
  /** While going back: what scrolling that causes is not kept. */
  const going = useRef(false);

  // Back to where it was, once its blocks are drawn; again while the page grows under it, until it stops or the page is
  // scrolled by anything else (a wheel, the scroll bar, a key, a link brought into view): then it is left where it is.
  useEffect(() => {
    const { keeper: keeping, elsewhere: other } = now.current;
    const box = scroller.current;
    if (!keeping || !page || !box || other) return;
    const place = keeping.read(page);
    if (!place) return;
    going.current = true;
    let frame = 0, height = -1, still = 0, focused = false;
    /** Where this put the page last: scrolled from there by something else, it lets go. */
    let set: number | null = null;
    const ends = performance.now() + SETTLE_MS;
    const stop = () => { going.current = false; cancelAnimationFrame(frame); off(); };
    const off = () => { for (const kind of ["wheel", "touchstart", "keydown", "mousedown"] as const) box.removeEventListener(kind, stop); };
    for (const kind of ["wheel", "touchstart", "keydown", "mousedown"] as const) box.addEventListener(kind, stop, { passive: true });
    const step = () => {
      if (set !== null && Math.abs(box.scrollTop - set) > 1) { stop(); return; }
      const there = editor.current?.goTo(place, box) ?? false;
      set = box.scrollTop;
      if (there && place.caret && !focused && now.current.active && !hasFocus()) { focused = true; editor.current?.focusQuiet(); }
      still = there && box.scrollHeight === height ? still + 1 : 0;
      height = box.scrollHeight;
      if (still >= 3 || performance.now() > ends) { stop(); return; }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return stop;
  }, [page, scroller, editor]);

  // Kept as it changes: scrolled, clicked, typed in; and as the page is left (before its blocks are taken away).
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!page || !box) return;
    let timer = 0;
    const keep = () => {
      const keeping = now.current.keeper;
      if (!keeping || going.current) return;
      const place = editor.current?.placeIn(box);
      if (place) keeping.keep(page, place);
    };
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(keep, 250); };
    box.addEventListener("scroll", soon, { passive: true });
    box.addEventListener("keyup", soon);
    box.addEventListener("mouseup", soon);
    return () => {
      box.removeEventListener("scroll", soon);
      box.removeEventListener("keyup", soon);
      box.removeEventListener("mouseup", soon);
      window.clearTimeout(timer);
      keep();
    };
  }, [page, scroller, editor]);
}

/** Something is being typed in already (the ask bar, the side's search): the cursor is put back without taking the
 * keyboard from it. A button just pressed (the side's 「桌面」) is not. */
const hasFocus = () => { const at = document.activeElement; return !!at && at.matches("input, textarea, select, [contenteditable]:not([contenteditable=false])"); };
