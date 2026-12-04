/** The modules' snapshots, kept between the things that could change them (docs/design/module-host.md §4).
 *
 * A snapshot is most of what a device is sent (a calendar, an inbox) and seldom what changed: writing a note says
 * nothing new about the calendar. So each module's snapshot is worked out once and kept, with its revision (a digest
 * of what it says), until something that could change it has happened:
 * - an event of its own was recorded (`<id>.…`), or one of the kinds it names in `snapshotAfter`;
 * - one of its operations was carried out (`<id>.…`): an operation may change what the page shows and record nothing;
 * - the home node ran a pass of that module (a sync, a delivery): those write without always recording an event;
 * - the day changed (a snapshot may say what today is);
 * - it has been kept for `maxAgeMs`. This last one is the bound on a mistake: a module that reads something it did
 *   not name is at most that long behind.
 *
 * In development every kept snapshot is worked out again when it is read, and one that was kept wrongly is logged
 * with the events recorded since, so the missing kind is seen long before a release (`verify`).
 */
import { createHash } from "node:crypto";
import { localDate, onCommands, onEvents, type World } from "@zirma/core";
import type { ZirmaModule } from "@zirma/module-kit";
import type { ModuleSnapshotPatch } from "@zirma/protocol";

/** How long a snapshot is kept at most. */
const MAX_AGE_MS = 30_000;

export interface Snapshot { snapshot: unknown; revision: string; patch?: ModuleSnapshotPatch }
export interface Snapshots {
  /** A module's snapshot and its revision; null for a module that has none. */
  read(id: string): Snapshot | null;
  /** Something outside the events may have changed it. */
  touch(id: string): void;
  close(): void;
}

interface Kept extends Snapshot { at: number; day: string; stale: boolean; since: Set<string> }

const revisionOf = (snapshot: unknown) => createHash("sha1").update(JSON.stringify(snapshot)).digest("base64url").slice(0, 16);

export function keepSnapshots({ world, modules, verify = false, log = () => {}, maxAgeMs = MAX_AGE_MS, now = Date.now, today = localDate }: {
  world: World; modules: readonly ZirmaModule[];
  /** Work every snapshot out again when it is read, and say when a kept one was wrong. */
  verify?: boolean;
  log?(message: string): void; maxAgeMs?: number;
  /** The clock, for tests. */
  now?(): number; today?(): string;
}): Snapshots {
  const kept = new Map<string, Kept>();
  const watched = modules.filter((module) => module.snapshot).map((module) => ({ id: module.id, after: [`${module.id}.`, ...(module.snapshotAfter ?? [])] }));
  const off = onEvents(world, (kinds) => {
    for (const { id, after } of watched) {
      const entry = kept.get(id);
      if (!entry) continue;
      if (verify) for (const kind of kinds) if (entry.since.size < 24) entry.since.add(kind);
      if (!entry.stale) for (const kind of kinds) if (after.some((prefix) => kind.startsWith(prefix))) { entry.stale = true; break; }
    }
  });

  // An operation of a module, whatever it recorded.
  const offCommands = onCommands(world, (commands) => {
    for (const command of commands) {
      const entry = kept.get(command.slice(0, command.indexOf(".")));
      if (entry) entry.stale = true;
    }
  });

  return {
    read(id) {
      const module = modules.find((one) => one.id === id);
      if (!module?.snapshot) return null;
      const at = now(), day = today();
      const entry = kept.get(id);
      const fresh = !!entry && !entry.stale && entry.day === day && at - entry.at < maxAgeMs;
      if (fresh && !verify) return entry;
      const snapshot = module.snapshot(world);
      const revision = revisionOf(snapshot);
      // A module that reads the clock may differ for that alone, whatever else was recorded meanwhile: it is not told
      // on (the thirty seconds still bound it).
      if (fresh && revision !== entry.revision && !module.snapshotReadsClock) {
        log(`snapshot of ${id}: changed while it was kept. Recorded since: ${[...entry.since].join(", ") || "nothing"}. Name what changes it in the module's snapshotAfter.`);
      }
      const next: Kept = { snapshot, revision, at, day, stale: false, since: new Set() };
      if (entry) {
        if (entry.revision === revision) next.patch = entry.patch;
        else {
          const changes = module.snapshotPatch?.(entry.snapshot, snapshot);
          if (changes != null) next.patch = { from: entry.revision, changes };
        }
      }
      kept.set(id, next);
      return next;
    },
    touch(id) { const entry = kept.get(id); if (entry) entry.stale = true; },
    close() { off(); offCommands(); kept.clear(); },
  };
}
