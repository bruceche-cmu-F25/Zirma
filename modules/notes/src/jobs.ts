/** The notes' work in the background: the model's jobs (the weekly pass that keeps the page about the user, tidying a
 * page or a batch of files, saving a conversation as a page), watching the folder for other apps' changes, taking a
 * batch's next file as soon as the run before it ends, and the pass that reads the folder into the index. */
import { AsyncResource } from "node:async_hooks";
import { logFailure, orElse, userLocale, type ZirmaModule } from "@zirma/module-kit";
import { setLibraryError } from "./domain.ts";
import { syncLibrary, tryIndexFiles } from "./page-index.ts";
import { pruneHistory } from "./history.ts";
import { LibraryError } from "./library.ts";
import { pruneSources } from "./layer.ts";
import { compileInstructions, compilePassRun } from "./compile.ts";
import { tidyInstructions } from "./tidy.ts";
import { readMaterials } from "./material.ts";
import { nextBatchRun } from "./batch.ts";
import { connectInstructions } from "./connect.ts";
import { watchLibrary } from "./watch.ts";
import type { NotesContext } from "./context.ts";
import type { NotesTools } from "./tools.ts";

export function notesJobs(context: NotesContext, tools: Pick<NotesTools, "compile" | "tidy" | "connect">): Pick<ZirmaModule, "jobs" | "start" | "sync"> {
  const { options, open, ready } = context;
  return {
    jobs: {
      // The weekly pass that keeps the page about the user (notes-two-layers.md 4.5): the home node asks `due` when.
      compile: {
        instructions: (world) => compileInstructions(userLocale(world)), tools: tools.compile,
        // A pass that reads the week's pages and finds nothing new about the user has done its job (compile.ts).
        doneWhenCompleted: true,
        due: (world, clock) => {
          const locale = userLocale(world);
          return compilePassRun(world, clock, { locale, prune: () => { pruneSources(world, ready(world).library, locale); } });
        },
      },
      // One page the user pasted into and asked to have tidied (notes-zirma.md 2.2), or one file of a batch
      // (notes-study.md 4): the home node starts it when the user asks (routes.ts `startTidy`), with a permit for that
      // page; a batch's next file when the run before it ends.
      tidy: {
        instructions: (world) => tidyInstructions(world, userLocale(world)), tools: tools.tidy, web: "given",
        // Never a tidying of its own on the clock: only the next file of a batch the user started, if the moment the
        // run before it ended was missed (batch.ts; the module's own start takes it at once).
        due: (world) => { const { library, id } = ready(world); return nextBatchRun(world, library, id, userLocale(world)); },
      },
      // A conversation about some pages saved as a page of the user's (notes-study.md 5.3): started only when the
      // user presses save (routes.ts), with a permit for that conversation.
      connect: {
        instructions: (world) => connectInstructions(userLocale(world)), tools: tools.connect,
      },
    },
    // Another app's changes to the folder are read a moment after they happen.
    start: (host) => {
      const stopWatching = watchLibrary({
        root: () => ready(host.world).library.root,
        indexChanged: (ids) => orElse("notes: index changed files", () => tryIndexFiles(host.world, ready(host.world).library, ids) !== null, false, host.log),
        sync: host.sync,
        log: host.log,
      });
      // A batch takes its next file the moment the run before it ends (or the batch is started or taken up again),
      // not on the clock's next tick (batch.ts).
      let soon: NodeJS.Timeout | undefined;
      // Bound to the module's own context, here: the events that call for it are heard inside a run's commit, and a
      // timer set there would carry that run along, so the next file's page would be made as the run that just ended.
      const pump = AsyncResource.bind(() => {
        soon = undefined;
        try {
          const { library, id } = ready(host.world);
          const run = nextBatchRun(host.world, library, id, userLocale(host.world));
          if (run) host.startJob("tidy", run);
        } catch (error) { host.log(`notes: batch: ${(error as Error).message}`); }
      });
      const stopHearing = host.onEvents((kinds) => {
        if (soon || ![...kinds].some((kind) => kind.startsWith("run.") || kind === "note.batch_started" || kind.startsWith("note.tid"))) return;
        soon = setTimeout(pump, 0);
      });
      return () => { clearTimeout(soon); stopHearing(); stopWatching(); };
    },
    sync: {
      // The watcher on the home node asks for a pass as soon as a file changes; this is the safety net for folders
      // a sync service writes into without the watcher noticing.
      everyMs: 5 * 60_000,
      onEvents: ["note.library_set"],
      run: async (world, _services, signal) => {
        const { library, id } = ready(world);
        const active = () => !signal.aborted && world.db.isOpen && open(world).id === id;
        try {
          if (!await syncLibrary(world, library, id, signal)) return;
          // The words of the files put in pages: a while each pass, the newest first (material.ts).
          await readMaterials(world, library, id, options.readPdf, { active }).catch(logFailure("notes: read the files put in pages"));
          if (!active()) return;
          library.pruneVersions();
          pruneHistory(world);
          setLibraryError(world, null);
        } catch (error) {
          if (active()) setLibraryError(world, error instanceof LibraryError ? error.code : "unreadable");
        }
      },
    },
  };
}
