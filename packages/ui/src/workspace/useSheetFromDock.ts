import { useLayoutEffect, useRef, type RefObject } from "react";
import type { PanelMotion } from "./usePanelMotion.ts";

/** Zirma's circle in the dock (styles.css `.dock-zirma`, `--dock-pad`): where the sheet goes back to when the dock is
 * not drawn, as with the keyboard up under a page that has no ask bar. */
const CIRCLE = 58, PAD = 14;

/** On a phone Zirma's sheet grows out of the dock's right bubble and closes back into it, whatever that bubble is just
 * then: the ask bar, on one line or several, or Zirma's circle. Zirma goes with it, from the bubble to the sheet's
 * head and back. The movement is CSS (styles.css, `zirma-in`); this measures, in the frame it starts, how far the
 * bubble lies in from each of the sheet's sides and how far its figure is from the head's, and leaves them on the
 * workspace (the returned ref) for it. The dock is drawn under the sheet meanwhile (App.tsx). */
export function useSheetFromDock(phone: boolean, moving: PanelMotion | null): RefObject<HTMLDivElement | null> {
  const workspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = workspace.current;
    const sheet = root?.querySelector<HTMLElement>(":scope > .zirma")?.getBoundingClientRect();
    if (!root || !sheet || !phone || !moving) return;
    const dock = root.querySelector<HTMLElement>(":scope > .dock");
    const seen = dock?.querySelector(".dock-line")?.getBoundingClientRect();
    const bubble = seen?.width ? seen : new DOMRect(sheet.right - PAD - CIRCLE, sheet.bottom - PAD - CIRCLE, CIRCLE, CIRCLE);
    const set = (name: string, px: number) => root.style.setProperty(name, `${px}px`);
    set("--from-top", bubble.top - sheet.top);
    set("--from-right", sheet.right - bubble.right);
    set("--from-bottom", sheet.bottom - bubble.bottom);
    set("--from-left", bubble.left - sheet.left);
    const head = root.querySelector(":scope > .zirma .talk-head > .figure-anchor")?.getBoundingClientRect();
    const drawn = dock?.querySelector(".dock-zirma")?.getBoundingClientRect();
    const figure = drawn?.width ? drawn : bubble;
    if (head) {
      set("--figure-x", figure.left + figure.width / 2 - head.left - head.width / 2);
      set("--figure-y", figure.top + figure.height / 2 - head.top - head.height / 2);
    }
    // The words were being written in the bar: the keyboard goes now, not when the bar is taken away at the end.
    if (moving === "in" && document.activeElement instanceof HTMLElement && dock?.contains(document.activeElement)) document.activeElement.blur();
  }, [phone, moving]);
  return workspace;
}
