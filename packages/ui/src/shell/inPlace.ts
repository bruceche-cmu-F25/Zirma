/** A name or a line written in its own place, instead of on a card. */
import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

/** Puts the cursor on `home`; where that cannot have it (gone, or a row's ··· hidden once the pointer left), on the first
 * button of what is around it. */
export function focusNear(home: HTMLElement, around: ParentNode | null = home.parentNode): void {
  home.focus({ preventScroll: true });
  if (document.activeElement !== home) around?.querySelector<HTMLElement>("button:not(.nt-tw)")?.focus({ preventScroll: true });
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/** What such a field needs: it has the cursor, its words chosen. Enter, or going elsewhere, gives what it says; Esc gives
 * null, and leaves things as they were. Said once: what ends it takes the field away, which blurs it. Ended by a key, the
 * cursor stays where the field was. */
export function useInPlace<F extends Field>(done: (said: string | null) => void): {
  ref: RefObject<F | null>; onBlur(event: FocusEvent<F>): void; onKeyDown(event: KeyboardEvent<F>): void;
} {
  const ref = useRef<F>(null), over = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const end = (said: string | null) => { if (over.current) return; over.current = true; done(said); };
  const byKey = (field: F, said: string | null) => {
    const near = [field.parentElement, field.parentElement?.parentElement];
    end(said);
    requestAnimationFrame(() => {
      const home = near.find((one) => one?.isConnected);
      if (home && document.activeElement === document.body) focusNear(home, home);
    });
  };
  return {
    ref,
    onBlur: (event) => end(event.currentTarget.value),
    onKeyDown(event) {
      if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      event.stopPropagation();
      byKey(event.currentTarget, event.key === "Enter" ? event.currentTarget.value : null);
    },
  };
}
