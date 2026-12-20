/** A card in the middle of the window, the page blurred behind it; Escape or a click beside it puts it away. While it is
 * open the card is where the user is working: what comes up on its own keeps off it (inUse.ts). */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { holdCards } from "./inUse.ts";

export function Pop({ onClose, children }: { onClose(): void; children: ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  // Before the card is first drawn, so the bottom line already under it is out of sight by then.
  useLayoutEffect(() => (layer.current ? holdCards(layer.current) : undefined), []);
  useEffect(() => {
    const escape = (press: KeyboardEvent) => { if (press.key === "Escape" && !press.isComposing) onClose(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  });
  return createPortal(
    <div ref={layer} className="ev-pop" role="presentation" onMouseDown={(down) => { if (down.target === down.currentTarget) onClose(); }}>{children}</div>,
    document.body,
  );
}
