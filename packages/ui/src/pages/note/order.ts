/** How the pages beside each other are ordered: in the tree, in a page's row of sub-pages, and for its previous and next
 * page. Each level has its own order: the pages at the top, and the pages under each page. Kept in the notes for each
 * device (modules/notes level-orders.ts, docs/design/notes-seams.md §3.5): a phone and the Mac can differ, and a
 * level's order goes wherever its page moves, whoever moved it. The Notes page reads this device's rows from the
 * snapshot and hands them down (`PageOrdersContext`, useLevelOrders.ts). */
import { createContext, useContext } from "react";
import { PAGE_ORDERS, type LevelOrder, type NotePage, type PageOrder } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";

export { PAGE_ORDERS, type PageOrder };

/** Each level's order, by the page the level is under ("" for the top), and `all`: the order of a level not given
 * its own. */
export interface PageOrders { readonly all: PageOrder; readonly levels: Readonly<Record<string, PageOrder>> }

/** The level that stands for every level not given its own (level-orders.ts `EVERY_LEVEL`). */
export const EVERY_LEVEL = "*";
const NONE: PageOrders = { all: "place", levels: {} };

const isOrder = (value: unknown): value is PageOrder => (PAGE_ORDERS as readonly unknown[]).includes(value);
const levelOf = (parent: string | null) => parent ?? "";

/** One device's orders, out of every device's rows. */
export function ordersOf(rows: readonly LevelOrder[] | undefined, device: string): PageOrders {
  let all: PageOrder = "place";
  const levels: Record<string, PageOrder> = {};
  for (const row of rows ?? []) {
    if (row.device !== device || !isOrder(row.order)) continue;
    if (row.level === EVERY_LEVEL) all = row.order;
    else levels[row.level] = row.order;
  }
  return { all, levels };
}

/** Where this browser kept its orders before the notes kept them: moved into the notes once, then forgotten. */
export const KEPT_KEY = "zirma.notes.orders";
/** Before each level had its own, one order for every level: it becomes `all`. */
export const KEPT_ONE_KEY = "zirma.notes.order";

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

/** The rows that put what a device kept into the notes: the order of every level first, then each level's own. */
export function keptRows(kept: PageOrders): Array<{ level: string; order: PageOrder }> {
  return [...(kept.all === "place" ? [] : [{ level: EVERY_LEVEL, order: kept.all }]), ...Object.entries(kept.levels).map(([level, order]) => ({ level, order }))];
}

/** The order of the pages under `parent` (null: the top). */
export const orderOf = (orders: PageOrders, parent: string | null): PageOrder => orders.levels[levelOf(parent)] ?? orders.all;

/** The level of Zirma's pages at the top, apart from the user's: the folder they are kept in (modules/notes
 * library.ts ZIRMA_DIR), which no page of the user's can be called. */
export const ZIRMA_TOP = "zirma_notes";
/** The level `page` is in: the page it is under, or the top of its layer. */
export const levelAbove = (page: NotePage): string | null => page.parent ?? (page.zirma ? ZIRMA_TOP : null);

/** `orders` with the pages under `parent` in `order` (`EVERY_LEVEL`: every level not given its own). */
export function withOrder(orders: PageOrders, parent: string | null, order: PageOrder): PageOrders {
  if (parent === EVERY_LEVEL) return { all: order, levels: orders.levels };
  const levels = { ...orders.levels };
  if (order === orders.all) delete levels[levelOf(parent)]; else levels[levelOf(parent)] = order;
  return { all: orders.all, levels };
}

/** This device's orders where a page shows pages, and the way to choose one level's. */
export interface OrdersHere { readonly orders: PageOrders; set(parent: string | null, order: PageOrder): void }
export const PageOrdersContext = createContext<OrdersHere | null>(null);
function useOrdersHere(): OrdersHere {
  const here = useContext(PageOrdersContext);
  if (!here) throw new Error("No page orders here: render inside the Notes page's <PageOrdersContext>.");
  return here;
}
export const usePageOrders = (): PageOrders => useOrdersHere().orders;
export const useSetPageOrder = (): OrdersHere["set"] => useOrdersHere().set;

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
