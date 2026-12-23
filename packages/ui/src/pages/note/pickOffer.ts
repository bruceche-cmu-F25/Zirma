/** What the notes page offers to bring into a question (docs/design/notes-agent.md §3.5; shell/pagePick.ts): the
 * user's pages in the tree's order, the likely ones first (what the open page links to and is linked from, then what
 * changed lately), and what a set of them is called (as 规整 names one, Connect.tsx). */
import { useEffect, useMemo, useRef } from "react";
import type { NotePage, PageDetail } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import type { PageOffer, PickPage } from "../../shell/pagePick.ts";
import { scopeTitle } from "./Connect.tsx";
import { orderBy, orderOf, type PageOrders } from "./order.ts";

/** How many pages the list suggests. */
const SUGGEST = 5;
const LINK = /\[\[([^\]|#\n]+)/g;

export function usePickOffer({ line, pages, at, detail, begin, blank, orders }: {
  line: PageLine | undefined;
  /** The user's ways to start a page (the notes' snapshot, modules/notes starters.ts). */
  begin: readonly string[];
  /** The open page has no words yet. */
  blank: boolean;
  /** The user's pages (not Zirma's). */
  pages: readonly NotePage[];
  at: string | null;
  detail: PageDetail | null;
  /** This device's order for each level (order.ts): the pages are offered in the tree's order. */
  orders: PageOrders;
}): void {
  const text = detail?.id === at ? detail?.text ?? "" : "";
  const mentions = detail?.id === at ? detail?.mentions : undefined;
  // The page list is made again on every render of the notes page: the offer changes only when what it says does.
  const pagesKey = pages.map((page) => `${page.id}\t${page.title}\t${page.parent}\t${page.mtime}\t${page.rank ?? ""}\t${page.file}`).join("\n");
  const pagesNow = useRef(pages);
  pagesNow.current = pages;
  const beginKey = begin.join("\n");
  const beginNow = useRef(begin);
  beginNow.current = begin;
  const offer = useMemo<PageOffer>(() => {
    const pages = pagesNow.current;
    const under = new Map<string | null, NotePage[]>();
    for (const page of pages) { const list = under.get(page.parent); if (list) list.push(page); else under.set(page.parent, [page]); }
    const walk = (parent: string | null, depth: number): PickPage[] => [...under.get(parent) ?? []].sort(orderBy(orderOf(orders, parent)))
      .flatMap((page) => [{ id: page.id, title: page.title, depth }, ...walk(page.id, depth + 1)]);
    const byName = new Map<string, string>();
    for (const page of pages) { byName.set(page.id, page.id); if (!byName.has(page.title)) byName.set(page.title, page.id); }
    const linked = [...text.matchAll(LINK)].flatMap((found) => byName.get(found[1].trim()) ?? []);
    const recent = pages.filter((page) => page.file).sort((a, b) => b.mtime - a.mtime).map((page) => page.id);
    const suggested = [...new Set([...linked, ...(mentions ?? []).filter((page) => !page.zirma).map((page) => page.id), ...recent])]
      .filter((id) => id !== at && pages.some((page) => page.id === id)).slice(0, SUGGEST);
    return {
      pages: walk(null, 0), suggested, at,
      titleOf: (ids) => scopeTitle(pages, ids),
      // With pages brought in: what 规整 does, said as a start (notes-agent.md §3.3b #4).
      starters: [t("notes.connect.chip.overview"), t("notes.connect.chip.compare"), t("notes.connect.chip.table"), t("notes.connect.chip.teach"), t("notes.connect.chip.quiz")],
      begin: beginNow.current,
      alone: !at || blank ? beginNow.current[0] ?? null : null,
      hints: [t("notes.hint.ask"), t("notes.hint.pages"), t("notes.hint.shorter"), t("notes.hint.drop")],
    };
  }, [pagesKey, orders, text, mentions, at, beginKey, blank]);
  // Taken back when the notes page goes, or offers another.
  const offerPages = line?.offerPages;
  useEffect(() => offerPages?.(offer), [offerPages, offer]);
}
