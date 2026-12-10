import { useEffect, useState } from "react";
import { reducedMotion } from "./usePanelMotion.ts";

/** How long the phone's sidebar sheet takes to slide back out (styles.css, `.sidebar[data-leaving]`). */
export const SHEET_OUT_MS = 220;

/** The phone's sidebar sheet slides in from the left (a CSS animation as it is drawn) and back out the same way:
 * for that it is still drawn for SHEET_OUT_MS after it closed, while this answers true; it takes no touches then.
 * With reduced motion it is simply there or not. Known in the same render as `open` turning false (state from the
 * previous render, compared while rendering), so the sheet is never left out for a frame. */
export function useSheetLeaving(open: boolean): boolean {
  const [was, setWas] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (was !== open) {
    setWas(open);
    setLeaving(!open && !reducedMotion());
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), SHEET_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return leaving;
}
