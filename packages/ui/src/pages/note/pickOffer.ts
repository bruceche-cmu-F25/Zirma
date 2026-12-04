/** What the notes page offers to bring into a question (docs/design/notes-agent.md §3.5; shell/pagePick.ts): the
 * user's pages in the tree's order, the likely ones first (what the open page links to and is linked from, then what
 * changed lately), and what a set of them is called (as 规整 names one, Connect.tsx). */
import { useEffect, useMemo, useRef } from "react";
import type { NotePage, PageDetail } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import type { PageOffer, PickPage } from "../../shell/pagePick.ts";
import { scopeTitle } from "./Connect.tsx";
import { orderBy, usePageOrder } from "./order.ts";

/** How many pages the list suggests. */
const SUGGEST = 5;
const LINK = /\[\[([^\]|#\n]+)/g;

export function usePickOffer({ line, pages, at, detail }: {
  line: PageLine | undefined;
  /** The user's pages (not Zirma's). */
  pages: readonly NotePage[];
  at: string | null;
  detail: PageDetail | null;
}): void {
  const order = usePageOrder();
  const text = detail?.id === at ? detail?.text ?? "" : "";
  const mentions = detail?.id === at ? detail?.mentions : undefined;
  // The page list is made again on every render of the notes page: the offer changes only when what it says does.
  const pagesKey = pages.map((page) => `${page.id}\t${page.title}\t${page.parent}\t${page.mtime}\t${page.rank ?? ""}\t${page.file}`).join("\n");
  const pagesNow = useRef(pages);
  pagesNow.current = pages;
  const offer = useMemo<PageOffer>(() => {
    const pages = pagesNow.current;
    const under = new Map<string | null, NotePage[]>();
    for (const page of pages) { const list = under.get(page.parent); if (list) list.push(page); else under.set(page.parent, [page]); }
    const sort = orderBy(order);
    const walk = (parent: string | null, depth: number): PickPage[] => [...under.get(parent) ?? []].sort(sort)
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
      starters: [t("notes.connect.chip.overview"), t("notes.connect.chip.teach"), t("notes.connect.chip.quiz")],
    };
  }, [pagesKey, order, text, mentions, at]);
  // Taken back when the notes page goes, or offers another.
  const offerPages = line?.offerPages;
  useEffect(() => offerPages?.(offer), [offerPages, offer]);
}
