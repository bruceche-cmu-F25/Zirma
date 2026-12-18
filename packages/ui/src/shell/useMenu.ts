/** A small menu a button opens (a goal's cover ···, the overview's 「N 段对话」): shut by a press anywhere outside
 * the element `at` holds, or by Escape. */
import { useEffect, useRef, useState, type RefObject } from "react";

export function useMenu(): { open: boolean; at: RefObject<HTMLSpanElement | null>; toggle(): void; shut(): void } {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (down: PointerEvent) => { if (!at.current?.contains(down.target as Node)) setOpen(false); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [open]);
  return { open, at, toggle: () => setOpen((was) => !was), shut: () => setOpen(false) };
}
