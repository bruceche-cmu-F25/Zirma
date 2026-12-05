/** Zirma changed one of its pages: told once, in a quiet corner with Look and Undo, not over the page's words: it is
 * about another page (notes-interaction.md §3.4). What it had done before the notes page first looked is not new, and
 * a change older than a few minutes is only in that page's history. The word goes after a few seconds; the dot in the
 * tree stays until that page is opened. */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { NotesSnapshot } from "@zirma/module-notes/types";

/** How long the word stays in the corner. */
const SHOWN_MS = 6000;

export interface KeptNews { page: string; entry: string; shown: boolean }

export function useKeptNews(snapshot: NotesSnapshot | undefined, at: string | null): { news: KeptNews | null; dismiss(): void } {
  /** The assistant's last change seen here. */
  const seen = useRef<string | null | undefined>(undefined);
  const [news, setNews] = useState<KeptNews | null>(null);
  const changed = useEffectEvent((kept: { page: string; entry: string }) => setNews({ page: kept.page, entry: kept.entry, shown: true }));
  useEffect(() => {
    if (!news?.shown) return;
    const quiet = setTimeout(() => setNews((was) => was && { ...was, shown: false }), SHOWN_MS);
    return () => clearTimeout(quiet);
  }, [news]);
  if (news && at === news.page && !news.shown) setNews(null);
  useEffect(() => {
    if (!snapshot) return;
    const kept = snapshot.kept;
    if (seen.current === undefined) { seen.current = kept?.entry ?? null; return; }
    if (!kept || kept.entry === seen.current) return;
    seen.current = kept.entry;
    if (Date.now() - Date.parse(kept.at) <= 5 * 60_000) changed(kept);
  }, [snapshot]);
  return { news, dismiss: () => setNews(null) };
}
