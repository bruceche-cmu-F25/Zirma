/** What a web address put in a page is shown with (docs/design/notes-interaction.md §3.2): the page's title, its site,
 * a line of what it says of itself, its site's icon, and for a video its cover.
 *
 * The home node reads them from the web once and keeps them here, by address. They are never written into the page:
 * the file keeps the address alone, as any Markdown reader has it. A device draws the card from what is kept, so
 * opening a page of the notes asks nothing of another site (the icon and the cover are served by the home node).
 * An address that could not be read is remembered for a while and then tried again when a page shows it.
 */
import { createHash } from "node:crypto";
import type { Migration, World } from "@zirma/module-kit";
import type { NoteCard } from "./types.ts";

export const CARD_MIGRATIONS: Migration[] = [{
  id: "note:18",
  sql: `
CREATE TABLE note_cards (
  key TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('read', 'failed')),
  title TEXT,
  site TEXT,
  description TEXT,
  icon_type TEXT,
  icon BLOB,
  cover_type TEXT,
  cover BLOB,
  read_at TEXT NOT NULL
) STRICT;
`,
}];

export interface CardImage { type: string; bytes: Uint8Array }

/** What was read of a page, as the home node's careful reader hands it over. */
export interface CardRead { title?: string; site?: string; description?: string; icon?: CardImage | null; cover?: CardImage | null }

/** Reads a page for its card. `cover`: the page's own picture is wanted too (a video's). Throws when the page cannot
 * be read. */
export type ReadCard = (url: string, options: { cover: boolean; language: string }) => Promise<CardRead>;

/** A page that could not be read is asked for again after this long, not at every opening of a page that links it. */
export const CARD_RETRY_MS = 60 * 60_000;
const MAX_URL = 2000;
/** What is kept of each: a title of a line, a description of two. */
const TITLE_CHARS = 300, SITE_CHARS = 80, DESCRIPTION_CHARS = 300;
/** A site's icon is small; a cover arrives already shrunk by the reader. Anything larger is not kept. */
const MAX_ICON_BYTES = 300 * 1024, MAX_COVER_BYTES = 512 * 1024;

/** The address as cards are kept by: without its fragment (the same page), as a URL writes it; null for what is not
 * an http or https address. */
export function cardAddress(input: string): string | null {
  if (input.length > MAX_URL) return null;
  let url: URL;
  try { url = new URL(input.trim()); } catch { return null; }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
  url.hash = "";
  return url.href;
}

const keyOf = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 32);
const FILE = /^card-([0-9a-f]{32})-(icon|cover)$/;

interface Row { key: string; url: string; state: "read" | "failed"; title: string | null; site: string | null; description: string | null; icon_type: string | null; cover_type: string | null; read_at: string }

function rowOf(world: World, key: string): Row | null {
  return (world.db.prepare("SELECT key, url, state, title, site, description, icon_type, cover_type, read_at FROM note_cards WHERE key = ?").get(key) as Row | undefined) ?? null;
}

function cardOfRow(row: Row): NoteCard {
  return {
    url: row.url, state: row.state,
    ...(row.title ? { title: row.title } : {}), ...(row.site ? { site: row.site } : {}), ...(row.description ? { description: row.description } : {}),
    ...(row.icon_type ? { icon: `card-${row.key}-icon` } : {}), ...(row.cover_type ? { cover: `card-${row.key}-cover` } : {}),
  };
}

/** The card kept for an address, or null when it was never looked up. */
export function cardOf(world: World, address: string): NoteCard | null {
  const url = cardAddress(address);
  const row = url ? rowOf(world, keyOf(url)) : null;
  return row ? cardOfRow(row) : null;
}

/** A card's icon or cover, by the name its card gave (the module's `file`). */
export function cardFile(world: World, name: string): CardImage | null {
  const found = FILE.exec(name);
  if (!found) return null;
  const part = found[2] as "icon" | "cover";
  const row = world.db.prepare(`SELECT ${part}_type AS type, ${part} AS bytes FROM note_cards WHERE key = ?`).get(found[1]) as { type: string | null; bytes: Uint8Array | null } | undefined;
  return row?.type && row.bytes ? { type: row.type, bytes: row.bytes } : null;
}

const clip = (value: string | undefined, max: number) => value?.replace(/\s+/g, " ").trim().slice(0, max) || null;
const fits = (image: CardImage | null | undefined, max: number) => (image && image.bytes.byteLength > 0 && image.bytes.byteLength <= max ? image : null);

function keep(world: World, url: string, read: CardRead | null, now: number): NoteCard {
  const key = keyOf(url);
  const icon = fits(read?.icon, MAX_ICON_BYTES), cover = fits(read?.cover, MAX_COVER_BYTES);
  world.tx((db) => {
    db.prepare(`INSERT INTO note_cards (key, url, state, title, site, description, icon_type, icon, cover_type, cover, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET state = excluded.state, title = excluded.title, site = excluded.site, description = excluded.description,
        icon_type = excluded.icon_type, icon = excluded.icon, cover_type = excluded.cover_type, cover = excluded.cover, read_at = excluded.read_at`)
      .run(key, url, read ? "read" : "failed", clip(read?.title, TITLE_CHARS), clip(read?.site, SITE_CHARS), clip(read?.description, DESCRIPTION_CHARS),
        icon?.type ?? null, icon?.bytes ?? null, cover?.type ?? null, cover?.bytes ?? null, new Date(now).toISOString());
  });
  return cardOfRow(rowOf(world, key)!);
}

/** The look-ups on their way, per world (a test opens several in one process): a page that shows one address twice,
 * or two devices opening it at once, ask the site once. */
const underway = new WeakMap<World, Map<string, Promise<NoteCard>>>();

/** The card for an address: the one kept, or read now and kept. A page that cannot be read is kept as failed (and
 * answered so until CARD_RETRY_MS has passed). With the web switched off nothing is read: what is kept is answered,
 * else `off`. Null for what is not a web address. */
export async function lookUpCard(world: World, address: string, read: ReadCard | undefined, options: { webOn: boolean; cover: boolean; language: string; now?: number }): Promise<NoteCard | null> {
  const url = cardAddress(address);
  if (!url) return null;
  const now = options.now ?? Date.now();
  const kept = rowOf(world, keyOf(url));
  if (kept?.state === "read") return cardOfRow(kept);
  if (!options.webOn || !read) return kept ? cardOfRow(kept) : { url, state: "off" };
  if (kept && now - Date.parse(kept.read_at) < CARD_RETRY_MS) return cardOfRow(kept);
  let waiting = underway.get(world);
  if (!waiting) underway.set(world, waiting = new Map());
  const going = waiting.get(url);
  if (going) return going;
  const look = read(url, { cover: options.cover, language: options.language })
    .then((found) => found, () => null)
    .then((found) => keep(world, url, found, now))
    .finally(() => waiting.delete(url));
  waiting.set(url, look);
  return look;
}
