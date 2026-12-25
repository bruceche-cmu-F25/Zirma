/** A small card beside the button that opened it (a row's ···, a group's ＋, 「放进工作台」): over the whole window, not
 * inside the side it was opened from, and always inside the window. A press elsewhere, a scroll or Esc shuts it, and gives
 * the cursor back; ↑ ↓ go through what it lists. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { focusNear } from "../../shell/inPlace.ts";
import { usePressAway } from "../../shell/useMenu.ts";
import { arrowStep } from "./arrows.ts";

const GAP = 4, EDGE = 8;

export function Float({ by, label, role = "menu", className = "", onClose, children }: {
  /** The button that opened it: pressed again, it shuts it itself. */
  by: HTMLElement;
  label: string;
  role?: "menu" | "dialog";
  className?: string;
  onClose(): void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const card = box.current!;
    const lay = () => {
      const at = by.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = card;
      const under = at.bottom + GAP, over = at.top - GAP - height;
      setPlace({
        left: Math.max(EDGE, Math.min(at.left, window.innerWidth - width - EDGE)),
        top: under + height + EDGE <= window.innerHeight || over < EDGE ? Math.max(EDGE, Math.min(under, window.innerHeight - height - EDGE)) : over,
      });
    };
    lay();
    // What it lists may change while it is open.
    const watcher = new ResizeObserver(lay);
    watcher.observe(card);
    card.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    return () => {
      watcher.disconnect();
      if (card.contains(document.activeElement) || document.activeElement === document.body) focusNear(by);
    };
  }, [by]);
  usePressAway(true, (pressed) => !!box.current?.contains(pressed) || by.contains(pressed), onClose, { scroll: true });
  return createPortal(
    <div ref={box} className={`gl-float ${className}`} role={role} aria-label={label} onKeyDown={(event) => arrowStep(event, "input, button:not(:disabled)")}
      style={place ?? { left: 0, top: 0, visibility: "hidden" }}>{children}</div>,
    document.body,
  );
}

export interface Act { icon?: IconName; name: string; run(): void }
/** What can be done with one thing, listed beside its button; under `to`, what it can go to. */
export function ActMenu({ by, label, acts, to, onClose }: { by: HTMLElement; label: string; acts: readonly Act[]; to?: { label: string; acts: readonly Act[] }; onClose(): void }) {
  const row = ({ icon, name, run }: Act) => <button type="button" role="menuitem" key={name} onClick={() => { onClose(); run(); }}>{icon && <Icon name={icon} />}<span>{name}</span></button>;
  return (
    <Float by={by} label={label} className="gl-menu" onClose={onClose}>
      {acts.map(row)}
      {!!to?.acts.length && <p>{to.label}</p>}
      {to?.acts.map(row)}
    </Float>
  );
}
