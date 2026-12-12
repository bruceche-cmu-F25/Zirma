/** Dragging one of a row of same-sized things among the others (the folders of long-term things, pages/goal/
 * Goals.tsx). Past a few pixels the thing follows the pointer, the others step aside to show where it would land,
 * and letting go puts it there. Each step is written straight to the elements' `translate`, not rendered; the new
 * order is handed over once, at the end. Escape puts it back. A mouse or a pen: a finger on the row scrolls the page.
 *
 * The row marks itself `data-sorting` and the thing `data-dragging` (`drop` once let go) for the styles: goals.css. */
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

/** How far a press travels before it is a drag and not a click. */
const START_PX = 6;
/** How long the thing takes to settle into its place once let go (goals.css gives the same time to `drop`). */
const SETTLE_MS = 200;

export interface Reorder {
  /** The row: the element that holds the things, each marked `data-id`. */
  row: RefObject<HTMLDivElement | null>;
  /** A press on the thing `id`: the start of a drag, if it travels. */
  press(event: ReactPointerEvent<HTMLElement>, id: string): void;
  /** Whether the click that follows a press was the end of a drag (and so opens nothing). Asked once per click. */
  dragged(): boolean;
}

export function useReorder(ids: readonly string[], onOrder: (ids: string[]) => void): Reorder {
  const row = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ ids, onOrder });
  latest.current = { ids, onOrder };
  /** Ends the drag under way, putting everything back. */
  const stop = useRef<(() => void) | null>(null);
  const wasDrag = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const press = useCallback((event: ReactPointerEvent<HTMLElement>, id: string) => {
    wasDrag.current = false;
    const grid = row.current, thing = event.currentTarget, order = latest.current.ids;
    const from = order.indexOf(id);
    if (event.button !== 0 || event.pointerType === "touch" || stop.current || !grid || from < 0 || order.length < 2) return;
    const x0 = event.clientX, y0 = event.clientY, pointer = event.pointerId;
    let things: HTMLElement[] = [], slots: DOMRect[] = [], to = from, active = false, timer = 0;

    /** Every other thing steps to where it would stand with the dragged one at `to`. */
    const makeRoom = () => {
      things.forEach((one, n) => {
        if (n === from) return;
        const at = from < to && n > from && n <= to ? n - 1 : to < from && n >= to && n < from ? n + 1 : n;
        one.style.translate = at === n ? "" : `${slots[at].left - slots[n].left}px ${slots[at].top - slots[n].top}px`;
      });
    };
    const unhook = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key);
    };
    /** Everything back where the page lays it out, with no movement of its own: the page draws the new order. */
    const clear = () => {
      clearTimeout(timer);
      delete grid.dataset.sorting;
      delete thing.dataset.dragging;
      for (const one of things) one.style.translate = "";
      stop.current = null;
    };
    /** Let go (or given up): the thing goes to its place, then the order is handed over. */
    const settle = (place: number) => {
      unhook();
      if (!active) { stop.current = null; return; }
      wasDrag.current = true;
      to = place;
      makeRoom();
      thing.dataset.dragging = "drop";
      thing.style.translate = `${slots[to].left - slots[from].left}px ${slots[to].top - slots[from].top}px`;
      stop.current = clear;
      timer = window.setTimeout(() => {
        clear();
        if (to === from) return;
        const next = [...order];
        next.splice(to, 0, ...next.splice(from, 1));
        latest.current.onOrder(next);
      }, SETTLE_MS);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (!active) {
        if (Math.hypot(dx, dy) < START_PX) return;
        things = order.flatMap((one) => { const found = grid.querySelector<HTMLElement>(`[data-id="${CSS.escape(one)}"]`); return found ? [found] : []; });
        if (things.length !== order.length) { unhook(); stop.current = null; return; }
        slots = things.map((one) => one.getBoundingClientRect());
        active = true;
        grid.dataset.sorting = "";
        thing.dataset.dragging = "";
      }
      thing.style.translate = `${dx}px ${dy}px`;
      // Its place is the one whose middle its own middle is nearest.
      const x = slots[from].left + slots[from].width / 2 + dx, y = slots[from].top + slots[from].height / 2 + dy;
      let nearest = to, least = Number.POSITIVE_INFINITY;
      slots.forEach((slot, n) => {
        const far = Math.hypot(slot.left + slot.width / 2 - x, slot.top + slot.height / 2 - y);
        if (far < least) { least = far; nearest = n; }
      });
      if (nearest !== to) { to = nearest; makeRoom(); }
    };
    const up = (e: PointerEvent) => { if (e.pointerId === pointer) settle(to); };
    const cancel = (e: PointerEvent) => { if (e.pointerId === pointer) settle(from); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && active) { e.preventDefault(); settle(from); } };
    stop.current = () => { unhook(); clear(); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", key);
  }, []);

  const dragged = useCallback(() => { const was = wasDrag.current; wasDrag.current = false; return was; }, []);
  return { row, press, dragged };
}
