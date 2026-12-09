/** A quick note kept on a page of the user's (docs/design/workbench.md §5.2, 速记): the words go at the end of the
 * page, under the day's heading (markdown/jot.ts). The page is made the first time something is noted on it, never
 * before. They are the user's own words, so the write is theirs: one of the page's ordinary saves, in its history. */
import { localDate, type World } from "@zirma/module-kit";
import { createPage, savePage } from "./domain.ts";
import { inZirma, safeName, type Library } from "./library.ts";
import { appendJot } from "./markdown/index.ts";

export type JotAnswer =
  /** `made`: the page did not exist before this note. */
  | { ok: true; id: string; made: boolean }
  | { ok: false; reason: "empty" | "zirma" | "bad_name" | "changed" };

/** The page a note goes to, as its path is kept: every part a name a file can have. Null when a part has none. */
function pageId(said: string): string | null {
  const parts = said.split("/").map((part) => safeName(part));
  return parts.length && parts.every(Boolean) ? parts.join("/") : null;
}

/** Notes `text` on the page `id`, under `today` (the user's local day). */
export function jotOnPage(world: World, library: Library, libraryId: string, input: { id: string; text: string; today?: string }): JotAnswer {
  const id = pageId(input.id);
  if (!id) return { ok: false, reason: "bad_name" };
  if (inZirma(id)) return { ok: false, reason: "zirma" };
  const today = input.today ?? localDate();
  const read = library.read(id);
  const text = appendJot(read?.text ?? "", input.text, today);
  if (text === null) return { ok: false, reason: "empty" };
  if (!read) {
    const slash = id.lastIndexOf("/");
    const made = createPage(world, library, { parent: slash === -1 ? null : id.slice(0, slash), title: id.slice(slash + 1), text: `---\ncreated: ${today}\n---\n${text}` });
    return { ok: true, id: made.id, made: true };
  }
  // Saved from the version just read: a page being written elsewhere in this instant is not written over.
  const saved = savePage(world, library, libraryId, { library: libraryId, id, base: read.fp, text });
  return saved.ok ? { ok: true, id, made: false } : { ok: false, reason: "changed" };
}
