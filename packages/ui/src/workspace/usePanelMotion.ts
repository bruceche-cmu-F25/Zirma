import { useEffect, useState, type TransitionEvent } from "react";
import type { ZirmaMode } from "../shell/layout.ts";

/** How long Zirma's panel takes to come out from the side, and to go back (styles.css, `.workspace[data-moving]`). */
export const PANEL_MOTION_MS = { in: 400, out: 300 } as const;

export type PanelMotion = keyof typeof PANEL_MOTION_MS;

/** How long past its time a movement may run before it is taken as done anyway (see `usePanelMotion`). */
const LATE_MS = 1000;

export const reducedMotion = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zirma's panel comes out from the side when it opens on the page in view, and goes back the same way when it
 * closes. Opening another page moves nothing: that page simply has the panel or not (the Chats page has none).
 * While it goes back the panel is still drawn, so it is seen going; with reduced motion it is simply there or not.
 *
 * `moving` is known in the same render as the new mode (state from the previous render, compared while rendering),
 * so the workspace gets `data-moving` together with `data-zirma` and the column's change is a transition.
 *
 * It ends when that transition does: `onTransitionEnd` goes on the workspace. Counted from the press instead, it ended
 * early whenever the first frame was slow to come (a busy machine), since the transition only starts with that frame:
 * the panel lost its full width for the last of its way in, or was taken away before it reached the side. On a phone
 * the sheet's own slide starts in the same frame and takes the same time. A timer well past the time is kept for a
 * transition that never comes to an end, such as one in a window that is not drawn. */
export function usePanelMotion(mode: ZirmaMode, page: string | undefined): {
  moving: PanelMotion | null; drawn: boolean; onTransitionEnd: (event: TransitionEvent<HTMLElement>) => void;
} {
  const [seen, setSeen] = useState({ mode, page });
  const [moving, setMoving] = useState<PanelMotion | null>(null);
  if (seen.mode !== mode || seen.page !== page) {
    setSeen({ mode, page });
    setMoving(seen.page === page && !reducedMotion() ? (mode === "closed" ? "out" : "in") : null);
  }
  useEffect(() => {
    if (!moving) return;
    const timer = window.setTimeout(() => setMoving(null), PANEL_MOTION_MS[moving] + LATE_MS);
    return () => window.clearTimeout(timer);
  }, [moving]);
  const onTransitionEnd = (event: TransitionEvent<HTMLElement>): void => {
    if (moving && event.target === event.currentTarget && event.propertyName === "--alf-col") setMoving(null);
  };
  return { moving, drawn: mode !== "closed" || moving === "out", onTransitionEnd };
}
