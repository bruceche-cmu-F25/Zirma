/** A page's id is its path (library.ts `idOf`), so whatever is kept by that path has to move when the page does: its
 * history, its place in the tree, an open tidying, Zirma's suggestions for it, a batch that writes under it. Every
 * table of this module says here whether it is kept by a page's path and, if so, how it follows; one function moves
 * them all, the conversations about the page with them (the core's refs), and what is kept outside the notes by a
 * page's path (the todo list's sources, through the module's `onMoved`); every way a page moves calls it
 * (docs/design/notes-agent.md 3.10 #2). The test reads the tables a world really has and fails on one that is not
 * listed, so a new table cannot be forgotten. */
import { followRefs, orElse, type World } from "@zirma/module-kit";
import { parentOf } from "./library.ts";

/** A page that moved from one path to another. `under`: the pages under it moved with it, as they do when it is
 * renamed or moved in Zirma; false when only this one page is known to have moved (a file seen moved in the folder,
 * a page of Zirma's taken by the user). */
export interface Move { from: string; to: string; under: boolean }

/** What keeps something outside the notes by a page's path, told of each move in a world (the module's `onMoved`). */
export type OutsideFollow = (world: World, move: Move) => void;

/** Each world's follower outside the notes: the notes module that opens a world's library names it (context.ts). */
const outside = new WeakMap<World, OutsideFollow>();

/** From now on the moves of the pages in `world` are also told to `follow`, wherever they come from: a rename in
 * Zirma, an undo, a file seen moved in the folder. */
export function followOutside(world: World, follow: OutsideFollow): void {
  outside.set(world, follow);
}

/** Where a path is after the move, or null when the move does not touch it. */
export function movedPath(path: string, move: Move): string | null {
  if (path === move.from) return move.to;
  if (move.under && path.startsWith(`${move.from}/`)) return move.to + path.slice(move.from.length);
  return null;
}

type Follow = (world: World, move: Move) => void;

/** The rows whose `column` is this page's path, and with `under` those of the pages under it: a condition and its
 * values. Paths are compared letter by letter. Not with LIKE, which takes `Trip/…` for `trip/…`: they are the old and
 * the new place of a page renamed in only the case of its name, or two pages where the disk tells them apart. SQLite
 * counts the prefix it cuts: JavaScript's `length` counts an emoji as two characters. */
function about(column: string, page: string, under: boolean): { sql: string; values: string[] } {
  if (!under) return { sql: `${column} = ?`, values: [page] };
  return { sql: `(${column} = ? OR substr(${column}, 1, length(?) + 1) = ? || '/')`, values: [page, page, page] };
}

/** Columns that hold a page's path. SQLite counts where the old path ends: JavaScript's `length` counts an emoji as
 * two characters and `substr` as one, so its count would cut into what comes after. */
function columns(table: string, ...names: string[]): Follow {
  return (world, { from, to, under }) => {
    for (const column of names) {
      const old = about(column, from, under);
      world.db.prepare(`UPDATE ${table} SET ${column} = ? || substr(${column}, length(?) + 1) WHERE ${old.sql}`).run(to, from, ...old.values);
    }
  };
}

/** A column of JSON in which `pages` finds the paths, changed in place by `move`. Only rows that mention the old
 * path are read. */
function json<T>(table: string, column: string, key: string, pages: (value: T, move: (path: string | null) => string | null) => boolean): Follow {
  return (world, move) => {
    const mention = JSON.stringify(move.from).slice(1, -1);
    const rows = world.db.prepare(`SELECT ${key} AS key, ${column} AS value FROM ${table} WHERE instr(${column}, ?) > 0`).all(mention);
    const update = world.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`);
    for (const row of rows) {
      const value = JSON.parse(row.value as string) as T;
      const changed = pages(value, (path) => (path === null ? null : movedPath(path, move)));
      if (changed) update.run(JSON.stringify(value), row.key as string);
    }
  };
}

/** Whether the table keeps anything by this page's path, or with `under` by the path of a page under it. */
function keeps(world: World, table: string, column: string, page: string, under: boolean): boolean {
  const { sql, values } = about(column, page, under);
  return !!world.db.prepare(`SELECT 1 FROM ${table} WHERE ${sql} LIMIT 1`).get(...values);
}

/** Drops what the table keeps by this page's path, and with `under` by the paths of the pages under it. */
function drop(world: World, table: string, column: string, page: string, under: boolean): void {
  const { sql, values } = about(column, page, under);
  world.db.prepare(`DELETE FROM ${table} WHERE ${sql}`).run(...values);
}

const all = (...follows: Follow[]): Follow => (world, move) => { for (const follow of follows) follow(world, move); };

/** A page keeps its place among the pages beside it only when it stays under the same parent (a rename); moved under
 * another, it goes after the pages there. Pages under it keep their places. A place left at the new path by a page
 * that was there before is dropped first. Nothing at the old path, nothing to do: a move followed once in Zirma is
 * seen again when the folder is read right after, and must not drop the places it just moved. */
const order: Follow = (world, move) => {
  const { from, to, under } = move;
  if (!keeps(world, "note_order", "id", from, under)) return;
  drop(world, "note_order", "id", to, under);
  if (parentOf(from) !== parentOf(to)) drop(world, "note_order", "id", from, false);
  columns("note_order", "id")(world, move);
};

/** When a page was added stays with it wherever it goes; one left at the new path by a page that was there before is
 * dropped first. Nothing at the old path, nothing to do, as for the order above. */
const added: Follow = (world, move) => {
  const { from, to, under } = move;
  if (!keeps(world, "note_added", "id", from, under)) return;
  drop(world, "note_added", "id", to, under);
  columns("note_added", "id")(world, move);
};

/** The order each device chose for the pages under a page (level-orders.ts) goes with it, and the orders under its
 * pages with theirs; an order left at the new path by a page that was there before is dropped first, as for the order
 * above. */
const levelOrders: Follow = (world, move) => {
  const { from, to, under } = move;
  if (!keeps(world, "note_orders", "level", from, under)) return;
  drop(world, "note_orders", "level", to, under);
  columns("note_orders", "level")(world, move);
};

/** The marks of the blocks Zirma wrote (marks.ts) go with the page, keyed by its path and a block's fingerprint; marks
 * left at the new path by a page that was there before are dropped first, as for the order above. */
const marks: Follow = (world, move) => {
  const { from, to, under } = move;
  if (!keeps(world, "note_marks", "page", from, under)) return;
  drop(world, "note_marks", "page", to, under);
  columns("note_marks", "page")(world, move);
};

/** Every table of the notes module: how it follows a page that moved, or why it does not need to. */
export const NOTE_TABLES: Readonly<Record<string, Follow | string>> = {
  // The rename entries' `extra` keeps the old and new names: that is the record of the move (connect.ts
  // `currentPage` reads it), so only the page each entry is about moves.
  note_history: columns("note_history", "page"),
  note_order: order,
  note_added: added,
  note_orders: levelOrders,
  note_marks: marks,
  note_tidy: columns("note_tidy", "page"),
  // A reject's `sources` are the link names written in its words, not paths.
  note_rejects: columns("note_rejects", "page"),
  // `key` is what the suggestion was when it was made, so the same one is not made twice; it stays.
  note_suggestions: all(
    columns("note_suggestions", "page", "under"),
    json<Array<{ page: string | null }>>("note_suggestions", "sources", "id", (sources, move) => {
      let changed = false;
      for (const source of sources) { const to = move(source.page); if (to) { source.page = to; changed = true; } }
      return changed;
    }),
  ),
  // A batch writes its pages under `parent`; each item is the page made for a file or the one it went into.
  note_batch: all(
    columns("note_batch", "parent"),
    json<Array<{ page: string | null; into: string | null }>>("note_batch", "items", "id", (items, move) => {
      let changed = false;
      for (const item of items) {
        const page = move(item.page), into = move(item.into);
        if (page) { item.page = page; changed = true; }
        if (into) { item.into = into; changed = true; }
      }
      return changed;
    }),
  ),
  // A save of a conversation: the pages it read, where the new page goes, and the page it made.
  note_connect: all(
    columns("note_connect", "parent", "page", "into_page"),
    json<string[]>("note_connect", "pages", "id", (pages, move) => {
      let changed = false;
      pages.forEach((page, i) => { const to = move(page); if (to) { pages[i] = to; changed = true; } });
      return changed;
    }),
  ),
  note_pages: "The index of the folder, read again from the files on every pass (indexLibrary).",
  note_links: "Part of the index: the links in each page, read again with it.",
  note_refs: "Part of the index: the web addresses and conversations each page uses, read again with it.",
  note_text: "Part of the index: each page's words for search, read again with it.",
  note_files: "Files put in pages, by their own path in the folder, read again on every pass.",
  note_cards: "What was read of a web address (its title, icon, cover), kept by the address: no page in it.",
  note_file_pages: "Part of the files' index, read again with it.",
  note_file_text: "Part of the files' index, read again with it.",
  note_library: "Which folder is the library: no page in it.",
  note_rules: "The ways to start a page, and the user's old words on how to tidy or explain: no page in it.",
  note_compile: "When Zirma last went through the notes, and whether it may: no page in it.",
  note_pending: "One-time steps on the folder still to do after an upgrade: no page in it.",
  note_skips: "Subjects of Zirma's own it no longer keeps, by name, not by path.",
  note_kept: "Zirma's copy of its own pages, which do not move; taking one sets this by hand (history.ts, adopt).",
};

/** Moves everything kept by a page's path to its new one. Following the same move again changes nothing. Only inside a
 * world transaction. */
export function followPage(world: World, move: Move): void {
  if (move.from === move.to) return;
  for (const follow of Object.values(NOTE_TABLES)) if (typeof follow === "function") follow(world, move);
  // The conversations about the page are the core's to keep; module-kit moves them (notes-agent.md 3.10 #1).
  followRefs(world, NOTE_MODULE, move);
  // What is kept outside the notes follows in the same transaction. The page moves whatever becomes of that: a
  // follower that fails takes back only its own changes, and the operator's log says so.
  const follow = outside.get(world);
  if (follow) orElse(`notes: what is kept by [[${move.from}]] outside the notes could not follow it to [[${move.to}]]`, () => world.tx(() => follow(world, move)), undefined);
}

/** How the core names this module's pages in a conversation's refs: `note:<path>`. */
export const NOTE_MODULE = "note";
