/** A page's door (docs/design/one-line.md 7.3): one Zirma-coloured pill at the end of the page's own row (on Today, on
 * Zirma's card), the page's own "+ New". Pressed, it flies down to the line under the page and becomes the line's label,
 * the line lifts and rings once, and the cursor is in it, with the page's three sayings over it. Pressed again, or the
 * label's ×, takes it back. A phone has no door: the line is already under the thumb there (7.5).
 *
 * The label is drawn by whichever field has it (the ask bar, or the panel's input while the panel is open), and flies in
 * from the pill the first time it is drawn. */
import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { t } from "../i18n/index.ts";
import type { Door, PageLine } from "./about.ts";
import { Icon } from "./icons.tsx";
import { PHONE, useMedia } from "./layout.ts";

/** The door as Zirma's panel reaches it: the panel's input takes the label while the panel is open (the bar is not
 * there then), and words said there go the page's way, as they would from the bar. */
export interface DoorPort {
  door: Door | null;
  close(): void;
  /** The page puts plain words down itself (AskPlace.take); null from it: they are Zirma's. */
  take?(words: string): Promise<void> | null;
}
export const DoorContext = createContext<DoorPort | null>(null);
export const useDoor = () => useContext(DoorContext);

/** The pill's way down to the line (ask.css keeps the same ease). */
const FLY_MS = 560;
/** How long the line lifts and rings once the label has come (ask.css `door-lift` and `door-ring`). */
const ARRIVE_MS = 1020;

/** The page's door. `className` places it in the page's row (the calendar's shrinks to its + on a narrow page). */
export function DoorButton({ line, label, hint, className }: { line: PageLine | undefined; label: string; hint: string; className?: string }) {
  const phone = useMedia(PHONE);
  const pill = useRef<HTMLButtonElement>(null);
  if (!line || phone) return null;
  const open = !!line.door;
  return (
    <button type="button" ref={pill} className={`new-pill door${className ? ` ${className}` : ""}`} aria-pressed={open} aria-label={label} title={label}
      onClick={() => line.openDoor(open ? null : { label, hint, from: pill.current })}>
      <Icon name="plus" /><span>{label}</span>
    </button>
  );
}

/** Doors already flown in: drawn again (the field drawn again, a strict render), a label is simply there. */
const flown = new WeakSet<Door>();

/** The door's label at the start of a field, with its × to take it back. */
export function DoorLabel({ door, onClose }: { door: Door; onClose(): void }) {
  const self = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const label = self.current;
    if (!label || flown.has(door)) return;
    flown.add(door);
    const stop = arrive(label, door.from ?? null);
    // Taken back before it landed: the copy on its way goes too. Only once the label has really gone, not when it is
    // drawn again in place.
    return () => { requestAnimationFrame(() => { if (!label.isConnected) stop(); }); };
  }, [door]);
  return (
    <span className="ask-about ask-door" ref={self}>
      <span>{door.label}</span>
      <button type="button" aria-label={t("door.close")} title={t("door.close")} onMouseDown={(event) => event.preventDefault()} onClick={onClose}><Icon name="close" /></button>
    </span>
  );
}

/** The pill flies down along a curve and becomes the label; the field it lands in lifts and rings once. With reduced
 * motion nothing moves: the label is simply there. Answers how to stop the copy on its way. */
function arrive(label: HTMLElement, from: HTMLElement | null): () => void {
  const none = () => {};
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return none;
  const form = label.closest("form");
  if (form) {
    form.dataset.arriving = "";
    window.setTimeout(() => { delete form.dataset.arriving; }, ARRIVE_MS);
  }
  if (!from?.isConnected) return none;
  const start = from.getBoundingClientRect(), end = label.getBoundingClientRect();
  if (!start.width || !end.width) return none;
  const flight = from.cloneNode(true) as HTMLElement;
  flight.removeAttribute("aria-pressed");
  flight.setAttribute("aria-hidden", "true");
  flight.classList.add("door-flight");
  // A pill shrunk to its + on a narrow page flies as a +: out of the page, the rule that hid its words is not there.
  if (!from.querySelector("span")?.getClientRects().length) flight.dataset.bare = "";
  Object.assign(flight.style, { left: `${start.left}px`, top: `${start.top}px`, width: `${start.width}px`, height: `${start.height}px` });
  document.body.append(flight);
  label.dataset.landing = "";
  const dx = end.left - start.left, dy = end.top - start.top;
  const done = () => { flight.remove(); delete label.dataset.landing; };
  const flying = flight.animate([
    { transform: "translate(0, 0) scale(1)", opacity: 1 },
    // Across less than down at first: it drops, then comes in to the line's start.
    { transform: `translate(${dx * 0.22}px, ${dy * 0.55}px) scale(.96)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(${end.height / start.height})`, opacity: 0.2 },
  ], { duration: FLY_MS, easing: "cubic-bezier(.23, 1, .32, 1)" });
  flying.finished.then(done, done);
  return () => flying.cancel();
}
