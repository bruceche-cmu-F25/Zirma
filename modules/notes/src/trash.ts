/** A page on its way to the library's trash and back (notes.md 4.4 #5). Its files go through writes.ts; what the user
 * chose about it is kept by its path outside them (its place among the pages beside it, when it was added, the order
 * of the pages under it) and leaves the index with it (page-index.ts `dropIndexed`), so that a new page by its name
 * starts afresh. Here that is taken down before the page goes, for the history entry that can put it back, and given
 * back with it. */
import type { World } from "@zirma/module-kit";
import { parentOf, type Library } from "./library.ts";
import { indexLibrary } from "./page-index.ts";
import { pageWrites } from "./writes.ts";

/** What was kept of a page and the pages under it. Each row starts with where its page was under the one deleted
 * ("" for that page itself, "/Week 1" for one under it): the entry follows when a page above is renamed meanwhile, and
 * these with it. */
interface Places {
  ranks: Array<[under: string, rank: number]>;
  added: Array<[under: string, at: number]>;
  orders: Array<[under: string, device: string, sort: string]>;
}

/** What a history entry keeps of a page in the trash: where its files are, and what to give back with them (absent in
 * an entry written before it was kept). */
export interface Trashed { place: string; places?: Places }

/** Moves a page and the pages under it (`pageOnly`: the page alone) to the trash and out of the index. The answer goes
 * into the history entry that can put it back. */
export function toTrash(world: World, library: Library, page: string, options?: { pageOnly?: boolean }): Trashed {
  const places = placesOf(world, page);
  const place = pageWrites(world, library).trash(page, options);
  indexLibrary(world, library);
  return { place, places };
}

/** Puts a page back from the trash, with the pages that went with it, as they were. */
export function fromTrash(world: World, library: Library, page: string, trashed: Trashed): void {
  pageWrites(world, library).restore(page, trashed.place);
  indexLibrary(world, library);
  if (trashed.places) givePlaces(world, page, trashed.places);
}

function placesOf(world: World, page: string): Places {
  const rows = (table: string, id: string, columns: string) => world.db
    .prepare(`SELECT substr(${id}, length(?1) + 1) AS under, ${columns} FROM ${table} WHERE ${id} = ?1 OR substr(${id}, 1, length(?1) + 1) = ?1 || '/'`).all(page);
  return {
    ranks: rows("note_order", "id", "rank").map((row) => [row.under as string, row.rank as number]),
    added: rows("note_added", "id", "at").map((row) => [row.under as string, row.at as number]),
    orders: rows("note_orders", "level", "device, sort").map((row) => [row.under as string, row.device as string, row.sort as string]),
  };
}

function givePlaces(world: World, page: string, places: Places): void {
  const { db } = world;
  // Only to pages that did come back: one taken out of the trash by hand must leave nothing for a new page by its name.
  const there = db.prepare("SELECT 1 FROM note_pages WHERE id = ?");
  const back = <Row extends [string, ...unknown[]]>(rows: Row[]) => rows.filter(([under]) => there.get(page + under));
  makeRoom(world, page, places.ranks.find(([under]) => under === "")?.[1]);
  const rank = db.prepare("INSERT INTO note_order (id, rank) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET rank = excluded.rank");
  for (const [under, at] of back(places.ranks)) rank.run(page + under, at);
  const added = db.prepare("INSERT INTO note_added (id, at) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at");
  for (const [under, at] of back(places.added)) added.run(page + under, at);
  const order = db.prepare("INSERT INTO note_orders (device, level, sort) VALUES (?, ?, ?) ON CONFLICT (device, level) DO UPDATE SET sort = excluded.sort");
  for (const [under, device, sort] of back(places.orders)) order.run(device, page + under, sort);
}

/** The pages beside it may have been put in another order while it was away. It still goes back to the place it had in
 * the list: when a page has that place now, that one and those after it move down by one and keep their order. */
function makeRoom(world: World, page: string, rank: number | undefined): void {
  if (rank === undefined) return;
  const beside = "id IN (SELECT id FROM note_pages WHERE parent IS ? AND id <> ?)";
  const parent = parentOf(page);
  if (!world.db.prepare(`SELECT 1 FROM note_order WHERE rank = ? AND ${beside}`).get(rank, parent, page)) return;
  world.db.prepare(`UPDATE note_order SET rank = rank + 1 WHERE rank >= ? AND ${beside}`).run(rank, parent, page);
}
