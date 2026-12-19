/** Where the user is working just now: under the pointer, and at the caret. What comes up over the page on its own
 * (the bottom line, Zirma's card, a notice in a corner) asks `inUse` before it takes a place, and goes to another
 * when that one is in use: nothing comes up over the button about to be pressed, the row beside the one just pressed,
 * or the words being typed (docs/design/style.md §8). A thing the user opened themself (a menu, a card) does not ask. */

export interface Box { left: number; top: number; right: number; bottom: number }
/** Where the pointer is. A mouse's stays there until it moves; a finger's press says where the user is for a while. */
export interface Pointed { x: number; y: number; at: number; mouse: boolean }

/** Room kept around the pointer: what is under it and what is next to it (the next row, the button beside). */
export const NEAR = 56;
/** How long a finger's press still says where the user is. */
export const TOUCH_MS = 4000;

/** Whether `box` is where the user is working: the pointer is in it or within `near` of it, or the caret's line
 * (a field's own box, for a field of one line) lies in it. */
export function used(box: Box, by: { pointer: Pointed | null; caret: Box | null; now: number }, near = NEAR): boolean {
  const { pointer, caret, now } = by;
  if (pointer && (pointer.mouse || now - pointer.at < TOUCH_MS)
    && pointer.x > box.left - near && pointer.x < box.right + near && pointer.y > box.top - near && pointer.y < box.bottom + near) return true;
  return !!caret && caret.left < box.right && caret.right > box.left && caret.top < box.bottom && caret.bottom > box.top;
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

/** Whether the user is working where `box` is, as the window is now. */
export function inUse(box: Box, near = NEAR): boolean {
  watch();
  return used(box, { pointer, caret: caretBox(), now: Date.now() }, near);
}

/** The first of `places` that is not in use; the first of all when every one is. */
export function freePlace<P extends Box>(places: readonly P[], near = NEAR): P {
  return places.find((place) => !inUse(place, near)) ?? places[0];
}
