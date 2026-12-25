/** How a page is named in a page or by the model (docs/design/notes-seams.md §3.1): a link `[[path#heading|alias]]`,
 * an embed `![[path]]`, or the path itself, with or without `.md` and a `/` in front. Taken apart here once; which
 * page a name then names is the index's to say (page-index.ts `pageIn`, `resolveTarget`). Web addresses and
 * conversations are not page names (protocol `addressKey`).
 *
 * A file made in another app may have a link's own marks in its name (`C# 入门`, `a|b`), and no link can say it. A row
 * of a links component says such a page by its address instead (widget.ts `writeDoor`): `pageAddress`. */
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

/** Whether a link can say this path, or name: none of a link's own marks in it, no white space at an end. */
export const linkSays = (path: string): boolean => !/[#^|[\]]|^\s|\s$/.test(path);

const PAGE_ADDRESS = "zirma://page/";

/** A page's path as an address: `zirma://page/课/C%23%20入门`. Only the marks that would end it or be read as something
 * else are written as `%..`, so it can still be read in the file. */
export const pageAddress = (path: string): string => `${PAGE_ADDRESS}${path.replace(/[%#?^|[\]<>\s]/g, encodeURIComponent)}`;

/** The path a page's address says, exactly as the page has it; null for anything else. */
export function pageOfAddress(said: string): string | null {
  const path = said.startsWith(PAGE_ADDRESS) ? said.slice(PAGE_ADDRESS.length) : "";
  try { return decodeURIComponent(path) || null; } catch { return null; }
}
