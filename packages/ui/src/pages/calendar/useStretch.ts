/** On the grid: a click on an empty hour starts an hour-long event there; with a mouse, dragging sets its length. */
import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { HOUR, snap } from "./model.ts";

export interface Stretch {
  /** While a new event is being dragged out: its day and minutes. */
  now: { day: string; from: number; to: number } | null;
  /** The pointer handlers of a day's column. */
  column(day: string): {
    onPointerDown(down: ReactPointerEvent<HTMLDivElement>): void;
    onPointerMove(move: ReactPointerEvent<HTMLDivElement>): void;
    onPointerUp(up: ReactPointerEvent<HTMLDivElement>): void;
    onPointerCancel(): void;
    onClick(click: ReactMouseEvent<HTMLDivElement>): void;
  };
}

export function useStretch({ canPlace, place }: {
  canPlace(day: string): boolean;
  place(day: string, at: number, until: number): void;
}): Stretch {
  const [stretch, setStretch] = useState<Stretch["now"]>(null);
  const press = useRef<{ day: string; at: number; byMouse: boolean } | null>(null);
  const minuteAt = (column: HTMLElement, y: number) => Math.max(0, Math.min(24 * 60, (y - column.getBoundingClientRect().top) / HOUR * 60));
  const span = (anchor: number, minute: number): [number, number] => Math.abs(snap(minute) - snap(anchor)) < 15
    ? [Math.floor(anchor / 30) * 30, Math.min(24 * 60, Math.floor(anchor / 30) * 30 + 60)]
    : [Math.min(snap(anchor), snap(minute)), Math.max(snap(anchor), snap(minute))];
  return {
    now: stretch,
    column: (day) => ({
      onPointerDown(down) {
        if (down.button !== 0 || down.target !== down.currentTarget) return;
        const byMouse = down.pointerType === "mouse";
        press.current = { day, at: minuteAt(down.currentTarget, down.clientY), byMouse };
        if (byMouse && canPlace(day)) down.currentTarget.setPointerCapture(down.pointerId);
      },
      onPointerMove(move) {
        const held = press.current;
        if (!held?.byMouse || held.day !== day || !move.currentTarget.hasPointerCapture(move.pointerId)) return;
        const [a, b] = span(held.at, minuteAt(move.currentTarget, move.clientY));
        if (stretch || Math.abs(snap(minuteAt(move.currentTarget, move.clientY)) - snap(held.at)) >= 15) setStretch({ day, from: a, to: b });
      },
      onPointerUp(up) {
        const held = press.current;
        if (held && !held.byMouse) return;
        press.current = null;
        setStretch(null);
        if (!held || held.day !== day || up.target !== up.currentTarget) return;
        const [a, b] = span(held.at, minuteAt(up.currentTarget, up.clientY));
        place(day, a, b);
      },
      // A finger's tap ends here, not as it lifts: the browser follows the lift with a mouse press at the same place,
      // which would be on the backdrop of the card just opened, and close it.
      onClick(click) {
        const held = press.current;
        press.current = null;
        if (!held || held.day !== day || click.target !== click.currentTarget) return;
        const [a, b] = span(held.at, held.at);
        place(day, a, b);
      },
      onPointerCancel() { press.current = null; setStretch(null); },
    }),
  };
}
