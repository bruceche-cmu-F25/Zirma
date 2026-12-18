/** Where a sheet stands on a long-term thing's Desk (Desk.tsx), the same for each kind of sheet: a page of the notes, a
 * web page (WebSheet.tsx), a conversation (TalkSheet.tsx). Its outer element carries it (`sheetFrame`), and the Desk
 * finds each sheet in the middle by its key. */
import type { CSSProperties } from "react";

export interface SheetPlace {
  /** The sheet's key (onDesk.ts `Sheet`): it stays while the sheet is out, whatever it shows. */
  key: number;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number;
  /** Two show side by side. */
  two: boolean;
  /** The one in use: the ask bar is at its foot. */
  active: boolean;
  /** Out of sight while the other has the whole middle (「专注」): still there, its words and place kept. */
  hidden: boolean;
  /** A press or a key inside it makes it the one in use. */
  onUse(): void;
}

/** The outer element's attributes. Its side is its `order` (0 or 2, the seam's 1 between), so it stays where it is in
 * the document whichever side it stands on: changing sides moves nothing, and no page loses its place or its cursor. */
export const sheetFrame = ({ key, at, two, active, hidden, onUse }: SheetPlace) => ({
  "data-key": key,
  "data-use": active || undefined,
  "data-side": two ? (at ? "right" : "left") : undefined,
  "data-hidden": hidden || undefined,
  style: { order: at * 2 } as CSSProperties,
  onPointerDownCapture: onUse,
  onFocusCapture: onUse,
});
