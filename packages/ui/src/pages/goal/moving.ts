/** Going into a folder and coming back out of it, drawn as one movement (goals.css "Into a folder and back out"): the
 * folders (Shelf.tsx) and an open one (Goals.tsx) both start it. */
import { flushSync } from "react-dom";

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Waits until something matching is on the page, for `ms` at most. */
const drawn = (selector: string, ms: number) => new Promise<void>((resolve) => {
  if (document.querySelector(selector)) { resolve(); return; }
  const done = () => { watcher.disconnect(); clearTimeout(timer); resolve(); };
  const watcher = new MutationObserver(() => { if (document.querySelector(selector)) done(); });
  const timer = setTimeout(done, ms);
  watcher.observe(document.body, { childList: true, subtree: true });
});

/** One such movement at a time. */
let under = false;

/** Going into a folder and coming back out of it is one movement (goals.css "Into a folder"). Opening: the sheet in
 * the folder drawn for `id` grows out of it into the inside at once, in one motion (it no longer waits for the front
 * to lean open first: that stop half way read as a stutter, the user 2026-12-16). Closing: the
 * workbench shrinks back to the sheet held out of its folder, which then drops in, out of sight, while the folder shuts. `change` is the going
 * itself. With no folder for `id` on the page (one just made) the workbench only comes into view. Without view
 * transitions, with reduced motion, with the window out of view or with one such movement under way, it just goes. */
export function moving(way: "open" | "close", id: string, change: () => void): void {
  const root = document.documentElement;
  if (typeof document.startViewTransition !== "function" || still.matches || document.visibilityState !== "visible" || under) { change(); return; }
  under = true;
  const find = () => document.querySelector<HTMLElement>(`.gl-folder[data-id="${CSS.escape(id)}"]`);
  let folder: HTMLElement | null = null;
  // Both marks go at once: the folder, no longer held open, shuts on its own transition.
  const done = () => { delete root.dataset.folder; if (folder) delete folder.dataset.moving; under = false; };
  const go = () => {
    root.dataset.folder = way;
    document.startViewTransition(async () => {
      flushSync(change);
      // Opening waits a moment for what the folder opens on to be read (its overview; a page on
      // its middle; on a phone its overview), so that what grows out of the folder is that itself.
      if (way === "open") await drawn(".ov-in, .dk-sheet .nt-doc, .gl-bench .bw, .gl-empty", 500);
      else { folder = find(); if (folder) folder.dataset.moving = ""; }
    }).finished.then(done, done);
  };
  if (way === "open") folder = find();
  if (way === "open" && folder) folder.dataset.moving = "";
  go();
}
