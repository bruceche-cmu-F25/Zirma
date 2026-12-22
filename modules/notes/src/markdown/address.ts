/** How a page is named in a page or by the model (docs/design/notes-seams.md §3.1): a link `[[path#heading|alias]]`,
 * an embed `![[path]]`, or the path itself, with or without `.md` and a `/` in front. Taken apart here once; which
 * page a name then names is the index's to say (page-index.ts `pageIn`, `resolveTarget`). Web addresses and
 * conversations are not page names (protocol `addressKey`). */
import { splitWikiLink } from "./wikilink.ts";

export interface PageRef {
  /** The page's path as named: no brackets, `.md` or `/` in front; not yet looked up. */
  path: string;
  /** After `#`: a heading in the page (`#a#b` for one under another). */
  heading?: string;
  /** After `^`: a block in the page. */
  block?: string;
  /** After `|`: the words the link shows. */
  alias?: string;
}

/** A page name taken apart, or null for what is not one (nothing, a link's brackets inside, a line break, an address). */
export function pageRef(text: string): PageRef | null {
  const said = text.trim();
  const link = /^!?\[\[([^[\]\n]+)\]\]$/.exec(said);
  if (!link && (/[[\]\n]/.test(said) || /^[a-z][a-z0-9+.-]*:\/\//i.test(said))) return null;
  const { target, alias } = splitWikiLink(link ? link[1] : said);
  const cut = target.search(/[#^]/);
  const path = (cut === -1 ? target : target.slice(0, cut)).trim().replace(/\.md$/i, "").replace(/^\/+/, "").trim();
  if (!path) return null;
  const tail = cut === -1 ? "" : target.slice(cut);
  const block = /\^([^#^\s]+)$/.exec(tail)?.[1];
  const heading = tail.startsWith("#") ? tail.slice(1).replace(/#?\^[^#^\s]+$/, "").trim() : "";
  return { path, ...(heading ? { heading } : {}), ...(block ? { block } : {}), ...(alias?.trim() ? { alias: alias.trim() } : {}) };
}
