/** Where the Mac app's browser pane is laid (docs/design/dev-terminal-browser.md §2, §5): over a rectangle a page
 * keeps for it, the development session's browser or a web page on a goal's desk. The pane is a native view, always
 * over the page, so whatever the page puts over that rectangle would be under it. A card over the blurred page, the
 * palette, or a desk's side opened as a drawer over it sends the pane away while it is open; a thing over one edge of it (Zirma's answer over the bar, a notice, a
 * menu from the top) makes it give up that strip, and away when that leaves too
 * little. While something moves (the side sliding in, the column narrowing) it follows frame by frame. While a thing
 * of the page is dragged, the pane is away: it would take the drop meant for the half of the desk under it; so it is
 * while the seam between two sheets is dragged, and it comes back at the sheet's new width. */
import { useLayoutEffect } from "react";
import type { DesktopBridge } from "../desktop.ts";

export interface Box { x: number; y: number; width: number; height: number }

/** Cards over the blurred page, the palette, and a desk's side opened as a drawer over it (a narrow window; its small
 * pieces are in it): the pane steps aside while one is open. So it does while the seam between two sheets is dragged,
 * and while a page from the side is held over the desk (its places are drawn where the pane was). */
const WHOLE = ".ev-pop, .palette, .notes[data-drawer], .dk-mid[data-sizing], .dk-mid[data-dropping]";
/** Things laid over part of the page (Zirma's answer, what its ＋ offers and the hint over the bar under the page, the
 * first-time tip over a desk's web page's eye, a notice, a menu, a page's own menu from the side's tree, what can be done
 * with words chosen beside it): the pane gives up the strip one is over. A menu inside a sheet is cut off by its sheet. */
const EDGE = ".ask-over, .add-menu, .says, .says-own, .pick-tip, .dk-eye-tip, .tell, .top-menu-card, .choice-menu, .gl-float, .nt-tree-menu, .nt-zq-menu, .selection-actions";
/** Space kept between the pane and what is over it. */
const GAP = 6;
/** Less room than this, and the pane is better away than squeezed. */
const LEAST = 120;
/** How long the pane follows its place frame by frame after something on the page started to move. */
const FOLLOW_MS = 700;

const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The part of `place` the pane may have when `over` lie on top of the page: for each that meets it, the largest of
 * the strips left above, below, left and right of it. Null when too little is left. */
export function roomFor(place: Box, over: readonly Box[]): Box | null {
  let room: Box = place;
  for (const one of over) {
    if (!meets(room, one)) continue;
    const right = room.x + room.width, bottom = room.y + room.height;
    const strips: Box[] = [
      { x: room.x, y: room.y, width: room.width, height: one.y - GAP - room.y },
      { x: room.x, y: one.y + one.height + GAP, width: room.width, height: bottom - (one.y + one.height + GAP) },
      { x: room.x, y: room.y, width: one.x - GAP - room.x, height: room.height },
      { x: one.x + one.width + GAP, y: room.y, width: right - (one.x + one.width + GAP), height: room.height },
    ];
    const best = strips.reduce((a, b) => (Math.max(0, b.width) * Math.max(0, b.height) > Math.max(0, a.width) * Math.max(0, a.height) ? b : a));
    if (best.width < LEAST || best.height < LEAST) return null;
    room = best;
  }
  return room.width >= LEAST && room.height >= LEAST ? room : null;
}

const boxOf = (element: Element): Box => { const rect = element.getBoundingClientRect(); return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }; };
const same = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y) && Math.round(a.width) === Math.round(b.width) && Math.round(a.height) === Math.round(b.height));

/** Lays the pane over `place` while it is on the page, and takes it away when the component goes. */
export function useBrowserPlace(bridge: DesktopBridge["browser"] | undefined, place: { current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const element = place.current;
    if (!bridge || !element) return;
    let frame = 0, until = 0, told: Box | null = null, gone = true, dragging = false;
    const measure = () => {
      const box = boxOf(element);
      const shown = !dragging && box.width > 0 && box.height > 0 && !document.querySelector(WHOLE) && element.checkVisibility?.() !== false;
      const room = shown ? roomFor(box, [...document.querySelectorAll(EDGE)].map(boxOf).filter((one) => one.width > 0 && one.height > 0)) : null;
      if (!room) {
        if (!gone) { gone = true; told = null; bridge.hide(); }
      } else if (gone || !same(room, told)) {
        gone = false; told = room;
        bridge.show(room);
      }
      if (performance.now() < until) frame = requestAnimationFrame(measure);
      else frame = 0;
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const follow = () => { until = performance.now() + FOLLOW_MS; soon(); };
    measure();
    const sizes = new ResizeObserver(soon);
    sizes.observe(element);
    sizes.observe(document.documentElement);
    // Cards and menus come and go anywhere in the page; one measure a frame at most, and the app is told only of a change.
    const changes = new MutationObserver(soon);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-hidden", "data-phase", "data-drawer", "data-sizing", "data-dropping"] });
    const moves = ["transitionrun", "transitionend", "animationstart", "animationend"] as const;
    for (const move of moves) document.addEventListener(move, follow, true);
    const drags = (start: boolean) => () => { dragging = start; soon(); };
    const dragStart = drags(true), dragEnd = drags(false);
    document.addEventListener("dragstart", dragStart, true);
    document.addEventListener("dragend", dragEnd, true);
    document.addEventListener("drop", dragEnd, true);
    window.addEventListener("resize", soon);
    document.addEventListener("scroll", soon, true);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      for (const move of moves) document.removeEventListener(move, follow, true);
      document.removeEventListener("dragstart", dragStart, true);
      document.removeEventListener("dragend", dragEnd, true);
      document.removeEventListener("drop", dragEnd, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("scroll", soon, true);
      bridge.hide();
    };
  }, [bridge, place]);
}
