/** On the grid, with a mouse: an event made in Zirma is carried to another hour or day and put down there. It keeps
 * its length, moves by quarter hours, and goes to Google as a change saved in the editor would. One Zirma only
 * proposes is moved the same way and stays a proposal, at its new time (calendar.retime). */
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { CalendarPending } from "@zirma/module-calendar/types";
import { useClient } from "../../client.tsx";
import { HOUR, clock, instant, minutesOf, movable, snap, type Shown } from "./model.ts";
import type { Events } from "./useEvents.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { calendarRefusal } from "../../shell/calendarRefusal.ts";

export interface Carry {
  /** While an event is being carried: where it would be put down. */
  now: { event: Shown; day: string; start: number } | null;
  /** Why the last one could not be moved. */
  error: ReactNode;
  /** The pointer handlers of an event on the grid (none for one that cannot be moved). */
  handle(event: Shown): {
    onPointerDown?(down: ReactPointerEvent<HTMLButtonElement>): void;
    onPointerMove?(move: ReactPointerEvent<HTMLButtonElement>): void;
    onPointerUp?(): void;
    onPointerCancel?(): void;
  };
  /** Whether the click now being handled is the release that ended a carry, and so not a click on the event. */
  endedHere(): boolean;
}

function refused(response: { result: unknown }) {
  const result = response.result as { error?: string };
  if (result.error && result.error !== "nothing") throw calendarRefusal(result);
}

export function useCarry({ visible, inRange, events }: {
  /** The days of the grid's columns, in order. */
  visible: string[];
  inRange(day: string): boolean;
  events: Pick<Events, "sent" | "unsend" | "retime" | "forgetRetime">;
}): Carry {
  const api = useClient();
  const [carry, setCarry] = useState<Carry["now"]>(null);
  const [error, setError] = useProblem();
  const grip = useRef<{ event: Shown; x: number; y: number; was: number; moved: boolean } | null>(null);
  const carried = useRef(false);
  /** Where the pointer is on the day's hours, not in the window: the page may be scrolled while an event is carried. */
  const onHours = (event: ReactPointerEvent<HTMLButtonElement>) => event.clientY - (event.currentTarget.closest(".wk-body")?.getBoundingClientRect().top ?? 0);

  return {
    now: carry, error,
    endedHere() {
      if (!carried.current) return false;
      carried.current = false;
      return true;
    },
    handle: (event) => !movable(event) ? {} : {
      onPointerDown(down) {
        if (down.button !== 0 || down.pointerType !== "mouse") return;
        grip.current = { event, x: down.clientX, y: onHours(down), was: minutesOf(event.start!), moved: false };
        down.currentTarget.setPointerCapture(down.pointerId);
      },
      onPointerMove(move) {
        const held = grip.current;
        if (!held || !move.currentTarget.hasPointerCapture(move.pointerId)) return;
        if (!held.moved && Math.hypot(move.clientX - held.x, onHours(move) - held.y) < 5) return;
        held.moved = true;
        const length = (Date.parse(event.end!) - Date.parse(event.start!)) / 60_000;
        const start = Math.max(0, Math.min(24 * 60 - length, snap(held.was + (onHours(move) - held.y) / HOUR * 60)));
        // The day whose column the pointer is over; outside the grid, the day it was last over.
        const columns = [...(move.currentTarget.closest(".wk-body")?.querySelectorAll<HTMLElement>(".wk-col") ?? [])];
        const over = columns.findIndex((column) => { const box = column.getBoundingClientRect(); return move.clientX >= box.left && move.clientX < box.right; });
        const day = over >= 0 && inRange(visible[over]) ? visible[over] : carry?.day ?? event.startDate;
        setError(null);
        setCarry({ event, day, start });
      },
      onPointerUp() {
        const held = grip.current, put = carry;
        grip.current = null;
        setCarry(null);
        if (!held?.moved) return;
        // The click that may follow this release is the carry's end; any later click is a click again.
        carried.current = true;
        window.setTimeout(() => { carried.current = false; }, 80);
        if (!put || (put.day === event.startDate && put.start === held.was)) return;
        const length = Date.parse(event.end!) - Date.parse(event.start!);
        const start = instant(put.day, clock(put.start));
        const when = { start: start.toISOString(), end: new Date(start.getTime() + length).toISOString() };
        if (event.proposed) {
          events.retime(event.id, when);
          api.op("calendar.retime", { proposal: event.proposed.id, step: event.proposed.step, when }).then(refused).catch((reason: Error) => { events.forgetRetime(event.id); setError(reason); });
          return;
        }
        // Drawn there at once, as one on its way; taken back if it is refused.
        const change: CalendarPending = { id: event.id, account: event.account, calendarId: event.calendarId, added: false, when };
        events.sent(change);
        api.op("calendar.edit", { account: event.account, id: event.id, when }).then(refused).catch((reason: Error) => { events.unsend(change); setError(reason); });
      },
      onPointerCancel() { grip.current = null; setCarry(null); },
    },
  };
}
