/**
 * How wide a note's words run. The path, buttons and title span the page; the words keep a reading width that the bar
 * beside them drags. Kept per device in localStorage (like the inbox list width): a phone and the Mac can differ.
 */
import { useEffect, useState, type RefObject } from "react";
import { t } from "../../i18n/index.ts";
import { dragHandle } from "../../shell/layout.ts";

const KEY = "zirma.notes.textWidth";
/** About forty Chinese characters a line at the normal text size. */
export const NORMAL_TEXT_WIDTH = 680;
const MIN = 420, MAX = 1600, STEP = 16;
const clamp = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)));

function saved(): number | null {
  try {
    const width = Number(localStorage.getItem(KEY));
    return width > 0 ? clamp(width) : null;
  } catch { return null; }
}

/** The width the user chose, or null for the normal one. A change in another window of this device follows here. */
export function useTextWidth(): [number | null, (width: number | null) => void] {
  const [width, setWidth] = useState(saved);
  useEffect(() => {
    const follow = (event: StorageEvent) => { if (event.key === KEY || event.key === null) setWidth(saved()); };
    addEventListener("storage", follow);
    return () => removeEventListener("storage", follow);
  }, []);
  const choose = (next: number | null) => {
    const kept = next === null ? null : clamp(next);
    setWidth(kept);
    try { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(kept)); } catch { /* lasts this visit */ }
  };
  return [width, choose];
}

/**
 * The bar on the words' right edge. It starts from the width the words have on screen, which is less than the chosen one
 * when the page is narrower, so a drag never jumps.
 */
export function TextWidthBar({ column, width, onWidth }: { column: RefObject<HTMLElement | null>; width: number | null; onWidth: (width: number | null) => void }) {
  const shown = () => Math.round(column.current?.getBoundingClientRect().width ?? width ?? NORMAL_TEXT_WIDTH);
  return (
    <div className="resizer nt-width" role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={t("notes.textWidth")} title={t("resize.notesText")}
      aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={width ?? NORMAL_TEXT_WIDTH}
      onPointerDown={(event) => dragHandle(shown(), "right", onWidth)(event)}
      onDoubleClick={() => onWidth(null)}
      onKeyDown={(event) => {
        const now = shown();
        const widths: Record<string, number> = { ArrowLeft: now - STEP, ArrowRight: now + STEP, Home: MIN, End: MAX };
        if (!Object.hasOwn(widths, event.key)) return;
        event.preventDefault();
        onWidth(widths[event.key]);
      }} />
  );
}
