/** Dragging a folder about the shelf (docs/design/desk.md §17.1): among the others of its row, or over to another group.
 * Past a few pixels a likeness of it follows the pointer, and the folder itself, faint, stands where it would land: the
 * rows are laid out with it there, so they grow and wrap as they will, and the others slide to their places. Letting go
 * puts it there and hands the rows over once, also when the shelf goes away on the way; Escape puts it back. Near the top or the foot of the page the page scrolls.
 * A mouse or a pen: a finger on the shelf scrolls it, and the folder's own menu moves it there. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { orderOf, sameRows, withMoved, type Row } from "./shelfRows.ts";

/** How far a press travels before it is a drag and not a click. */
const START_PX = 6;
/** How long the likeness takes to its place once let go (goals.css gives the same time to `drop`), and the others to
 * theirs. */
const SETTLE_MS = 200, SHIFT_MS = 240;
/** How near the page's edge it scrolls, and how far each frame. */
const EDGE_PX = 48, SCROLL_PX = 9;
/** Half the room between two rows of folders: over it, a folder is still beside those of the row it is nearest. */
const HALF_GAP = 15;

export interface ShelfDrag {
  /** The element that holds the rows (each marked `data-row`, its place among them) and is what they are placed by. */
  shelf: RefObject<HTMLDivElement | null>;
  /** The rows as they are to be drawn. */
  rows: readonly Row[];
  /** The folder that is being dragged. */
  held: string | null;
  /** A press on the folder `id`: the start of a drag, if it travels. */
  press(event: ReactPointerEvent<HTMLElement>, id: string): void;
  /** Whether this click is the end of a drag (and so opens nothing): letting go makes one, also long after Escape. */
  dragged(click: { detail: number }): boolean;
}

const still = matchMedia("(prefers-reduced-motion: reduce)");

export function useShelfDrag(rows: readonly Row[], onPlaced: (rows: readonly Row[], id: string) => void): ShelfDrag {
  const shelf = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<{ id: string; rows: readonly Row[] } | null>(null);
  const latest = useRef({ rows, onPlaced });
  latest.current = { rows, onPlaced };
  /** Ends the drag under way at once: everything goes back, or, once let go, the rows are handed over. */
  const stop = useRef<(() => void) | null>(null);
  /** The last press became a drag. The next one starts over. */
  const wasDrag = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const press = useCallback((event: ReactPointerEvent<HTMLElement>, id: string) => {
    wasDrag.current = false;
    const box = shelf.current, folder = event.currentTarget.closest<HTMLElement>("[data-id]");
    const from = latest.current.rows;
    if (event.button !== 0 || event.pointerType === "touch" || stop.current || !box || !folder || (from.length < 2 && orderOf(from).length < 2)) return;
    const x0 = event.clientX, y0 = event.clientY, pointer = event.pointerId;
    const scroller = box.closest<HTMLElement>(".gl-scroll");
    let now = from, x = x0, y = y0, frame = 0, timer = 0;
    let likeness: HTMLElement | null = null, start = folder.getBoundingClientRect();

    const folders = () => [...box.querySelectorAll<HTMLElement>("[data-id]")];
    /** Where the page lays a folder out, whatever way it is still sliding there. */
    const placeOf = (one: HTMLElement) => {
      const base = box.getBoundingClientRect();
      return { left: base.left + one.offsetLeft, top: base.top + one.offsetTop, width: one.offsetWidth, height: one.offsetHeight };
    };
    const draw = (next: readonly Row[]) => {
      const were = new Map(folders().map((one) => [one.dataset.id, one.getBoundingClientRect()]));
      now = next;
      flushSync(() => setDrag({ id, rows: next }));
      if (still.matches) return;
      const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease") || "ease";
      for (const one of folders()) {
        for (const slide of one.getAnimations()) if (slide.id === "gl-shift") slide.cancel();
        const was = were.get(one.dataset.id), to = one.getBoundingClientRect();
        if (one.dataset.id === id || !was || (was.left === to.left && was.top === to.top)) continue;
        one.animate([{ translate: `${was.left - to.left}px ${was.top - to.top}px` }, { translate: "0 0" }], { id: "gl-shift", duration: SHIFT_MS, easing });
      }
    };
    /** The row its middle is over, or nearest to, and the place in it: after those before its middle as one reads. Over
     * the first group's name or above it, it is in no group. */
    const aim = () => {
      const cx = start.left + start.width / 2 + x - x0, cy = start.top + start.height / 2 + y - y0;
      const sections = [...box.querySelectorAll<HTMLElement>("[data-row]")];
      const far = (one: HTMLElement) => { const at = one.getBoundingClientRect(); return Math.max(at.top - cy, cy - at.bottom, 0); };
      const nearest = sections.reduce<HTMLElement | null>((best, one) => (!best || far(one) < far(best) ? one : best), null);
      const row = nearest && now[Number(nearest.dataset.row)];
      if (!nearest || !row) return;
      const name = nearest === sections[0] ? nearest.querySelector("h2") : null;
      if (name && cy < name.getBoundingClientRect().bottom) { if (row.group !== null) land(null, 0); return; }
      const before = [...nearest.querySelectorAll<HTMLElement>("[data-id]")].filter((one) => {
        if (one.dataset.id === id) return false;
        const at = placeOf(one);
        return cy > at.top + at.height + HALF_GAP || (cy >= at.top - HALF_GAP && cx > at.left + at.width / 2);
      });
      land(row.group, before.length);
    };
    const land = (group: string | null, at: number) => {
      const next = withMoved(now, id, group, at);
      if (!sameRows(next, now)) draw(next);
    };
    const begin = () => {
      start = folder.getBoundingClientRect();
      likeness = document.createElement("div");
      // As a row of its own, for the sizes a folder has from its row.
      likeness.className = "gl-folders gl-held";
      likeness.inert = true;
      Object.assign(likeness.style, { left: `${start.left}px`, top: `${start.top}px`, width: `${start.width}px`, height: `${start.height}px` });
      likeness.append(folder.cloneNode(true));
      document.body.append(likeness);
      setDrag({ id, rows: now });
      const tick = () => {
        frame = requestAnimationFrame(tick);
        const edge = scroller?.getBoundingClientRect();
        if (!scroller || !edge) return;
        const by = y < edge.top + EDGE_PX ? -SCROLL_PX : y > edge.bottom - EDGE_PX ? SCROLL_PX : 0, was = scroller.scrollTop;
        if (by) scroller.scrollTop += by;
        if (scroller.scrollTop !== was) aim();
      };
      frame = requestAnimationFrame(tick);
    };
    const unhook = () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key, true);
    };
    const clear = () => { clearTimeout(timer); likeness?.remove(); stop.current = null; setDrag(null); };
    /** Let go, or put back by Escape: the likeness goes to where the folder stands, then the rows are handed over. */
    const settle = (put: readonly Row[]) => {
      unhook();
      if (!likeness) { stop.current = null; return; }
      wasDrag.current = true;
      if (!sameRows(put, now)) draw(put);
      const stands = folders().find((one) => one.dataset.id === id), to = stands ? placeOf(stands) : start;
      likeness.dataset.drop = "";
      likeness.style.translate = `${to.left - start.left}px ${to.top - start.top}px`;
      const over = () => { clear(); if (!sameRows(put, from)) latest.current.onPlaced(put, id); };
      stop.current = over;
      timer = window.setTimeout(() => flushSync(over), still.matches ? 0 : SETTLE_MS);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      x = e.clientX;
      y = e.clientY;
      if (!likeness) { if (Math.hypot(x - x0, y - y0) < START_PX) return; begin(); }
      likeness!.style.translate = `${x - x0}px ${y - y0}px`;
      aim();
    };
    const up = (e: PointerEvent) => { if (e.pointerId === pointer) settle(now); };
    const cancel = (e: PointerEvent) => { if (e.pointerId === pointer) settle(from); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && likeness) { e.preventDefault(); e.stopPropagation(); settle(from); } };
    stop.current = () => { unhook(); clear(); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", key, true);
  }, []);

  // A click of the keyboard's has no press before it, and says so (`detail` 0).
  const dragged = useCallback((click: { detail: number }) => click.detail !== 0 && wasDrag.current, []);
  return { shelf, rows: drag?.rows ?? rows, held: drag?.id ?? null, press, dragged };
}
