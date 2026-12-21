/** Where the user is working just now: under the pointer, at the caret, and in a card they opened. What comes up over
 * the page on its own (the bottom line, Zirma's card, a notice in a corner) asks `inUse` before it takes a place, and
 * goes to another when that one is in use: nothing comes up over the button about to be pressed, the row beside the
 * one just pressed, the words being typed, or a card they opened (docs/design/style.md §8). A thing the user opened
 * themself (a menu, a card) does not ask; a card or a drawer holds its place while it is open (`holdCards` from
 * shell/Pop.tsx, `holdCard`), and what was already up where it comes hears of it (`onCards`, `underCard`) and gives
 * way. */

export interface Box { left: number; top: number; right: number; bottom: number }
/** Where the pointer is. A mouse's stays there until it moves; a finger's press says where the user is for a while. */
export interface Pointed { x: number; y: number; at: number; mouse: boolean }

/** Room kept around the pointer: what is under it and what is next to it (the next row, the button beside). */
export const NEAR = 56;
/** How long a finger's press still says where the user is. */
export const TOUCH_MS = 4000;

/** Room kept around an open card: what comes up just beside it would look stuck to it. */
export const CARD_ROOM = 8;

/** Whether two boxes cross. */
const crosses = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
/** Whether `box` comes within `CARD_ROOM` of one of `cards`. */
const nearCard = (box: Box, cards: readonly Box[]) => cards.some((card) =>
  crosses(box, { left: card.left - CARD_ROOM, top: card.top - CARD_ROOM, right: card.right + CARD_ROOM, bottom: card.bottom + CARD_ROOM }));

/** Whether `box` is where the user is working: the pointer is in it or within `near` of it, the caret's line (a
 * field's own box, for a field of one line) lies in it, or it lies on one of the `cards` the user opened. */
export function used(box: Box, by: { pointer: Pointed | null; caret: Box | null; cards?: readonly Box[]; now: number }, near = NEAR): boolean {
  const { pointer, caret, cards = [], now } = by;
  if (pointer && (pointer.mouse || now - pointer.at < TOUCH_MS)
    && pointer.x > box.left - near && pointer.x < box.right + near && pointer.y > box.top - near && pointer.y < box.bottom + near) return true;
  return (!!caret && crosses(caret, box)) || nearCard(box, cards);
}

let pointer: Pointed | null = null;
let watching = false;

/** Follows the pointer from the first time anything asks; before that nothing is known, so nothing is in use. */
function watch() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  const moved = (event: PointerEvent) => { pointer = { x: event.clientX, y: event.clientY, at: Date.now(), mouse: event.pointerType === "mouse" }; };
  document.addEventListener("pointermove", moved, { capture: true, passive: true });
  document.addEventListener("pointerdown", moved, { capture: true, passive: true });
  // The mouse left the window: it is over nothing of ours.
  document.documentElement.addEventListener("mouseleave", () => { pointer = null; });
}
watch();

/** Where the words being typed are: the caret's line in a page being written, a field's box otherwise. */
function caretBox(): Box | null {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement)) return null;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    if (field instanceof HTMLInputElement && !/^(text|search|url|email|tel|password|number|)$/.test(field.type)) return null;
    return field.getBoundingClientRect();
  }
  if (!field.isContentEditable) return null;
  const selection = getSelection();
  if (!selection?.rangeCount || !field.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  // A caret in an empty line has no box of its own: the line it is in stands for it.
  const line = range.getClientRects()[0] ?? (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.getBoundingClientRect();
  return line && (line.width || line.height) ? line : null;
}

/** What is held open: a card itself (`holdCard`), or a layer whose children are its cards (`holdCards`), each with its
 * turn, the holds made so far when it was held. */
const held = new Map<Element, { turn: number; layer: boolean }>();
/** How many holds have been made so far. */
let turns = 0;
const cardsOf = (element: Element, layer: boolean) => (layer ? [...element.children] : [element]);
/** What hears of a card that comes, goes, or changes size. */
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };
/** A card that changes size (its list arrives, the window narrows), and one swapped for another in its layer. */
let sizes: ResizeObserver | null = null;
let swaps: MutationObserver | null = null;

/** Watches every card held, and each layer for a card swapped in. */
function follow() {
  sizes ??= new ResizeObserver(changed);
  swaps ??= new MutationObserver(() => { follow(); changed(); });
  sizes.disconnect();
  swaps.disconnect();
  for (const [element, { layer }] of held) {
    if (layer) swaps.observe(element, { childList: true });
    for (const card of cardsOf(element, layer)) sizes.observe(card);
  }
}

function hold(element: Element, layer: boolean): () => void {
  held.set(element, { turn: ++turns, layer });
  follow();
  changed();
  return () => { held.delete(element); follow(); changed(); };
}

/** Holds `card` as in use, all of it, until the returned function lets it go: a card or a drawer the user opened is
 * where they are working while it is open. */
export function holdCard(card: Element): () => void {
  return hold(card, false);
}

/** Holds the cards drawn in `layer`, whichever of its children they are just now, as `holdCard` does one. */
export function holdCards(layer: Element): () => void {
  return hold(layer, true);
}

/** Calls `heard` whenever an open card comes, goes, or changes size; returns how to stop. */
export function onCards(heard: () => void): () => void {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
}

/** Where a card is once it has come in: its box without the move its entrance is still making (a drawer sliding in, a
 * card rising into place), which is heard of by no observer. */
function settled(card: Element): Box {
  const box = card.getBoundingClientRect();
  const moved = getComputedStyle(card).transform;
  if (moved === "none") return box;
  const { e, f } = new DOMMatrixReadOnly(moved);
  return { left: box.left - e, top: box.top - f, right: box.right - e, bottom: box.bottom - f };
}

/** Where the open cards are: all of them, or those opened after `mark` (`cardMark`). */
function cardBoxes(mark = 0): Box[] {
  return [...held].filter(([, { turn }]) => turn > mark).flatMap(([element, { layer }]) => cardsOf(element, layer).map(settled));
}

/** Marks the cards open now, for `underCard`: what comes up while a card is open is about what is done in it. */
export function cardMark(): number {
  return turns;
}

/** Whether `box` lies on a card opened after `mark`, as the window is now. */
export function underCard(box: Box, mark: number): boolean {
  return nearCard(box, cardBoxes(mark));
}

/** Whether the user is working where `box` is, as the window is now. */
export function inUse(box: Box, near = NEAR): boolean {
  watch();
  return used(box, { pointer, caret: caretBox(), cards: cardBoxes(), now: Date.now() }, near);
}

