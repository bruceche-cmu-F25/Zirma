/** What the interface shows that the state snapshot does not hold (docs/design/reads.md): the open notes page, its
 * history, the bin, the models list… Each is a read, known by its name and input, and kept here, once for the whole
 * interface: a keyed store outside React that components hold through `useRead` (useRead.ts).
 *
 * What every read needs is written here and nowhere else:
 * - one request on the way for a read at a time; whatever changes while it is out makes exactly one more after it;
 * - a component sees only the read it asks for now, so an answer to one it left can never reach it;
 * - a read follows what makes it old: its part of the snapshot (a module's query, its module's revision), events the
 *   snapshot does not show, or, for what nothing tells of, the window coming back and the stream coming back;
 * - an answer that says what the last one said keeps the last one's objects (share.ts), and wakes no one;
 * - not read: said while nothing is shown yet; quiet once something is (errors.md §4.4).
 *
 * The state, its events and the window coming back are handed in by useZirma, which hears them; nothing here listens
 * to anything. Time is handed in too (`Clock`), so the rules are tested without a browser (test/reads.test.ts).
 */
import type { CoreEvent, StateResponse } from "@zirma/protocol";
import type { Client } from "./api.ts";
import { quietly } from "./failure.ts";
import { shared } from "./share.ts";

/** One thing the interface reads outside the snapshot. */
export interface Read<T> {
  /** Says which read this is: two holders with the same key share one. */
  key: string;
  run(api: Client): Promise<T>;
  /** The part of the snapshot it follows: when that is another value (compared as it is, so share.ts's kept objects
   * count as the same), it is read again. */
  follows?(state: StateResponse): unknown;
  /** A change the snapshot does not show: the events after which it is read again. */
  after?(event: CoreEvent): boolean;
  /** Nothing tells when it changed (the models list, skills, connectors): read again when the window comes back to
   * the front and when the stream comes back. */
  looked?: boolean;
}

/** A read as it stands: the newest answer, or why there is none. The same object until one of them changes. */
export interface Reading<T> {
  readonly data: T | undefined;
  /** Why it could not be read, while there is nothing to show; null once anything is shown. */
  readonly failed: unknown;
}

export interface Clock {
  /** Runs `run` in `ms`; what it hands back stops that. */
  after(ms: number, run: () => void): () => void;
}

export interface Reads {
  /** Shows a read: read now unless it is held already, then again whenever what it follows changes, until the
   * function handed back lets it go. `changed` is called whenever its `Reading` is another one. */
  hold(read: Read<unknown>, changed: () => void): () => void;
  get<T>(key: string): Reading<T>;
  /** Reads it again now (after something the user did). Settles once a request sent after this call has answered,
   * with whether it was read: a failure is said as `hold` says it, and what was shown stays. */
  again(key: string): Promise<boolean>;
  /** The state as just read (useZirma): the reads that follow a part of it that changed are read again. */
  saw(state: StateResponse): void;
  /** An event as it arrives (useZirma). */
  heard(event: CoreEvent): void;
  /** The window came back to the front, or the stream came back (useZirma). */
  looked(): void;
}

/** How long events are gathered before the reads they touch are read again: as long as the state waits. */
export const GATHER_MS = 120;

const NOTHING: Reading<never> = Object.freeze({ data: undefined, failed: null });

const realClock: Clock = {
  after(ms, run) { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
};

/** A module's query (`<module>.<name>`), read with `api.query` and following its module's snapshot, which the home
 * node says has changed whenever anything the module answers from may have (its own events, and those its
 * `snapshotAfter` names). `more` narrows or widens that. */
export function query<T>(name: `${string}.${string}`, input: object, more: Partial<Omit<Read<T>, "key" | "run">> = {}): Read<T> {
  const module = name.slice(0, name.indexOf("."));
  return {
    key: `${name} ${keyed(input)}`,
    run: (api) => api.query<T>(name, input),
    // An older home node sends no revisions, and every snapshot each time: its own object then says it.
    follows: (state) => state.revisions?.[module] ?? state.modules?.[module],
    ...more,
  };
}

/** JSON with every object's keys in order, so the same input is the same key however it was written. */
function keyed(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) => (part && typeof part === "object" && !Array.isArray(part)
    ? Object.fromEntries(Object.entries(part as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : part));
}

interface Entry {
  read: Read<unknown>;
  holders: Set<() => void>;
  shown: Reading<unknown>;
  /** A request is on the way. */
  out: boolean;
  /** Something changed while it was: read once more after it. */
  again: boolean;
  /** What it followed when the last request was sent. */
  seen: unknown;
  waiting: Array<{ after: number; settle: (read: boolean) => void }>;
  /** Let go by every holder: it goes unless held again first (React holds a thing twice in development). */
  leaving: (() => void) | null;
}

export function createReads(api: Client, options: { clock?: Clock; gatherMs?: number } = {}): Reads {
  const clock = options.clock ?? realClock;
  const gatherMs = options.gatherMs ?? GATHER_MS;
  const entries = new Map<string, Entry>();
  let state: StateResponse | null = null;
  let numbered = 0;
  const gathered = new Set<Entry>();
  let gathering = false;

  const show = (entry: Entry, next: Reading<unknown>) => {
    if (next.data === entry.shown.data && next.failed === entry.shown.failed) return;
    entry.shown = Object.freeze(next);
    for (const changed of [...entry.holders]) changed();
  };

  const send = (entry: Entry) => {
    if (entry.out) { entry.again = true; return; }
    entry.out = true;
    entry.again = false;
    // Requests are numbered across every read: `again` waits for one numbered after it was asked.
    const number = ++numbered;
    entry.seen = state && entry.read.follows ? entry.read.follows(state) : undefined;
    let run: Promise<unknown>;
    try { run = entry.read.run(api); } catch (error) { run = Promise.reject(error); }
    let read = false;
    const answered = run.then((data) => {
      if (entries.get(entry.read.key) !== entry) return;
      read = true;
      show(entry, { data: shared(entry.shown.data, data), failed: null });
    }, (error: unknown) => {
      if (entries.get(entry.read.key) !== entry) return;
      // Nothing to show yet: the holder says why. Something shown: it stays, and the next change reads again.
      if (entry.shown.data === undefined) show(entry, { data: undefined, failed: error });
      else throw error;
    });
    void quietly(answered, "refresh").then(() => {
      entry.out = false;
      const settled = entry.waiting.filter((one) => one.after < number);
      entry.waiting = entry.waiting.filter((one) => one.after >= number);
      for (const one of settled) one.settle(read);
      if (entry.again && entries.get(entry.read.key) === entry) send(entry);
    });
  };

  /** Reads again, after `gatherMs`, every held read marked meanwhile: one request each, however many marks. */
  const gather = (entry: Entry) => {
    gathered.add(entry);
    if (gathering) return;
    gathering = true;
    clock.after(gatherMs, () => {
      gathering = false;
      const due = [...gathered];
      gathered.clear();
      for (const one of due) if (entries.get(one.read.key) === one && one.holders.size) send(one);
    });
  };

  const leave = (entry: Entry) => {
    entries.delete(entry.read.key);
    gathered.delete(entry);
    for (const one of entry.waiting) one.settle(false);
    entry.waiting = [];
  };

  return {
    hold(read, changed) {
      let entry = entries.get(read.key);
      if (!entry) {
        entry = { read, holders: new Set(), shown: NOTHING, out: false, again: false, seen: undefined, waiting: [], leaving: null };
        entries.set(read.key, entry);
        send(entry);
      }
      entry.leaving?.();
      entry.leaving = null;
      const held = entry;
      held.holders.add(changed);
      return () => {
        held.holders.delete(changed);
        if (held.holders.size || held.leaving) return;
        held.leaving = clock.after(0, () => { held.leaving = null; if (!held.holders.size && entries.get(held.read.key) === held) leave(held); });
      };
    },
    get: <T>(key: string) => (entries.get(key)?.shown ?? NOTHING) as Reading<T>,
    again(key) {
      const entry = entries.get(key);
      if (!entry) return Promise.resolve(false);
      const after = numbered;
      return new Promise<boolean>((settle) => {
        entry.waiting.push({ after, settle });
        send(entry);
      });
    },
    saw(next) {
      state = next;
      for (const entry of entries.values()) {
        if (!entry.holders.size || !entry.read.follows) continue;
        // Asked before the state that would say so: what it saw then is still the thing to compare with.
        if (entry.read.follows(next) !== entry.seen) send(entry);
      }
    },
    heard(event) {
      for (const entry of entries.values()) if (entry.holders.size && entry.read.after?.(event)) gather(entry);
    },
    looked() {
      // Gathered too: the window coming back says so twice (focus, then visible), the stream maybe a third time.
      for (const entry of entries.values()) if (entry.holders.size && entry.read.looked) gather(entry);
    },
  };
}

const byClient = new WeakMap<Client, Reads>();

/** The reads kept for this client: one store for everything that talks to the same home node. */
export function readsOf(api: Client): Reads {
  let reads = byClient.get(api);
  if (!reads) byClient.set(api, reads = createReads(api));
  return reads;
}
