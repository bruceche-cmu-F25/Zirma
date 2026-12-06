/** The `[[` menu (notes.md 4.3): typing `[[` shows the names of pages, and choosing one puts in a link to it. A name no
 * page has yet can be linked too: the link is dashed, and clicking it makes the page. What was typed after `[[`, the
 * pages it finds, and the link a chosen page gets. Nothing here draws. */
import type { EditorState } from "prosemirror-state";
import { schema } from "./schema.ts";

/** A page the menu can offer: as the notes' list has it. */
export interface LinkPage { id: string; title: string; zirma: boolean; mtime: number; icon: string | null }

/** The words typed after `[[` in the cursor's line, with where the `[[` is; null when there is no menu to show. */
export function linkQuery(state: EditorState): { from: number; to: number; query: string } | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.inlineContent || $from.parent.type === schema.nodes.code_block || $from.parent.type === schema.nodes.raw) return null;
  // Links and other pieces are one character each here, as they are one position in the document.
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const found = /\[\[([^[\]\n|#^￼]{0,80})$/.exec(before);
  if (!found) return null;
  return { from: $from.pos - found[1].length - 2, to: $from.pos, query: found[1] };
}

/** The pages for what was typed, best first, at most `most`: the page with exactly that name, names that begin with
 * it, names that have it, then paths that have it ("课/l1"); the user's pages before Zirma's, then the last edited.
 * With nothing typed, the pages last edited. `fresh`: the name to link to as a page not made yet, when no page has
 * exactly that name. The page being written in is not offered. */
export function linkChoices(query: string, pages: readonly LinkPage[], here: string | null, most = 8): { pages: LinkPage[]; fresh: string | null } {
  const said = query.trim().replace(/\s+/g, " ");
  const lower = said.toLowerCase();
  const rank = (page: LinkPage) => {
    if (!lower) return 0;
    const title = page.title.toLowerCase();
    if (title === lower) return 0;
    if (title.startsWith(lower)) return 1;
    if (title.includes(lower)) return 2;
    // The path as the user sees it: Zirma's own folder is not a word of theirs.
    if (page.id.replace(/^zirma_notes\//, "").toLowerCase().includes(lower)) return 3;
    return -1;
  };
  const found = pages
    .filter((page) => page.id !== here)
    .map((page) => ({ page, rank: rank(page) }))
    .filter((one) => one.rank >= 0)
    .sort((a, b) => a.rank - b.rank || Number(a.page.zirma) - Number(b.page.zirma) || b.page.mtime - a.page.mtime || a.page.title.localeCompare(b.page.title))
    .slice(0, most)
    .map((one) => one.page);
  const named = pages.some((page) => page.title.toLowerCase() === lower);
  return { pages: found, fresh: said && !named ? said : null };
}

/** The link a chosen page gets: its name when no other page has that name (as Obsidian writes it), else its path,
 * shown by its name. */
export function linkTarget(page: LinkPage, pages: readonly LinkPage[]): { target: string; alias: string | null } {
  const lower = page.title.toLowerCase();
  const shared = pages.some((other) => other.id !== page.id && other.title.toLowerCase() === lower);
  return shared ? { target: page.id, alias: page.title } : { target: page.title, alias: null };
}
