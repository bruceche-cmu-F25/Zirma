/** Parts: which of the user's long-running things something belongs to (docs/design/one-place.md §6). A piece of
 * work (a todo, an automation, a proposal) is `part` of at most one `whole` (a goal); both are named as refs,
 * `<module>:<its id>`, the way refs.ts names things. The core keeps the pairs and knows nothing of what a whole is:
 * the goals module names its goals, and any module hangs its own things on one through module-kit, without importing
 * the goals module or adding a column of its own.
 *
 * Only things whose id never changes go here. A thing named by where it is (a page of the notes) is part of a goal
 * by being in its folder, not by a row in this table. */
import { recordDomainEvent } from "./events.ts";
import { iso } from "./ids.ts";
import type { World } from "./world.ts";

const REF = /^[a-z][a-z0-9_-]{0,63}:[\s\S]{1,1000}$/;
/** As many parts as one question may ask about at once. */
const MAX_ASKED = 500;

export class PartError extends Error {
  override name = "PartError";
}

function checked(ref: string): string {
  if (typeof ref !== "string" || !REF.test(ref)) throw new PartError("Invalid ref");
  return ref;
}

export interface Part {
  part: string;
  /** When it was put on this whole. */
  at: string;
}

/** Puts `part` on `whole`, taking it off another whole if it was on one; `null` takes it off. Answers whether
 * anything changed. Recorded as `part.put` or `part.taken`, about the part. */
export function setWhole(world: World, part: string, whole: string | null, now = world.now()): boolean {
  checked(part);
  if (whole !== null && checked(whole) === part) throw new PartError("A thing is not part of itself");
  return world.tx((db) => {
    const was = (db.prepare("SELECT whole FROM core_parts WHERE part = ?").get(part)?.whole as string | undefined) ?? null;
    if (was === whole) return false;
    if (whole === null) {
      db.prepare("DELETE FROM core_parts WHERE part = ?").run(part);
      recordDomainEvent(world, { kind: "part.taken", subject: part, payload: { from: was }, now });
    } else {
      db.prepare(`INSERT INTO core_parts (part, whole, at) VALUES (?, ?, ?)
        ON CONFLICT (part) DO UPDATE SET whole = excluded.whole, at = excluded.at`).run(part, whole, iso(now));
      recordDomainEvent(world, { kind: "part.put", subject: part, payload: was ? { whole, from: was } : { whole }, now });
    }
    return true;
  });
}

/** The whole a thing is part of, or null. */
export function wholeOf(world: World, part: string): string | null {
  return (world.db.prepare("SELECT whole FROM core_parts WHERE part = ?").get(checked(part))?.whole as string | undefined) ?? null;
}

/** The wholes of several things at once (a list draws each row's goal): only those that are part of one. */
export function wholesOf(world: World, parts: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const asked = [...new Set(parts)].slice(0, MAX_ASKED).map(checked);
  if (!asked.length) return out;
  const rows = world.db.prepare(`SELECT part, whole FROM core_parts WHERE part IN (${asked.map(() => "?").join(", ")})`).all(...asked);
  for (const row of rows) out.set(row.part as string, row.whole as string);
  return out;
}

/** What is part of a whole, in the order it was put there; with `module`, only that module's things. */
export function partsOf(world: World, whole: string, module?: string): Part[] {
  const prefix = module === undefined ? "" : `${module}:`;
  const rows = world.db.prepare(`SELECT part, at FROM core_parts WHERE whole = ? AND substr(part, 1, ?) = ? ORDER BY at, part`)
    .all(checked(whole), prefix.length, prefix);
  return rows.map((row) => ({ part: row.part as string, at: row.at as string }));
}

/** A thing is gone for good (deleted, not archived): it is part of nothing, and nothing is part of it. Nothing is
 * recorded: the thing's own module records that it is gone. Call it in the transaction that removes the thing. */
export function dropParts(world: World, ref: string): void {
  checked(ref);
  world.tx((db) => { db.prepare("DELETE FROM core_parts WHERE part = ? OR whole = ?").run(ref, ref); });
}
