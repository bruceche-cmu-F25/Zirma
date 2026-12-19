/** Where each web address and each conversation is used in the notes (docs/design/notes-links-chats.md §6): the
 * line 「用在：《Kafka》《分布式系统》」 under a link on the Links page and at the head of a conversation. Part of the
 * index: every time a page is read, the addresses in it are read with it, by the rule that draws them (a bare address,
 * `<address>`, a link on words, a conversation's `[its title](zirma://chat/<id>)`); a picture put in by its address is
 * not a use of it. The Links page and the Chats page ask `note.used` and know nothing of what a page says. */
import type { Migration, World } from "@zirma/module-kit";
import type { Inline } from "./markdown/index.ts";

/** The pages read again after this, so every page's addresses are in the table: with no fingerprint and a size no
 * file has, the next pass takes each page for changed (as MATERIALS_MIGRATIONS did). */
export const REFS_MIGRATIONS: Migration[] = [{
  id: "note:21",
  sql: `
CREATE TABLE note_refs (
  page TEXT NOT NULL,
  address TEXT NOT NULL
) STRICT;
CREATE INDEX note_refs_page ON note_refs(page);
CREATE INDEX note_refs_address ON note_refs(address);
UPDATE note_pages SET fp = NULL, size = -1 WHERE file = 1;
`,
}];

const CHAT = /^zirma:\/\/chat\/([A-Za-z0-9_-]{1,64})$/i;
const BARE = /^<?(https?:\/\/[^\s<>]+)>?$/i;
const LINKED = /^\[(?:\\.|[^\\\]])*\]\(\s*<?([^\s<>)]+)>?(?:\s+"(?:\\.|[^"\\])*")?\s*\)$/;

/** One form for an address, so two ways of writing it are one: a conversation's as it is (its id keeps its case); a
 * web address with no fragment, its host in lower case and no `/` at the end of its path. Null for anything else. */
export function refKey(address: string): string | null {
  const text = address.trim();
  const chat = CHAT.exec(text);
  if (chat) return `zirma://chat/${chat[1]}`;
  if (!/^https?:\/\/./i.test(text) || text.length > 2000) return null;
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  url.hash = "";
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.pathname === "/" && !url.search ? url.href.replace(/\/$/, "") : url.href;
}

/** The addresses a page's pieces use, each once, in the order they come. */
export function refsOf(runs: Iterable<Inline>): string[] {
  const found = new Set<string>();
  for (const run of runs) {
    let address: string | null = null;
    if (run.t === "atom" && !run.raw.startsWith("!")) address = BARE.exec(run.raw.trim())?.[1] ?? LINKED.exec(run.raw.trim())?.[1] ?? null;
    else if (run.t === "text" && run.href) address = run.href;
    const key = address === null ? null : refKey(address);
    if (key) found.add(key);
  }
  return [...found];
}

/** Puts down a page's addresses as they are now; touches the table only when they changed. */
export function writeRefs(world: World, page: string, refs: readonly string[]): void {
  const { db } = world;
  const old = db.prepare("SELECT address FROM note_refs WHERE page = ? ORDER BY rowid").all(page).map((row) => row.address as string);
  if (old.length === refs.length && refs.every((ref, i) => ref === old[i])) return;
  db.prepare("DELETE FROM note_refs WHERE page = ?").run(page);
  const insert = db.prepare("INSERT INTO note_refs (page, address) VALUES (?, ?)");
  for (const ref of refs) insert.run(page, ref);
}

export interface UsedPage { id: string; title: string }

/** The pages each address is used in, the user's own before Zirma's, by name; by the address as it was asked. An
 * address used nowhere, or that is not one, has none. */
export function usedIn(world: World, addresses: readonly string[]): Record<string, UsedPage[]> {
  const keys = new Map(addresses.map((address) => [address, refKey(address)]));
  const wanted = [...new Set([...keys.values()].filter((key): key is string => !!key))];
  const byKey = new Map<string, UsedPage[]>();
  if (wanted.length) {
    const rows = world.db.prepare(`SELECT r.address, p.id, p.title FROM note_refs r JOIN note_pages p ON p.id = r.page
      WHERE r.address IN (${wanted.map(() => "?").join(", ")}) ORDER BY p.zirma, lower(p.title), p.id`).all(...wanted);
    for (const row of rows) {
      const key = row.address as string;
      byKey.set(key, [...(byKey.get(key) ?? []), { id: row.id as string, title: row.title as string }]);
    }
  }
  return Object.fromEntries(addresses.map((address) => [address, byKey.get(keys.get(address) ?? "") ?? []]));
}
