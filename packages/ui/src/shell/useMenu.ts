/** A small menu a button opens (a goal's cover ···, the overview's 「N 段对话」, a note's ···, the top bar's ···, a row's ···): shut
 * by a press anywhere outside it and its button, or by Escape (style.md §8). Every such menu and card closes through
 * here; `shell/Select.tsx` keeps its own, as a list box that Escape gives the cursor back from. */
import { useEffect, useRef, useState, type RefObject } from "react";

/** Where a press leaves the menu open: the element that holds the menu and the button that opens it, so a press on
 * that button still toggles it; or, when they are apart (a menu drawn over the window, a ··· in each row), a test of
 * the element pressed. */
export type MenuArea = RefObject<HTMLElement | null> | ((pressed: Element) => boolean);

/** While `open`, a press outside `area`, or Escape, calls `shut`. For a menu whose open state is kept elsewhere, or
 * that is open for as long as it is drawn (pass true); `useMenu` keeps its own.
 * - The press is seen as it starts, before anything under it, which may stop it going further.
 * - While light/dark is changing the page is a picture of itself (a view transition) and a press lands on the root,
 *   not beside the menu: it does not count.
 * - Escape is the menu's alone: what is under it (the page, a note's editor letting go of an answer) does not also act
 *   on it. Not while a word is being composed.
 * - `scroll`: a scroll outside it shuts it too, for a menu placed where something was pressed, which a scroll would
 *   leave behind. */
export function usePressAway(open: boolean, area: MenuArea, shut: () => void, { scroll = false }: { scroll?: boolean } = {}): void {
  const latest = useRef({ area, shut });
  latest.current = { area, shut };
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) => {
      const pressed = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!pressed) return false;
      const { area } = latest.current;
      return typeof area === "function" ? area(pressed) : !!area.current?.contains(pressed);
    };
    const away = (down: PointerEvent) => {
      if (document.documentElement.dataset.wave) return;
      if (!inside(down.target)) latest.current.shut();
    };
    const pressed = (press: KeyboardEvent) => {
      if (press.key !== "Escape" || press.isComposing) return;
      press.preventDefault();
      press.stopPropagation();
      latest.current.shut();
    };
    const scrolled = (event: Event) => { if (!inside(event.target)) latest.current.shut(); };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", pressed, true);
    if (scroll) document.addEventListener("scroll", scrolled, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", pressed, true);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [open, scroll]);
}

export function useMenu(): { open: boolean; at: RefObject<HTMLSpanElement | null>; toggle(): void; shut(): void } {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  usePressAway(open, at, () => setOpen(false));
  return { open, at, toggle: () => setOpen((was) => !was), shut: () => setOpen(false) };
}
