/** How the pages beside each other are ordered, chosen for each level on each device (docs/design/notes-seams.md
 * §3.5): the pages at the top, Zirma's pages at the top, and the pages under each page. Kept in the world, a row per
 * device and level, so a level's order goes wherever its page moves, whoever moved it (follow.ts), and goes when the
 * page does (page-index.ts `dropIndexed`), to come back when it is put back from the trash (trash.ts); a phone and the
 * Mac still each have their own. */
import { type Migration, recordDomainEvent, Refused, type World } from "@zirma/module-kit";
import { getPage } from "./page-index.ts";
import { ZIRMA_DIR } from "./library.ts";
import type { LevelOrder, PageOrder } from "./types.ts";

export const LEVEL_ORDER_MIGRATIONS: Migration[] = [{
  id: "note:23",
  sql: `
CREATE TABLE note_orders (
  device TEXT NOT NULL,
  level TEXT NOT NULL,
  sort TEXT NOT NULL,
  PRIMARY KEY (device, level)
) STRICT;
CREATE INDEX note_orders_level ON note_orders(level);
`,
}];

/** The level that stands for every level not given an order of its own: the one order a device had before levels
 * had theirs. No page can be called it (library.ts `safeName`). */
export const EVERY_LEVEL = "*";
/** Levels that are not under a page: the top of the user's pages, the top of Zirma's, and every level. */
const OWN_LEVELS: ReadonlySet<string> = new Set(["", ZIRMA_DIR, EVERY_LEVEL]);

/** Every device's orders, for the snapshot: each device reads its own. */
export function levelOrders(world: World): LevelOrder[] {
  return world.db.prepare("SELECT device, level, sort FROM note_orders ORDER BY device, level").all()
    .map((row) => ({ device: row.device as string, level: row.level as string, order: row.sort as PageOrder }));
}

/** The pages of one level ordered one way on one device. Back to the order of every level, nothing is kept for it. A
 * level under a page that is not there is refused. Told as an event, so the device's other windows follow. */
export function setLevelOrder(world: World, input: LevelOrder): { ok: true } {
  if (!OWN_LEVELS.has(input.level) && !getPage(world, input.level)) throw new Refused("missing", "No such page");
  const every = input.level === EVERY_LEVEL ? "place"
    : (world.db.prepare("SELECT sort FROM note_orders WHERE device = ? AND level = ?").get(input.device, EVERY_LEVEL)?.sort as PageOrder | undefined) ?? "place";
  world.tx((db) => {
    if (input.order === every) db.prepare("DELETE FROM note_orders WHERE device = ? AND level = ?").run(input.device, input.level);
    else db.prepare("INSERT INTO note_orders (device, level, sort) VALUES (?, ?, ?) ON CONFLICT (device, level) DO UPDATE SET sort = excluded.sort").run(input.device, input.level, input.order);
    recordDomainEvent(world, { kind: "note.sorted", subject: "note:library", payload: { ...input } });
  });
  return { ok: true };
}
