/** Reads the library again a moment after a file in it changes (another app, a sync service). Follows the library
 * when the user points the notes elsewhere. The home node's own saves are read at once; seeing them again here costs
 * one look at a file's time and size.
 *
 * It is the notes module's own work on the home node (index.ts `start`); what it needs comes in as `options`. */
import { watch, type FSWatcher } from "node:fs";

/** How long after the last change the library is read. */
const SETTLE_MS = 400;
/** How often it looks whether the notes were pointed at another folder. */
const FOLLOW_MS = 10_000;

export interface WatchOptions {
  /** Where the library is now. Throws while there is none to watch. */
  root(): string;
  /** Reads just these pages again; false when that could not be done, and the whole folder is read instead. */
  indexChanged(ids: readonly string[]): boolean;
  /** Reads the whole folder again; resolves when done. */
  sync(): Promise<void>;
  log(message: string): void;
}

const hidden = (path: string) => path.split(/[\\/]/).some((part) => part.startsWith("."));

export function watchLibrary(options: WatchOptions): () => void {
  let watcher: FSWatcher | null = null;
  let root = "";
  let timer: NodeJS.Timeout | undefined;
  let running = false, again = false;
  /** The pages the watcher saw change since the last read; null: something it could not name (read everything). */
  let names: Set<string> | null = new Set();
  // A change during a pass gets one more pass after it: the running one may have listed the folder already.
  const read = () => {
    if (running) { again = true; return; }
    const changed = names;
    names = new Set();
    running = true;
    // Just the pages that changed when the watcher named them all (a save, an edit in another app); the whole
    // folder otherwise (a move, a folder, a file it could not name).
    const quick = !!changed?.size && options.indexChanged([...changed]);
    (quick ? Promise.resolve() : options.sync()).catch((error: Error) => options.log(`notes: ${error.message}`)).finally(() => {
      running = false;
      if (again) { again = false; read(); }
    });
  };
  const pass = (name: string | null) => {
    if (!name) names = null;
    else if (names) {
      const path = name.split(/[\\/]/).join("/");
      if (/\.md$/i.test(path) && !hidden(path)) names.add(path.replace(/\.md$/i, ""));
      else if (!hidden(path)) names = null;
    }
    clearTimeout(timer);
    timer = setTimeout(read, SETTLE_MS);
  };
  const follow = () => {
    let now: string;
    try { now = options.root(); } catch { return; }
    if (now === root && watcher) return;
    watcher?.close();
    watcher = null;
    root = now;
    try {
      watcher = watch(root, { recursive: true }, (_event, name) => {
        // Saving writes a temporary file first, and versions go to the trash: neither is a page.
        if (name && hidden(String(name))) return;
        pass(name ? String(name) : null);
      });
      watcher.on("error", () => { watcher?.close(); watcher = null; });
    } catch (error) {
      options.log(`notes: cannot watch ${root}: ${(error as Error).message}`);
    }
    pass(null);
  };
  follow();
  const every = setInterval(follow, FOLLOW_MS);
  every.unref();
  return () => { clearInterval(every); clearTimeout(timer); watcher?.close(); };
}
