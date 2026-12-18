/** How the pages beside each other are ordered: in the tree, in a page's row of sub-pages, and for its previous and next
 * page. Each level has its own order: the pages at the top, and the pages under each page. Kept per device in
 * localStorage (like the text width): a phone and the Mac can differ. */
import { useSyncExternalStore } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";

export const PAGE_ORDERS = ["place", "name", "added", "modified"] as const;
export type PageOrder = (typeof PAGE_ORDERS)[number];

/** Each level's order, by the page the level is under ("" for the top), and `all`: the order of a level not given
 * its own. */
export interface PageOrders { readonly all: PageOrder; readonly levels: Readonly<Record<string, PageOrder>> }

const KEY = "zirma.notes.orders";
/** Before each level had its own, one order for every level: it becomes `all`. */
const ONE_KEY = "zirma.notes.order";
const NONE: PageOrders = { all: "place", levels: {} };
const listeners = new Set<() => void>();

const isOrder = (value: unknown): value is PageOrder => (PAGE_ORDERS as readonly unknown[]).includes(value);
const levelOf = (parent: string | null) => parent ?? "";

/** What a device kept: these levels' orders, or the one order from before. */
export function keptOrders(kept: string | null, one: string | null): PageOrders {
  try {
    const read = JSON.parse(kept ?? "null") as { all?: unknown; levels?: unknown } | null;
    if (read && typeof read === "object") {
      const levels = Object.entries(read.levels && typeof read.levels === "object" ? read.levels : {}).filter((entry): entry is [string, PageOrder] => isOrder(entry[1]));
      return { all: isOrder(read.all) ? read.all : "place", levels: Object.fromEntries(levels) };
    }
  } catch { /* unreadable: as if nothing was kept */ }
  return isOrder(one) ? { all: one, levels: {} } : NONE;
}

function stored(): PageOrders {
  try { return keptOrders(localStorage.getItem(KEY), localStorage.getItem(ONE_KEY)); } catch { return NONE; }
}
let current: PageOrders = typeof localStorage === "undefined" ? NONE : stored();

function keep(orders: PageOrders): void {
  current = orders;
  try {
    if (orders.all === "place" && !Object.keys(orders.levels).length) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(orders));
    localStorage.removeItem(ONE_KEY);
  } catch { /* lasts this visit */ }
  for (const listener of listeners) listener();
}

/** The order of the pages under `parent` (null: the top). */
export const orderOf = (orders: PageOrders, parent: string | null): PageOrder => orders.levels[levelOf(parent)] ?? orders.all;

/** The level of Zirma's pages at the top, apart from the user's: the folder they are kept in (modules/notes
 * library.ts ZIRMA_DIR), which no page of the user's can be called. */
export const ZIRMA_TOP = "zirma_notes";
/** The level `page` is in: the page it is under, or the top of its layer. */
export const levelAbove = (page: NotePage): string | null => page.parent ?? (page.zirma ? ZIRMA_TOP : null);

/** `orders` with the pages under `parent` in `order`. */
export function withOrder(orders: PageOrders, parent: string | null, order: PageOrder): PageOrders {
  const levels = { ...orders.levels };
  if (order === orders.all) delete levels[levelOf(parent)]; else levels[levelOf(parent)] = order;
  return { all: orders.all, levels };
}

/** `orders` after the page `from` became `to` (renamed or moved): the order of the pages under it, and under each of
 * its pages, goes with it. The same object when no level was under it. */
export function movedOrders(orders: PageOrders, from: string, to: string): PageOrders {
  const under = (level: string) => level === from || level.startsWith(`${from}/`);
  if (from === to || !Object.keys(orders.levels).some(under)) return orders;
  const levels = Object.fromEntries(Object.entries(orders.levels).map(([level, order]) => [under(level) ? to + level.slice(from.length) : level, order]));
  return { all: orders.all, levels };
}

export const setPageOrder = (parent: string | null, order: PageOrder) => keep(withOrder(current, parent, order));

export function movePageOrders(from: string, to: string): void {
  const orders = movedOrders(current, from, to);
  if (orders !== current) keep(orders);
}

export function usePageOrders(): PageOrders {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => current, () => NONE);
}

/** The choices, named, for a menu. */
export const orderChoices = () => PAGE_ORDERS.map((value) => ({ value, label: t(`notes.order.${value}`) }));

/** Names compared as people read them, whatever language the computer is set to: numbers as numbers (第 8 讲 before
 * 第 15 讲), names in letters first, then those in Chinese by their pinyin (北京 before 上海). The Chinese collation
 * alone would put Chinese first. */
const names = new Intl.Collator("zh", { numeric: true });
const HAN = /^\p{Script=Han}/u;
const inChinese = (page: NotePage) => Number(HAN.test(page.title));
export const byName = (a: NotePage, b: NotePage) => inChinese(a) - inChinese(b) || names.compare(a.title, b.title);
/** Where the user dragged it among the pages beside it, then by name: pages never placed come after (notes.md 4.5). */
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
