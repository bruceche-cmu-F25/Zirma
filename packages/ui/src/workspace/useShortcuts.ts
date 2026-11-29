import { useEffect } from "react";
import type { PageDef } from "../shell/pages.tsx";

const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** The workspace's keys: ⌘K search (Spotlight-like), anywhere; ⌘J talk to Zirma; ⌘. Zirma's panel; ⌘\ the sidebar;
 * ⌘, Settings; ⌥1–9 the pages (not while typing). None while `off` (the first run is in front). */
export function useShortcuts({ off, pages, togglePalette, talk, toggleZirma, toggleNav, goPage }: {
  off: boolean;
  pages: PageDef[];
  /** Like Spotlight: one search field in the middle of the window, wherever you are. */
  togglePalette(): void;
  /** The cursor into where Zirma is talked to, the palette out of the way. */
  talk(): void;
  toggleZirma(): void;
  toggleNav(): void;
  goPage(key: string): void;
}): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (off) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const run = (action: () => void) => { event.preventDefault(); action(); };
      if (mod && key === "k") return run(togglePalette);
      // A page may take ⌘J first (Notes: the selected words go to the bar with it).
      if (mod && key === "j") return event.defaultPrevented ? undefined : run(talk);
      if (mod && key === ".") return run(toggleZirma);
      if (mod && key === "\\") return run(toggleNav);
      if (mod && key === ",") return run(() => goPage("core.settings"));
      if (event.altKey && !mod && /^Digit[1-9]$/.test(event.code) && !editable(event.target)) {
        const page = pages[Number(event.code.slice(5)) - 1];
        if (page) run(() => goPage(page.key));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [off, pages, togglePalette, talk, toggleZirma, toggleNav, goPage]);
}
