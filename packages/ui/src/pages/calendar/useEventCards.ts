/** What is open over the calendar (cards.tsx): one event's details, the event being typed, or the question before a
 * delete; and how a new event is started. */
import { useEffect, useState } from "react";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import { useClient } from "../../client.tsx";
import { clock, draftOf, same, type Draft, type Shown, type Target } from "./model.ts";
import { quietly } from "../../failure.ts";

export interface EventCards {
  picked: Shown | null;
  draft: Draft | null;
  setDraft(draft: Draft | null): void;
  /** The event the user is being asked about deleting. */
  removing: CalendarEvent | null;
  /** A new event was asked for and no calendar here can take one. */
  noWrite: boolean;
  open(event: Shown): void;
  edit(event: CalendarEvent): void;
  askDelete(event: CalendarEvent): void;
  /** Puts away what is open: the question first, then the draft, then the event. */
  close(): void;
  closePicked(): void;
  closeRemoving(): void;
  /** Whether a new event can be started on `day`. */
  canPlace(day: string): boolean;
  /** A new event on `day` from minute `at` to `until`. One already being typed is put there instead: placing it is
   * part of typing it. An event being changed stays where its fields say. */
  place(day: string, at: number, until: number): void;
}

export function useEventCards({ events, targets, connected, inRange }: {
  events: Shown[]; targets: Target[];
  /** Some calendar is connected (if none can be written to, the user is told why nothing happened). */
  connected: boolean;
  /** The days the mirror holds: an event outside them would not be seen again here. */
  inRange(day: string): boolean;
}): EventCards {
  const api = useClient();
  const [picked, setPicked] = useState<Pick<CalendarEvent, "account" | "id"> | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<CalendarEvent | null>(null);
  const [noWrite, setNoWrite] = useState(false);

  // An event's notes are read when it is opened to be changed; until then (or if they cannot be) they are left alone.
  const editing = draft?.event;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only when another event is being changed, not at each change to the draft
  useEffect(() => {
    if (!editing) return;
    let live = true;
    void quietly(api.query<{ notes?: string }>("calendar.event", { account: editing.account, id: editing.id }).then((answer) => {
      if (live && typeof answer.notes === "string") setDraft((current) => current?.event && same(current.event, editing) && current.notes === null ? { ...current, notes: answer.notes!, notesWere: answer.notes! } : current);
    }), "best-effort");
    return () => { live = false; };
  }, [editing?.account, editing?.id]);

  return {
    picked: picked ? events.find((event) => same(event, picked)) ?? null : null,
    draft, setDraft, removing,
    noWrite: noWrite && !targets.length,
    open(event) { if (event.draft) return; setDraft(null); setNoWrite(false); setPicked({ account: event.account, id: event.id }); },
    edit(event) { setPicked(null); setDraft(draftOf(event)); },
    askDelete(event) { setDraft(null); setRemoving(event); },
    close: () => (removing ? setRemoving(null) : draft ? setDraft(null) : setPicked(null)),
    closePicked: () => setPicked(null),
    closeRemoving: () => setRemoving(null),
    canPlace: (day) => targets.length > 0 && inRange(day) && !draft?.event,
    place(day, at, until) {
      if (!targets.length) return setNoWrite(connected);
      if (!inRange(day) || draft?.event) return;
      const time = { allDay: false, date: day, endDate: day, start: clock(at), end: clock(until), span: 0 };
      setPicked(null);
      setDraft(draft ? { ...draft, ...time } : { account: targets[0].account, calendarId: targets[0].id, title: "", location: "", notes: "", notesWere: "", ...time });
    },
  };
}
