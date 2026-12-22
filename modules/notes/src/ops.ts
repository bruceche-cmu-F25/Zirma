/** The notes' ops and queries: what a device asks the notes to do (each kept in the event log with its input) and
 * to read (nothing kept). Saving a page's text is neither: autosave would copy the user's notes into the event log,
 * so it is `savePage`, which the home node serves at POST /api/notes/save (routes.ts). When a library rule refuses
 * an op, its answer says why (`refusing`). */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { defineOp, defineQuery, Type, userLocale, type World, type ZirmaModule } from "@zirma/module-kit";
import { applyEdit, applyProposedEdits, createPage, discardPage, movePage, orderPages, setIcon, setLibrary, trashPage } from "./domain.ts";
import { pageDetail } from "./page-index.ts";
import { searchPages } from "./search.ts";
import { appliedEntries, deletedPages, flipHistory, listHistory } from "./history.ts";
import { Library, LibraryError } from "./library.ts";
import { PAGE_ICONS, PAGE_ORDERS } from "./types.ts";
import { adoptPage, decideSuggestion, keptDetail, memoryStates, openSuggestions, rejectLine, returnPage } from "./layer.ts";
import { askCompile, setCompile } from "./compile.ts";
import { applyHeld, closeTidy, tidyHeld, tidyOriginal, undoTidy } from "./tidy.ts";
import { forgetOldRules, oldRules } from "./guide.ts";
import { findMaterial, materialPage, tableRow } from "./material.ts";
import { closeBatch, resumeBatch, retryItem, stopBatch, undoBatch } from "./batch.ts";
import { setStarters, STARTER_CHARS, starters, STARTERS_MAX } from "./starters.ts";
import { closeConnect } from "./connect.ts";
import { appendToPage, type PutAnswer, putIntoPage } from "./put.ts";
import { BRING_INPUT, bringToPage } from "./offer.ts";
import { usedIn } from "./refs.ts";
import { setLevelOrder } from "./level-orders.ts";
import { aboutWhenLocale, type NotesContext, refusing } from "./context.ts";

const SAY = {
  zh: { untitled: "无标题" },
  en: { untitled: "Untitled" },
};
const say = (world: World) => SAY[userLocale(world)];

const IconName = Type.Union([...PAGE_ICONS.map((name) => Type.Literal(name)), Type.Null()]);
const PageId = Type.String({ minLength: 1, maxLength: 1000 });

/** Lines brought to a page, as the step's answer: an answer with an error fails the yes (module-kit applyStep). */
function brought(answer: PutAnswer): PutAnswer | { error: string; code: string } {
  return answer.ok ? answer : { error: `Not brought: ${answer.reason}`, code: answer.reason };
}

export function notesOps(context: NotesContext): Required<Pick<ZirmaModule, "ops" | "queries">> {
  const { options, ready } = context;
  return {
    ops: [
      defineOp({
        // The line under a conversation saved as a page is put away (notes-study.md 5.3).
        name: "note.connect_close",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => closeConnect(world, input.id),
      }),
      defineOp({
        name: "note.create",
        // `body`: what the page starts with (a link kept as a note from Links, links-notes.md §3).
        input: Type.Object({ parent: Type.Optional(Type.Union([PageId, Type.Null()])), title: Type.Optional(Type.String({ maxLength: 200 })), body: Type.Optional(Type.String({ maxLength: 20_000 })) }),
        run: (world, input) => {
          const { library } = ready(world);
          return refusing(() => createPage(world, library, { parent: input.parent ?? null, title: input.title?.trim() || say(world).untitled, ...(input.body ? { body: input.body } : {}) }));
        },
      }),
      defineOp({
        // Renaming and moving are one thing: a page gets a new path. Links that would lose it follow.
        name: "note.move",
        uniqueBy: (input) => input.id.toLowerCase(),
        input: Type.Object({ id: PageId, title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })), parent: Type.Optional(Type.Union([PageId, Type.Null()])) }),
        run: (world, input) => refusing(() => {
          const moved = movePage(world, ready(world).library, input);
          if (moved.id !== input.id) options.onMoved?.(world, input.id, moved.id);
          return moved;
        }),
      }),
      defineOp({
        // The user's pages under one parent, in the order they were dragged into. Only the order: no file changes.
        name: "note.order",
        input: Type.Object({ parent: Type.Union([PageId, Type.Null()]), ids: Type.Array(PageId, { maxItems: 2000 }) }),
        run: (world, input) => refusing(() => { ready(world); return orderPages(world, input); }),
      }),
      defineOp({
        // How the pages of one level are ordered on one device (notes-seams.md §3.5): the top (""), Zirma's pages at
        // the top, the pages under a page (its id), or every level ("*"). Only the order: no file changes.
        name: "note.sort",
        input: Type.Object({
          device: Type.String({ pattern: "^[A-Za-z0-9._:-]{1,40}$" }),
          level: Type.String({ maxLength: 1000 }),
          order: Type.Union(PAGE_ORDERS.map((order) => Type.Literal(order))),
        }),
        run: (world, input) => refusing(() => { ready(world); return setLevelOrder(world, input); }),
      }),
      defineOp({
        // 「放进这一页」 under an answer (notes-agent.md §3.4): the answer's words into the page open, after the block
        // the cursor was in, else under the heading the question named, else at the end. Zirma's words from that
        // answer, so marked as its (put.ts).
        name: "note.put",
        input: Type.Object({
          id: PageId,
          text: Type.String({ minLength: 1, maxLength: 200_000 }),
          after: Type.Optional(Type.Union([Type.String({ maxLength: 64 }), Type.Null()])),
          near: Type.Optional(Type.String({ maxLength: 8000 })),
          from: Type.Object({ conversation: Type.String({ minLength: 1, maxLength: 64 }), run: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })) }),
        }),
        run: (world, input) => putIntoPage(world, ready(world).library, { page: input.id, text: input.text, how: "append", after: input.after ?? null, near: input.near ?? null, from: input.from }),
      }),
      defineOp({
        // 「放进笔记」 on a conversation in the Chats page (notes-links-chats.md §4): its card's line at the end of the
        // page chosen, as the user's own (put.ts).
        name: "note.append",
        input: Type.Object({ id: PageId, text: Type.String({ minLength: 1, maxLength: 2000 }) }),
        run: (world, input) => appendToPage(world, ready(world).library, { page: input.id, text: input.text }),
      }),
      defineOp({
        // One thing Zirma found, ticked on the 「Zirma 找来的」 card and said yes to (notes-links-chats.md §5, offer.ts):
        // its line after the cursor's block, else after the line brought before it, else at the end. Zirma's, marked,
        // and under the step's mark, so the page can take it back. The lines one yes brings to a page are one write of
        // it (`together`, `bringToPage`): one that cannot go in fails the yes as a whole, and then the file is as it was.
        name: "note.bring",
        input: BRING_INPUT,
        together: {
          key: (input) => input.id,
          run: (world, lines) => brought(bringToPage(world, ready(world).library, { page: lines[0].id, lines })),
        },
        run: (world, input) => brought(bringToPage(world, ready(world).library, { page: input.id, lines: [input] })),
      }),
      defineOp({
        name: "note.delete",
        input: Type.Object({ id: PageId }),
        run: (world, input) => refusing(() => trashPage(world, ready(world).library, input.id)),
      }),
      defineOp({
        // A page made here and left as it was made is not kept (discardPage).
        name: "note.discard",
        input: Type.Object({ id: PageId }),
        run: (world, input) => refusing(() => discardPage(world, ready(world).library, input.id)),
      }),
      defineOp({
        name: "note.icon",
        input: Type.Object({ id: PageId, icon: IconName }),
        run: (world, input) => {
          const { library, id } = ready(world);
          return refusing(() => setIcon(world, library, id, input));
        },
      }),
      defineOp({
        name: "note.undo",
        input: Type.Object({ entry: Type.String({ minLength: 1, maxLength: 64 }), redo: Type.Optional(Type.Boolean()) }),
        run: (world, input) => refusing(() => {
          const entry = world.db.prepare("SELECT kind, extra FROM note_history WHERE id = ?").get(input.entry);
          const answer = flipHistory(world, ready(world).library, input.entry, !!input.redo);
          // A rename taken back (or done again) moves the page: its todos follow it too.
          if (answer.ok && entry?.kind === "rename") {
            const { from, to } = JSON.parse(entry.extra as string) as { from: string; to: string };
            if (input.redo) options.onMoved?.(world, from, to); else options.onMoved?.(world, to, from);
          }
          return answer;
        }),
      }),
      defineOp({
        // Where the notes are kept: a folder on this machine. The old one is left as it is.
        name: "note.library",
        input: Type.Object({ root: Type.String({ minLength: 1, maxLength: 1000 }) }),
        run: (world, input) => {
          const root = input.root.startsWith("~/") ? join(homedir(), input.root.slice(2)) : input.root;
          return refusing(() => {
            const row = setLibrary(world, root);
            const library = new Library(row.root);
            library.ensure();
            aboutWhenLocale(world, library);
            return { id: row.library, root: row.root };
          });
        },
      }),
      defineOp({
        // "Not this; remove this line" on a page of Zirma's.
        name: "note.reject",
        input: Type.Object({ id: PageId, index: Type.Integer({ minimum: 0, maximum: 100_000 }), words: Type.String({ maxLength: 20_000 }) }),
        run: (world, input) => refusing(() => rejectLine(world, ready(world).library, input.id, input.index, input.words)),
      }),
      defineOp({
        // "Make it mine": a page of Zirma's becomes the user's.
        name: "note.adopt",
        input: Type.Object({ id: PageId }),
        run: (world, input) => refusing(() => adoptPage(world, ready(world).library, input.id)),
      }),
      defineOp({
        // A page of Zirma's changed outside Zirma, given back to Zirma.
        name: "note.return",
        input: Type.Object({ id: PageId }),
        run: (world, input) => refusing(() => returnPage(world, ready(world).library, input.id)),
      }),
      defineOp({
        // The user's yes or no to one of Zirma's suggestions.
        name: "note.suggestion",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }), accept: Type.Boolean() }),
        run: (world, input) => refusing(() => {
          const page = world.db.prepare("SELECT page, kind FROM note_suggestions WHERE id = ?").get(input.id);
          const { library, id } = ready(world);
          const answer = decideSuggestion(world, library, id, input.id, input.accept, userLocale(world));
          if (answer.ok && page?.kind === "move" && answer.id !== page.page) options.onMoved?.(world, page.page as string, answer.id);
          return answer;
        }),
      }),
      defineOp({
        // Whether Zirma keeps the page about the user from the notes, and the weekly pass's time; or a pass now.
        name: "note.compile",
        input: Type.Object({
          enabled: Type.Optional(Type.Boolean()),
          time: Type.Optional(Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" })),
          now: Type.Optional(Type.Boolean()),
        }),
        run: (world, input) => {
          const state = setCompile(world, { enabled: input.enabled, time: input.time });
          if (input.now) askCompile(world);
          return { enabled: state.enabled, time: state.time };
        },
      }),
      defineOp({
        // A batch of files put on a page (notes-study.md 4): stop (the file being worked on is let go; its run is the
        // device's to cancel, with the id answered here), go on, take it all back, put its line away.
        name: "note.batch_stop",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => stopBatch(world, input.id),
      }),
      defineOp({
        name: "note.batch_go",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => resumeBatch(world, input.id),
      }),
      defineOp({
        // One file of a batch that failed, tried again (notes-study.md 4.3).
        name: "note.batch_retry",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }), index: Type.Integer({ minimum: 0, maximum: 1000 }) }),
        run: (world, input) => retryItem(world, input.id, input.index),
      }),
      defineOp({
        name: "note.batch_undo",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => undoBatch(world, ready(world).library, input.id, (from, to) => options.onMoved?.(world, from, to)),
      }),
      defineOp({
        name: "note.batch_close",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => { closeBatch(world, input.id); return { ok: true }; },
      }),
      defineOp({
        // Files dropped for a batch and then not used (the list was cancelled, or they were left unticked): into the
        // trash, where they can be taken back by hand. Only files, never pages.
        name: "note.files_trash",
        input: Type.Object({ paths: Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { maxItems: 60 }) }),
        run: (world, input) => {
          const { library } = ready(world);
          let trashed = 0;
          for (const path of input.paths) {
            try {
              library.trashFile(path);
              trashed++;
            } catch (error) {
              // Not there, or a page and not a file: nothing to put away. Anything else is a real failure.
              if (!(error instanceof LibraryError && (error.code === "not_found" || error.code === "bad_name"))) throw error;
            }
          }
          return { ok: true, trashed };
        },
      }),
      defineOp({
        // The user is done with the line a tidying left at the top of its page (×, or they left the page).
        name: "note.tidy_close",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => closeTidy(world, input.id),
      }),
      defineOp({
        // Yes to a tidied version that was held back because the user had changed the page meanwhile.
        name: "note.tidy_apply",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => refusing(() => applyHeld(world, ready(world).library, input.id, (from, to) => options.onMoved?.(world, from, to))),
      }),
      defineOp({
        // Takes a tidying back: the page's words, and the name it was given.
        name: "note.tidy_undo",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => refusing(() => undoTidy(world, ready(world).library, input.id, (from, to) => options.onMoved?.(world, from, to))),
      }),
      defineOp({
        // The notes' writing settings (writing-style.md v0.4): the ways to start a page, and the words a user wrote
        // before v0.4 on how to tidy or explain, which can only be removed now (null), never written.
        name: "note.rules",
        input: Type.Object({
          tidy: Type.Optional(Type.Null()),
          explain: Type.Optional(Type.Null()),
          // The ways to start a page offered on an empty page and above the input (starters.ts). Null: the sample.
          starters: Type.Optional(Type.Union([Type.Array(Type.String({ maxLength: STARTER_CHARS * 4 }), { maxItems: STARTERS_MAX * 4 }), Type.Null()])),
        }),
        run: (world, input) => {
          if (input.tidy === null) forgetOldRules(world, "keep");
          if (input.explain === null) forgetOldRules(world, "explain");
          if (input.starters !== undefined) setStarters(world, input.starters, userLocale(world));
          return { old: oldRules(world), starters: starters(world, userLocale(world)) };
        },
      }),
      defineOp({
        // Applies a proposed change (note_edit), once the user said yes. The changes of one yes to a page are one write
        // of it (`together`); a yes may change several pages, and then they all go in or none does.
        name: "note.edit",
        input: Type.Object({ id: PageId, find: Type.String({ minLength: 1, maxLength: 20_000 }), replace: Type.String({ maxLength: 20_000 }), mark: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })) }),
        together: {
          key: (input) => input.id,
          run: (world, edits) => applyProposedEdits(world, ready(world).library, edits),
        },
        run: (world, input) => {
          const { library, id } = ready(world);
          return refusing(() => {
            const result = applyEdit(world, library, id, input);
            // An answer with an error fails the step of a proposal (module-kit applyStep).
            if (!result.ok) return { error: result.reason === "stale" ? "The page changed where this edit was to go" : `Not saved: ${result.reason}`, code: result.reason };
            return result;
          });
        },
      }),
    ],
    queries: [
      defineQuery({
        name: "note.page",
        input: Type.Object({ id: PageId }),
        run: (world, input) => {
          const { library, id } = ready(world);
          return refusing(() => {
            const detail = pageDetail(world, library, id, input.id);
            return {
              ...detail,
              kept: detail.zirma && detail.file ? keptDetail(world, detail.id, detail.text, detail.fp) : null,
              suggestions: openSuggestions(world, library, detail.id),
            };
          });
        },
      }),
      defineQuery({
        // The pages each address is used in: a web address, or a conversation's (zirma://chat/<id>), for the line
        // 「用在：…」 on the Links and Chats pages (notes-links-chats.md §6). By the address as it was asked.
        name: "note.used",
        input: Type.Object({ addresses: Type.Array(Type.String({ minLength: 1, maxLength: 2000 }), { minItems: 1, maxItems: 200 }) }),
        run: (world, input) => { ready(world); return usedIn(world, input.addresses); },
      }),
      defineQuery({
        name: "note.search",
        input: Type.Object({ q: Type.String({ maxLength: 200 }), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })) }),
        run: (world, input) => searchPages(world, input.q, { limit: input.limit ?? 20 }),
      }),
      defineQuery({
        // The pages that can be put back from the trash (DeletedPage).
        name: "note.deleted",
        input: Type.Object({}),
        run: (world) => deletedPages(world, ready(world).library),
      }),
      defineQuery({
        name: "note.history",
        input: Type.Object({ id: PageId }),
        run: (world, input) => listHistory(world, input.id),
      }),
      defineQuery({
        // A file a page links or embeds (`![[第20讲 课件.pdf]]`), as Obsidian finds it from that page: its path in the
        // library, and whether its words were read (notes-study.md 3). `unread`: there, not read yet.
        name: "note.file",
        input: Type.Object({ name: Type.String({ minLength: 1, maxLength: 1000 }), from: Type.Optional(Type.String({ maxLength: 1000 })) }),
        run: (world, input) => {
          const { library, id } = ready(world);
          let found: string | null = null;
          try { found = library.findFile(input.name.replace(/[#|].*$/, ""), input.from ?? null); } catch { found = null; }
          if (!found || !/\.(pdf|txt|csv)$/i.test(found)) return { error: "No such file in the notes", code: "not_found" };
          const path = relative(realpathSync(library.root), realpathSync(found)).split(sep).join("/");
          return findMaterial(world, id, path) ?? { path, kind: /\.pdf$/i.test(path) ? "pdf" : /\.csv$/i.test(path) ? "table" : "text", state: "unread", pages: 0 };
        },
      }),
      defineQuery({
        // The words of one page of a file, for the card a page's `p.N` opens.
        name: "note.file_page",
        // A table's row by `row`; its overview when neither is given.
        input: Type.Object({ path: Type.String({ minLength: 1, maxLength: 1000 }), page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })), row: Type.Optional(Type.Integer({ minimum: 1, maximum: 10_000_000 })) }),
        run: (world, input) => {
          const { library, id } = ready(world);
          const file = findMaterial(world, id, input.path);
          if (!file) return { error: "No such file in the notes", code: "not_found" };
          const text = file.kind === "table" && input.row ? tableRow(library, file.path, input.row) : materialPage(world, id, file.path, file.kind === "pdf" ? input.page ?? 1 : 1);
          return { path: file.path, kind: file.kind, pages: file.pages, state: file.state, text };
        },
      }),
      defineQuery({
        // A page as it was before it was tidied, by that change in its history.
        name: "note.original",
        input: Type.Object({ entry: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => tidyOriginal(world, input.entry) ?? { error: "The page as it was is no longer kept", code: "not_found" },
      }),
      defineQuery({
        // A tidied version that waits for the user's yes.
        name: "note.held",
        input: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }),
        run: (world, input) => tidyHeld(world, input.id) ?? { error: "Nothing is waiting", code: "not_found" },
      }),
      defineQuery({
        name: "note.rules",
        input: Type.Object({}),
        run: (world) => ({ old: oldRules(world), starters: starters(world, userLocale(world)) }),
      }),
      defineQuery({
        // How the lines under a reply stand now ("Noted … Undo", "Note this? Yes / No").
        name: "note.memory",
        input: Type.Object({
          entries: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 200 })),
          suggestions: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 200 })),
        }),
        run: (world, input) => memoryStates(world, input),
      }),
      defineQuery({
        // The history entries changes said yes to went into, by their marks: what the page offers to take back.
        name: "note.applied",
        input: Type.Object({ marks: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 50 }) }),
        run: (world, input) => appliedEntries(world, input.marks),
      }),
    ],
  };
}
