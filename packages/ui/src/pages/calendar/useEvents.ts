/** Every event there is to draw: the mirror's, those on their way to Google, and what Zirma proposes. A change made
 * on this page is drawn at once, before the home node has told of it. */
import { useEffect, useMemo, useState } from "react";
import type { Proposal } from "@zirma/protocol";
import type { CalendarPending, CalendarSnapshot, CalendarWhen } from "@zirma/module-calendar/types";
import { proposedEvents, whenFields, withPending, type Shown } from "./model.ts";

export interface Events {
  all: Shown[];
  /** A change that was just saved: drawn until the next snapshot (which has it: on its way, or already Google's). */
  sent(change: CalendarPending): void;
  /** Takes back one that was refused. */
  unsend(change: CalendarPending): void;
  /** Where a proposed event was just put down: drawn there until the proposals come back with it. */
  retime(id: string, when: CalendarWhen): void;
  /** Only offer a decision once every event in this proposal shows the persisted time. */
  proposalFor(event: Shown): Proposal | undefined;
  forgetRetime(id: string): void;
}

export function useEvents(snapshot: CalendarSnapshot | undefined, proposals: readonly Proposal[] | undefined): Events {
  const [sent, setSent] = useState<CalendarPending[]>([]);
  const [retimed, setRetimed] = useState<Record<string, CalendarWhen>>({});
  useEffect(() => setRetimed({}), [proposals]);
  useEffect(() => setSent([]), [snapshot]);

  const all = useMemo(() => {
    const sources = snapshot?.sources ?? [];
    return [
      ...withPending(snapshot?.events ?? [], [...(snapshot?.pending ?? []), ...sent], sources),
      ...proposedEvents(proposals ?? [], sources).map((event) => (retimed[event.id] ? { ...event, ...whenFields(retimed[event.id]) } : event)),
    ];
  }, [snapshot, sent, proposals, retimed]);

  return {
    all,
    proposalFor(event) {
      const id = event.proposed?.id;
      if (!id || all.some((other) => other.proposed?.id === id && retimed[other.id])) return undefined;
      return proposals?.find((proposal) => proposal.id === id);
    },
    sent: (change) => setSent((current) => [...current, change]),
    unsend: (change) => setSent((current) => current.filter((one) => one !== change)),
    retime: (id, when) => setRetimed((current) => ({ ...current, [id]: when })),
    forgetRetime: (id) => setRetimed(({ [id]: _, ...rest }) => rest),
  };
}
