/** A component's way to a read (reads.ts, docs/design/reads.md): what it shows, kept as reads.ts keeps it.
 *
 *   const page = useRead<PageDetail>(at ? query("note.page", { id: at }) : null);
 *   page.data      the newest answer for this read, never another's
 *   page.failed    why there is none, while there is none: <ReadFailed error={page.failed} retry={page.again} />
 *   page.again()   after something the user did here; settles once it is read again, with whether it could be
 *
 * null reads nothing. The read is known by its key: one made again at each render is the same read. */
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { useClient } from "./client.tsx";
import { readsOf, type Read, type Reading } from "./reads.ts";

export interface Held<T> extends Reading<T> {
  again(): Promise<boolean>;
}

const nothing: Reading<never> = { data: undefined, failed: null };
const holdNothing = () => () => {};

export function useRead<T>(read: Read<T> | null): Held<T> {
  const reads = readsOf(useClient());
  const key = read?.key ?? null;
  // The read as this render made it; the store keeps the first one made for its key.
  const latest = useRef(read);
  latest.current = read;
  const hold = useCallback((changed: () => void) => (key === null || !latest.current ? holdNothing() : reads.hold(latest.current as Read<unknown>, changed)), [reads, key]);
  const shown = useSyncExternalStore(hold, () => (key === null ? nothing : reads.get<T>(key)));
  const again = useCallback(() => (key === null ? Promise.resolve(false) : reads.again(key)), [reads, key]);
  return useMemo(() => ({ data: shown.data, failed: shown.failed, again }), [shown, again]);
}
