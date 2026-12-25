/** Where the Mac app's browser panes are laid (docs/design/dev-terminal-browser.md §2, §5): each over a rectangle a
 * page keeps for it, the development session's browser or a web page on a goal's desk. A pane is a native view, always
 * over the page, so whatever the page puts over that rectangle would be under it. A card over the blurred page, the
 * palette, or a desk's side opened as a drawer over it sends the pane away while it is open; a thing over one edge of
 * it (Zirma's answer over the bar, a notice, a menu from the top) makes it give up that strip, and away when that
 * leaves too little. While something moves (the side sliding in, the column narrowing) it follows frame by frame.
 *
 * While a thing of the page is dragged, or the seam between two sheets is, the pane would swallow the drag: a picture
 * of it stands in its place, drawn by the page, and the pane comes back when the drag is over, its page as it was. */
import { useLayoutEffect } from "react";
import type { BrowserPane } from "../desktop.ts";

export interface Box { x: number; y: number; width: number; height: number }

/** Cards over the blurred page, the palette, and a desk's side opened as a drawer over it (a narrow window; its small
 * pieces are in it): the pane steps aside while one is open. */
const WHOLE = ".ev-pop, .palette, .notes[data-drawer]";
/** The seam between two sheets being dragged, and a page from the side held over the desk (its places are drawn where
 * the pane was): as while anything is dragged. */
const HELD = ".dk-mid[data-sizing], .dk-mid[data-dropping]";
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
/** The longest a drag waits for the pane's picture. The first one an app takes needs about 200 ms, later ones 20. */
const PICTURE_MS = 400;
/** How long the picture stays under the pane that came back: until the app has surely drawn it. */
const SETTLE_MS = 250;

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

/** Draws `picture` in the element where the pane lay in it (`at`, from its corner), or takes it off. It is a background,
 * so whatever the page draws there goes over it, and nothing of the page is moved. */
function draw(element: HTMLElement, picture: string | null, at?: Box): void {
  const { style } = element;
  if (!picture || !at) { for (const name of ["background-image", "background-position", "background-size", "background-repeat"]) style.removeProperty(name); return; }
  style.backgroundImage = `url("${picture}")`;
  style.backgroundPosition = `${at.x}px ${at.y}px`;
  style.backgroundSize = `${at.width}px ${at.height}px`;
  style.backgroundRepeat = "no-repeat";
}

/** The pane's picture, ready to be drawn at once; null when there is none in time. */
async function pictureOf(pane: BrowserPane): Promise<string | null> {
  const taken = pane.picture().then(async (picture) => {
    if (!picture) return null;
    const image = new Image();
    image.src = picture;
    await image.decode();
    return picture;
  });
  const late = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), PICTURE_MS));
  // Without a picture the place is left empty, as it is behind a card: the drag goes on either way.
  return Promise.race([taken, late]).catch((error: unknown) => { console.warn("[zirma] the web page's picture:", error); return null; });
}

/** Lays the pane over `place` while it is on the page, and takes it away when the component goes. */
export function useBrowserPlace(pane: BrowserPane | undefined, place: { current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const element = place.current;
    if (!pane || !element) return;
    let frame = 0, until = 0, told: Box | null = null, settling = 0;
    /** Where the pane lies in its place, from the place's corner: its picture moves with the place, which may have been
     * dragged on by the time the picture is there. */
    let lies: Box | null = null;
    /** The drag there is now. One the page itself called off (`preventDefault`) is none, and has no end to hear of. */
    let drag: Event | null = null;
    /** The hold there is now: a picture that comes for an earlier one is late. */
    let held: object | null = null;
    const away = () => { if (told) { told = null; pane.hide(); } };
    const measure = () => {
      const box = boxOf(element);
      const shown = box.width > 0 && box.height > 0 && !document.querySelector(WHOLE) && element.checkVisibility?.() !== false;
      if (shown && ((drag && !drag.defaultPrevented) || document.querySelector(HELD))) hold();
      else {
        const room = shown ? roomFor(box, [...document.querySelectorAll(EDGE)].map(boxOf).filter((one) => one.width > 0 && one.height > 0)) : null;
        if (!room) away();
        else {
          lies = { ...room, x: room.x - box.x, y: room.y - box.y };
          if (!same(room, told)) { told = room; pane.show(room); }
        }
        if (held) {
          held = null;
          settling = window.setTimeout(() => draw(element, null), SETTLE_MS);
        }
      }
      if (performance.now() < until) frame = requestAnimationFrame(measure);
      else frame = 0;
    };
    const hold = () => {
      if (held) return;
      const mine = held = {};
      window.clearTimeout(settling);
      const at = lies;
      if (!told || !at) return;
      void pictureOf(pane).then((picture) => {
        if (held !== mine) return;
        draw(element, picture, at);
        // The picture is on the page before the pane leaves it.
        requestAnimationFrame(() => requestAnimationFrame(() => { if (held === mine) away(); }));
      });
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
    const dragStart = (event: Event) => { drag = event; soon(); };
    const dragEnd = () => { drag = null; soon(); };
    document.addEventListener("dragstart", dragStart, true);
    document.addEventListener("dragend", dragEnd, true);
    document.addEventListener("drop", dragEnd, true);
    window.addEventListener("resize", soon);
    document.addEventListener("scroll", soon, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settling);
      held = null;
      draw(element, null);
      sizes.disconnect();
      changes.disconnect();
      for (const move of moves) document.removeEventListener(move, follow, true);
      document.removeEventListener("dragstart", dragStart, true);
      document.removeEventListener("dragend", dragEnd, true);
      document.removeEventListener("drop", dragEnd, true);
      window.removeEventListener("resize", soon);
      document.removeEventListener("scroll", soon, true);
      pane.hide();
    };
  }, [pane, place]);
}
