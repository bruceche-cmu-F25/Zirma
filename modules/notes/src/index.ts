/** The notes module (docs/design/notes.md, docs/design/notes-two-layers.md): a folder of Markdown pages is the truth.
 * Here the module is put together from its parts: the ops and queries a device uses (ops.ts), the model's tools and
 * what a run is told about them (tools.ts), the work in the background (jobs.ts), the routes (routes.ts), and the
 * snapshot devices draw from; what they share is context.ts. The rules themselves are domain.ts and the files it
 * names. */
import { acceptLanguage, ASSISTANT_ACTOR, defineModule, isRunUnfinished, orElse, userLocale, type World, type ZirmaModule } from "@zirma/module-kit";
import { MIGRATIONS, ORDER_MIGRATIONS } from "./domain.ts";
import { CREATED_MIGRATIONS, INDEX_MIGRATIONS, listPages, MATERIALS_MIGRATIONS } from "./page-index.ts";
import { deletedPages } from "./history.ts";
import { setTaskChecked, taskChanges } from "./tasks.ts";
import type { NotesSnapshot } from "./types.ts";
import { diffNotes } from "./snapshot-patch.ts";
import { LAYER_MIGRATIONS } from "./layer-store.ts";
import { openSuggestions } from "./layer.ts";
import { compileState } from "./compile.ts";
import { everTidied, TIDY_MIGRATIONS, TIDY_TICKET_MIGRATIONS, tidyStates } from "./tidy.ts";
import { keepWebPage, MATERIAL_MIGRATIONS, readMaterialNow } from "./material.ts";
import { BATCH_MIGRATIONS, batchStates } from "./batch.ts";
import { starters, STARTERS_MIGRATIONS } from "./starters.ts";
import { CONNECT_INTO_MIGRATIONS, CONNECT_MIGRATIONS, CONNECT_TICKET_MIGRATIONS, connectStates } from "./connect.ts";
import { notesRoutes } from "./routes.ts";
import { notesPages, type NotesPages } from "./pages-api.ts";
import { MARK_MIGRATIONS } from "./marks.ts";
import { CARD_MIGRATIONS, cardFile, lookUpCard } from "./cards.ts";
import { PLAYER_HOSTS, videoOf } from "./media.ts";
import { REFS_MIGRATIONS } from "./refs.ts";
import { LEVEL_ORDER_MIGRATIONS, levelOrders } from "./level-orders.ts";
import { NOTE_MODULE } from "./follow.ts";
import { notesContext, type NotesOptions } from "./context.ts";
import { notesOps } from "./ops.ts";
import { notesTools } from "./tools.ts";
import { notesJobs } from "./jobs.ts";

export * from "./types.ts";
export { createPage, savePage, type SaveAnswer } from "./domain.ts";
export { indexLibrary, indexOne, listPages } from "./page-index.ts";
export { listHistory, recordEdit, type UndoAnswer } from "./history.ts";
export { taskChanges } from "./tasks.ts";
export type { NotesPages, Writer } from "./pages-api.ts";
export { Library, LibraryError, safeName, ZIRMA_DIR } from "./library.ts";
export { aboutId, openSuggestions, rememberSaid } from "./layer.ts";
export { setCompile } from "./compile.ts";
export { readKept } from "./kept-format.ts";
export { startTidy } from "./routes.ts";
export { startBatch, nextBatchRun, stopBatch, resumeBatch, retryItem, undoBatch, batchStates } from "./batch.ts";
export { readMaterialNow, type ReadPdf } from "./material.ts";
export { missingOwn, isFileLine, unsourcedLines } from "./merge.ts";
export { askConnect, connectStarted, connectStates, type ConnectAsk } from "./connect.ts";

export { tidyStates } from "./tidy.ts";
export { oldRules } from "./guide.ts";
export type { NotesOptions } from "./context.ts";
export { ABOUT_MAX, aboutForRun } from "./tools.ts";

/** The to-dos in the notes' pages, as the notes offer them to whoever keeps a list of them (the todo list's bridge):
 * told when the user ticks or unticks some in the editor, and able to tick one by its ref. */
export interface NoteTasks {
  onTicked(listener: (world: World, page: string, changes: ReadonlyArray<{ ref: string; checked: boolean }>) => void): () => void;
  setChecked(world: World, ref: string, checked: boolean): boolean;
}

export function createNotesModule(options: NotesOptions): ZirmaModule & NotesPages & {
  /** A page was saved from the editor (the save's own address tells the module, with the text before and after:
   * neither is recorded). What follows from a save inside the notes or beside them hangs on this. */
  saved(world: World, page: string, before: string, after: string): void;
  tasks: NoteTasks;
} {
  const ticked = new Set<Parameters<NoteTasks["onTicked"]>[0]>();
  const context = notesContext(options);
  const { open, ready } = context;
  const tools = notesTools(context);

  const snapshot = (world: World): NotesSnapshot => {
    const { row, library } = open(world);
    const state = compileState(world);
    const running = !!state.run && isRunUnfinished(world, state.run);
    // Zirma's last change to one of its pages, which the page tells once. Not the empty page about the user it puts
    // there when the notes are first opened: that is setting up, done as the page is looked at.
    const last = world.db.prepare(`SELECT id, page, at FROM note_history WHERE actor = ? AND page LIKE 'zirma\\_notes/%' ESCAPE '\\' AND undone = 0
      AND NOT (kind = 'create' AND coalesce(json_extract(extra, '$.setup'), 0)) ORDER BY at DESC, rowid DESC LIMIT 1`).get(ASSISTANT_ACTOR);
    const suggestions: NotesSnapshot["suggestions"] = orElse("notes: suggestions for the snapshot",
      () => openSuggestions(world, library).map((one) => ({ id: one.id, page: one.page })), []);
    return {
      library: { id: row.library, root: row.root, error: row.error },
      pages: listPages(world),
      suggestions,
      kept: last ? { page: last.page as string, entry: last.id as string, at: last.at as string } : null,
      compile: { enabled: state.enabled, time: state.time, running },
      tidy: tidyStates(world),
      batches: batchStates(world),
      connects: connectStates(world),
      tidied: everTidied(world),
      deleted: deletedPages(world, library).length,
      starters: starters(world, userLocale(world)).list,
      orders: levelOrders(world),
    };
  };

  const libraryOf = (world: World) => { const { library, id } = ready(world); return { library, id }; };
  /** A page was saved from the editor: the to-dos ticked or unticked by it are told to whoever listens. */
  const saved = (world: World, page: string, before: string, after: string) => {
    if (!ticked.size) return;
    const changes = taskChanges(ready(world).id, page, before, after);
    if (changes.length) for (const listener of ticked) listener(world, page, changes);
  };

  const module = defineModule({
    id: NOTE_MODULE,
    title: "Notes",
    migrations: [...MIGRATIONS, ...LAYER_MIGRATIONS, ...ORDER_MIGRATIONS, ...TIDY_MIGRATIONS, ...MATERIAL_MIGRATIONS, ...BATCH_MIGRATIONS, ...CONNECT_MIGRATIONS, ...INDEX_MIGRATIONS, ...CREATED_MIGRATIONS, ...MARK_MIGRATIONS, ...CONNECT_INTO_MIGRATIONS, ...STARTERS_MIGRATIONS, ...CARD_MIGRATIONS, ...MATERIALS_MIGRATIONS, ...REFS_MIGRATIONS, ...LEVEL_ORDER_MIGRATIONS, ...CONNECT_TICKET_MIGRATIONS, ...TIDY_TICKET_MIGRATIONS],
    views: [{ id: "list", title: "Notes" }],
    ...notesOps(context),
    tools: tools.chat,
    guidance: tools.guidance,
    session: tools.session,
    ...notesJobs(context, tools),
    routes: notesRoutes({
      library: libraryOf, saved,
      readFile: (world, path) => { const { library, id } = ready(world); return readMaterialNow(world, library, id, path, options.readPdf); },
      keepWeb: async (world, input) => {
        if (!options.readWeb) return { ok: false, reason: "unreadable" };
        const { library, id } = ready(world);
        return keepWebPage(world, library, id, { ...input, locale: userLocale(world) }, options.readWeb);
      },
      // A video's cover is its card's picture; another page's card is its site's icon and its title.
      card: (world, url, webOn) => lookUpCard(world, url, options.readCard, { webOn, cover: videoOf(url) !== null, language: acceptLanguage(userLocale(world)) }),
    }),
    // A card's icon and cover, kept when its address was looked up.
    file: cardFile,
    // A video in a page plays in its site's own player, loaded when the user presses play.
    frames: PLAYER_HOSTS,
    snapshot,
    snapshotPatch: (before, after) => diffNotes(before as NotesSnapshot, after as NotesSnapshot),
    // Whether its passes are running is the runs' to say.
    snapshotAfter: ["run.", "job."],
    // A finished tidying's line and a batch's go after an hour (tidy.ts, batch.ts).
    snapshotReadsClock: true,
  });
  return Object.assign(module, {
    ...notesPages(libraryOf),
    saved,
    tasks: {
      onTicked(listener) { ticked.add(listener); return () => { ticked.delete(listener); }; },
      setChecked(world, ref, checked) { const { library, id } = ready(world); return setTaskChecked(world, library, id, ref, checked); },
    } satisfies NoteTasks,
  });
}
