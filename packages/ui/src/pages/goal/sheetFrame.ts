/** Where a sheet stands in the middle of a goal (MiddleSheets.tsx), the same for each kind of sheet: a page of the notes, a web
 * page (WebSheet.tsx), a conversation (ChatSheet.tsx). Its outer element carries it (`sheetFrame`), and the middle finds
 * each sheet in the middle by its key. */
import type { CSSProperties } from "react";

export interface SheetPlace {
  /** The sheet's key (middle.ts `Sheet`): it stays while the sheet is out, whatever it shows. */
  key: number;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number;
  /** Two are out. */
  two: boolean;
  /** The one in use: the ask bar is at its foot. */
  active: boolean;
  /** A press or a key inside it makes it the one in use. */
  onUse(): void;
}

/** The outer element's attributes. Its side is its `order` (0 or 2, the seam's 1 between), so it stays where it is in
 * the document whichever side it stands on: changing sides moves nothing, and no page loses its place or its cursor. */
export const sheetFrame = ({ key, at, two, active, onUse }: SheetPlace) => ({
  "data-key": key,
  "data-use": active || undefined,
  "data-side": two ? (at ? "right" : "left") : undefined,
  style: { order: at * 2 } as CSSProperties,
  onPointerDownCapture: onUse,
  onFocusCapture: onUse,
});
