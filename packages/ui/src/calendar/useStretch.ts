/** On the grid: a click on an empty hour starts an hour-long event there; with a mouse, dragging sets its length. */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
  };
}

export function useStretch({ from, to, canPlace, place }: {
  /** The hours the grid draws. */
  from: number; to: number;
  canPlace(day: string): boolean;
  place(day: string, at: number, until: number): void;
}): Stretch {
  const [stretch, setStretch] = useState<Stretch["now"]>(null);
  const press = useRef<{ day: string; at: number; byMouse: boolean } | null>(null);
  const minuteAt = (column: HTMLElement, y: number) => Math.max(from * 60, Math.min(to * 60, from * 60 + (y - column.getBoundingClientRect().top) / HOUR * 60));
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
        press.current = null;
        setStretch(null);
        if (!held || held.day !== day || up.target !== up.currentTarget) return;
        const [a, b] = span(held.at, held.byMouse ? minuteAt(up.currentTarget, up.clientY) : held.at);
        place(day, a, b);
      },
      onPointerCancel() { press.current = null; setStretch(null); },
    }),
  };
}
