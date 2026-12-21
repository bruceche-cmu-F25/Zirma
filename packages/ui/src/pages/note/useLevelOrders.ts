/** This device's order for each level of pages (order.ts), as the Notes page hands it down: read from the notes'
 * snapshot, with an order just chosen here shown at once, before the snapshot says it. What this browser kept before
 * the notes kept orders is moved into the notes once, then forgotten (docs/design/notes-seams.md §3.5). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LevelOrder, PageOrder } from "@zirma/module-notes/types";
import { deviceId } from "../../api.ts";
import { quietly, refusal } from "../../failure.ts";
import { EVERY_LEVEL, KEPT_KEY, KEPT_ONE_KEY, keptOrders, keptRows, orderOf, ordersOf, withOrder, type OrdersHere, type PageOrders } from "./order.ts";

type Answer = { error?: string; code?: string };

/** What this browser kept before the notes kept orders, or null when it kept nothing (or cannot be read). */
function inBrowser(): PageOrders | null {
  try {
    const kept = localStorage.getItem(KEPT_KEY), one = localStorage.getItem(KEPT_ONE_KEY);
    return kept === null && one === null ? null : keptOrders(kept, one);
  } catch { return null; /* no storage here (a private window): nothing was kept in it */ }
}

/** `send` writes one level's order (op `note.sort`) and answers as the op does; `failed` tells the user an order that
 * could not be kept, and the order shown goes back. */
export function useLevelOrders(rows: readonly LevelOrder[] | undefined, send: (row: LevelOrder) => Promise<Answer>, failed: (error: unknown) => void): OrdersHere {
  // A new snapshot comes with every save; this device's orders change only when one of them does.
  const keptKey = JSON.stringify(ordersOf(rows, deviceId));
  const kept = useMemo(() => JSON.parse(keptKey) as PageOrders, [keptKey]);
  // Chosen here, by level, until the snapshot says it; at first, what this browser kept, until it is moved.
  const [chosen, setChosen] = useState<Readonly<Record<string, PageOrder>>>(() => Object.fromEntries(keptRows(inBrowser() ?? { all: "place", levels: {} }).map((row) => [row.level, row.order])));
  const latest = useRef({ send, failed });
  latest.current = { send, failed };

  useEffect(() => setChosen((now) => {
    const left = Object.entries(now).filter(([level, order]) => (level === EVERY_LEVEL ? kept.all : orderOf(kept, level)) !== order);
    return left.length === Object.keys(now).length ? now : Object.fromEntries(left);
  }), [kept]);

  // Once the notes are there: what this browser kept goes into them. A level under a page deleted since is refused
  // and left out; a request that fails leaves it all in the browser for the next time the notes open.
  const moving = useRef(false);
  const ready = rows !== undefined;
  useEffect(() => {
    if (!ready || moving.current) return;
    const old = inBrowser();
    if (!old) return;
    moving.current = true;
    void quietly((async () => {
      for (const row of keptRows(old)) await latest.current.send({ device: deviceId, ...row });
      localStorage.removeItem(KEPT_KEY);
      localStorage.removeItem(KEPT_ONE_KEY);
    })(), "housekeeping");
  }, [ready]);

  const orders = useMemo(() => Object.entries(chosen).reduce((orders, [level, order]) => withOrder(orders, level, order), kept), [kept, chosen]);
  const set = useCallback((parent: string | null, order: PageOrder) => {
    const level = parent ?? "";
    setChosen((now) => ({ ...now, [level]: order }));
    const back = (error: unknown) => {
      setChosen((now) => {
        if (now[level] !== order) return now;
        const { [level]: _gone, ...rest } = now;
        return rest;
      });
      latest.current.failed(error);
    };
    latest.current.send({ device: deviceId, level, order }).then((answer) => { if (answer.error) back(refusal(answer)); }, back);
  }, []);
  return useMemo(() => ({ orders, set }), [orders, set]);
}
