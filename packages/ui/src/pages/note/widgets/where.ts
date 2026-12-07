/** Where a component's words lead (docs/design/workbench.md §5.3): which folder a page is in, which page a door or
 * a quick note names. Nothing here draws or asks the home node anything. */
import type { NotePage } from "@zirma/module-notes/types";

/** The folder a page is in (`目标/学机器学习`); null for a page at the top of the notes. */
export const folderOf = (page: string): string | null => (page.includes("/") ? page.slice(0, page.lastIndexOf("/")) : null);

/** The page a name leads to from a folder: the page of that name in the folder, else the page at that path, else the
 * only page of that name anywhere. Null when there is none, or when several elsewhere share the name. */
export function pageNamed(pages: readonly NotePage[], folder: string | null, said: string): NotePage | null {
  const name = said.trim().replace(/\.md$/i, "").toLowerCase();
  if (!name) return null;
  const real = pages.filter((page) => page.file);
  const here = folder === null ? undefined : real.find((page) => page.id.toLowerCase() === `${folder.toLowerCase()}/${name}`);
  if (here) return here;
  const exact = real.find((page) => page.id.toLowerCase() === name);
  if (exact) return exact;
  const named = real.filter((page) => page.title.toLowerCase() === name);
  return named.length === 1 ? named[0] : null;
}

/** How a door names a page: by its name alone when it is in the bench's folder, else by its path. */
export function doorTarget(page: Pick<NotePage, "id" | "title" | "parent">, folder: string | null): string {
  return page.parent === folder ? page.title : page.id;
}

/** The page quick notes go to: the name a component says (`page: 速记`), in its folder. Null for a name that is
 * none, or that leads out of the folder. */
export function jotPage(folder: string | null, said: string): string | null {
  const name = said.trim().replace(/^\[\[(.*)\]\]$/, "$1").replace(/\.md$/i, "").replace(/^\.\//, "").trim();
  if (!name || name.split("/").some((part) => !part.trim() || part === ".." || part === ".")) return null;
  return folder === null ? name : `${folder}/${name}`;
}

/** A site as a door names it under its name: `leetcode.com`. */
export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}
