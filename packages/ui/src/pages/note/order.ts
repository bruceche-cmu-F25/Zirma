/** How the pages beside each other are ordered: in the tree, in a page's row of sub-pages, and for its previous and next
 * page. Kept per device in localStorage (like the text width): a phone and the Mac can differ. */
import { useSyncExternalStore } from "react";
import type { NotePage } from "@zirma/module-notes/types";

export const PAGE_ORDERS = ["place", "name", "added", "modified"] as const;
export type PageOrder = (typeof PAGE_ORDERS)[number];

const KEY = "zirma.notes.order";
const listeners = new Set<() => void>();

function stored(): PageOrder {
  try {
    const kept = localStorage.getItem(KEY);
    return (PAGE_ORDERS as readonly string[]).includes(kept ?? "") ? kept as PageOrder : "place";
  } catch { return "place"; }
}
let current: PageOrder = typeof localStorage === "undefined" ? "place" : stored();

export function setPageOrder(order: PageOrder): void {
  current = order;
  try { if (order === "place") localStorage.removeItem(KEY); else localStorage.setItem(KEY, order); } catch { /* lasts this visit */ }
  for (const listener of listeners) listener();
}

export function usePageOrder(): PageOrder {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => current, () => "place");
}

const byName = (a: NotePage, b: NotePage) => a.title.localeCompare(b.title, undefined, { numeric: true });
/** Where the user dragged it among the pages beside it, then by name, numbers as numbers (第 8 讲 before 第 15 讲): pages
 * never placed come after (notes.md 4.5). */
export const byPlace = (a: NotePage, b: NotePage) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || byName(a, b);
/** The page written in last first. */
const byModified = (a: NotePage, b: NotePage) => b.mtime - a.mtime || byName(a, b);

/** In the order they were added, first added first: a course's lectures come as they were taken. */
const byAdded = (a: NotePage, b: NotePage) => a.created - b.created || byName(a, b);

const ORDERS: Record<PageOrder, (a: NotePage, b: NotePage) => number> = { place: byPlace, name: byName, added: byAdded, modified: byModified };
export const orderBy = (order: PageOrder) => ORDERS[order];

/** The pages under `parent`, in this order. */
export const pagesUnder = (pages: readonly NotePage[], parent: string | null, order: PageOrder) =>
  pages.filter((page) => page.parent === parent).sort(orderBy(order));
