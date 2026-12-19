/** A small menu a button opens (a goal's cover ···, the overview's 「N 段对话」, a note's ···): shut by a press anywhere
 * outside the element that holds it and its button, or by Escape. */
import { useEffect, useRef, useState, type RefObject } from "react";

/** While `open`, a press outside `at` or Escape calls `shut`. `at` holds the menu and the button that opens it, so a
 * press on that button still toggles it. For a menu whose open state is kept elsewhere; `useMenu` keeps its own. */
export function usePressAway(open: boolean, at: RefObject<HTMLElement | null>, shut: () => void): void {
  const latest = useRef(shut);
  latest.current = shut;
  useEffect(() => {
    if (!open) return;
    const away = (down: PointerEvent) => { if (!at.current?.contains(down.target as Node)) latest.current(); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape") latest.current(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [open, at]);
}

export function useMenu(): { open: boolean; at: RefObject<HTMLSpanElement | null>; toggle(): void; shut(): void } {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  usePressAway(open, at, () => setOpen(false));
  return { open, at, toggle: () => setOpen((was) => !was), shut: () => setOpen(false) };
}
