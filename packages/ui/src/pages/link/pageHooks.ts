/** Whether the page (not the window) is narrow: below this width the tree folds into the page, areas first, then
 * category after category, tapped into. */
import { useEffect, useState, type RefObject } from "react";

const NARROW = 720;

export function useNarrowPage(page: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const element = page.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW));
    observer.observe(element);
    return () => observer.disconnect();
  }, [page]);
  return narrow;
}

/** ⌘F on the page goes to its own field, while the page is the one on screen. */
export function useFindKey(page: RefObject<HTMLElement | null>, field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const find = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "f" && page.current?.offsetParent) { event.preventDefault(); field.current?.focus(); field.current?.select(); }
    };
    document.addEventListener("keydown", find);
    return () => document.removeEventListener("keydown", find);
  }, [page, field]);
}
