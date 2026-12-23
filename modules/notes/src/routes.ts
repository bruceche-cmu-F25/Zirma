/** The notes' own addresses on the home node (notes.md 4.11, research 3.4): the one that saves a page's text (not an
 * operation: operations keep their input, and autosave would copy the user's notes into the event log), and those
 * for the files in the library. Declared as the module's `routes`; the home node decides who may reach each and
 * reads the body (module-kit `ModuleRoute`).
 */
import { execFile } from "node:child_process";
import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { defineRoute, localDate, logFailure, recordDomainEvent, Refused, type RefusalCode, Type, userLocale, type JobRun, type ModuleRoute, type World } from "@zirma/module-kit";
import { createPage, type SaveAnswer, savePage } from "./domain.ts";
import { type JotAnswer, jotOnPage } from "./jot.ts";
import type { Library } from "./library.ts";
import { refusing } from "./context.ts";
import { askTidy, onlyAddress, tidyStarted } from "./tidy.ts";
import type { NoteCard, TidyStart } from "./types.ts";
import type { NoteFile } from "./material.ts";
import { BATCH_MAX, nextBatchRun, type StartBatch, startBatch } from "./batch.ts";
import { askConnect, connectStarted, retryConnect, type ConnectAsk } from "./connect.ts";
import { mediaType } from "./media.ts";

/** Pages larger than this are not saved through the editor. */
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
/** A file put in a page. */
const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** What the routes need of the module they belong to. */
export interface NotesRoutesOptions {
  library(world: World): { library: Library; id: string };
  /** A page was saved from the editor: what it said before, and now (the to-dos ticked in between are told on). */
  saved(world: World, page: string, before: string, after: string): void;
  /** A file in the library (its path there) read now unless it was already read as it is; null when there is no
   * such file to read (material.ts `readMaterialNow`). */
  readFile(world: World, path: string): Promise<NoteFile | null>;
  /** A web page kept in the notes as a text file (notes-study.md 4.5). */
  keepWeb(world: World, input: { url: string; page: string | null }): Promise<{ ok: true; name: string; path: string; title: string; file: NoteFile } | { ok: false; reason: "unreadable" | "empty" }>;
  /** What a web address in a page is shown with (cards.ts `lookUpCard`): kept, or read now when the web is on. Null
   * for what is not a web address. */
  card(world: World, url: string, webOn: boolean): Promise<NoteCard | null>;
}

/** Devices learn of a change through an event (they read the state again when one comes). Autosave writes every
 * second or so: a page's saves are told at most every two seconds, and the last of a burst is always told, so an
 * open page on another device takes it in. The event carries the page's path only, never its words. */
const ANNOUNCE_MS = 2000;
/** Per world (a test opens several in one process), and only pages told within the last window. */
const announcers = new WeakMap<World, Map<string, { at: number; timer?: NodeJS.Timeout }>>();
function announce(world: World, page: string): void {
  let announced = announcers.get(world);
  if (!announced) announcers.set(world, announced = new Map());
  for (const [name, entry] of announced) if (!entry.timer && Date.now() - entry.at >= ANNOUNCE_MS) announced.delete(name);
  const tell = () => {
    announced.set(page, { at: Date.now() });
    try { world.tx(() => recordDomainEvent(world, { kind: "note.saved", subject: `note:${page}`, actor: "user", payload: { page } })); } catch { /* the world is closing */ }
  };
  const last = announced.get(page);
  if (!last || Date.now() - last.at >= ANNOUNCE_MS) { tell(); return; }
  if (last.timer) return;
  last.timer = setTimeout(tell, ANNOUNCE_MS - (Date.now() - last.at));
  last.timer.unref();
}

/** Enough of a file's start to tell what it is (a picture, a PDF) without reading the rest. */
function firstBytes(file: string): Uint8Array {
  const bytes = Buffer.alloc(4096);
  const handle = openSync(file, "r");
  try { return bytes.subarray(0, readSync(handle, bytes, 0, bytes.length, 0)); } finally { closeSync(handle); }
}

/** A page id from the address, or null for none. */
function pageParam(query: URLSearchParams): string | null {
  const page = query.get("page") ?? query.get("from");
  return page && page.length <= 1000 ? page : null;
}

/** Starts tidying one page the user pasted into (docs/design/notes-zirma.md 2.2, 3). This is the only place a
 * tidying starts: the permit is made for the page as it is now (tidy.ts), and the run started here, as the notes'
 * `tidy` job, is the one run that permit lets write the page. `library` and `fp` are what the device was looking at:
 * another library, or a page that is no longer that version, is refused, so what goes to the model is what the user
 * saw when they pressed. */
export function startTidy(world: World, notes: { library: Library; id: string }, input: { library: string; id: string; fp: string; material?: NoteFile | null; pasted?: string },
  host: { webOn: boolean; startJob(job: string, run: JobRun): string }): TidyStart {
  const { library, id } = notes;
  if (input.library !== id) return { ok: false, reason: "library" };
  // A page that is only an address is read from the web: with the web switched off there is nothing to tidy, and
  // the page stays the link it is.
  const read = library.read(input.id);
  if (read && onlyAddress(read.text) && !host.webOn) return { ok: false, reason: "web_off" };
  const locale = userLocale(world);
  // Merging a file into the page (notes-study.md 3): it must have words to merge. A scan, a file too big or one that
  // would not open is said, not sent.
  if (input.material === null) return { ok: false, reason: "gone" };
  if (input.material && input.material.state !== "read") return { ok: false, reason: "unreadable" };
  const asked = askTidy(world, library, {
    page: input.id, fp: input.fp, ...(input.material ? { material: input.material } : {}), ...(input.pasted !== undefined ? { pasted: input.pasted } : {}),
  }, locale);
  if (!asked.ok) return asked;
  host.startJob("tidy", {
    requestId: `note-tidy:${asked.id}`, goal: asked.goal, title: locale === "zh" ? `整理：${asked.title}` : `Tidying: ${asked.title}`,
    // If the run cannot start, nothing of the permit is kept.
    subject: asked.permit.page, started: (_run, ticket) => tidyStarted(world, asked, ticket),
  });
  return { ok: true, id: asked.id };
}

type NotDone<T> = Exclude<T, { ok: true }> extends { reason: infer Reason } ? Reason : never;
/** The notes' own reasons for not doing what an address asked (their answers' `reason`). */
type RouteNo = NotDone<SaveAnswer | JotAnswer | TidyStart | StartBatch | ConnectAsk> | "not_failed" | "web_off" | "unreadable" | "empty";
/** Each of them, as the reason every module shares (refusals.md §3.1): the notes moved to another library, the page
 * changed since, is Zirma's or is gone, there was nothing to work on or too much, the web is off, a file could not be
 * read or is still being read, the conversation or the page above is not there, a save asked again had not failed. */
const ROUTE_REFUSAL: Record<RouteNo, RefusalCode> = {
  library: "state", changed: "changed", zirma: "no_permission", gone: "missing", empty: "invalid", bad_name: "invalid",
  web_off: "state", unreadable: "invalid", unread: "busy", too_many: "invalid",
  conversation: "missing", pages: "invalid", parent: "missing", title: "invalid", into: "invalid", not_failed: "state",
};
/** An address's no, thrown: by the shared reason, with the notes' own in `detail.reason` for the page that says them
 * apart, and whatever else the answer carried (a save's `current`: the file as it is now, to merge with). */
function no(reason: RouteNo, rest: Record<string, unknown> = {}): Refused {
  return new Refused(ROUTE_REFUSAL[reason], `Not done: ${reason}`, { reason, ...rest });
}
/** What an address answers when it is done; why not is thrown (`no`). */
function done<T extends { ok: boolean }>(answer: T): { status: 200; json: T } {
  if (answer.ok) return { status: 200, json: answer };
  const { ok: _ok, reason, ...rest } = answer as unknown as { ok: false; reason: RouteNo } & Record<string, unknown>;
  throw no(reason, rest);
}

/** A save asked for: its run started now, as the notes' `connect` job, the save kept with the run's ticket. If the run
 * cannot start, nothing of the save is kept. */
function startConnect(world: World, asked: ConnectAsk | { ok: false; reason: "not_failed" }, locale: "zh" | "en", startJob: (job: string, run: JobRun) => string) {
  if (!asked.ok) throw no(asked.reason);
  startJob("connect", {
    requestId: `note-connect:${asked.id}`, goal: asked.goal, title: locale === "zh" ? `存成一页：${asked.title}` : `Saving as a page: ${asked.title}`,
    subject: asked.id,
    started: (_run, ticket) => connectStarted(world, asked, ticket),
  });
  return { status: 200, json: { ok: true, id: asked.id } };
}

const BatchBody = Type.Object({
  library: Type.String(), parent: Type.String({ maxLength: 1000 }),
  items: Type.Array(Type.Object({
    path: Type.String({ minLength: 1, maxLength: 1000 }), title: Type.String({ maxLength: 200 }), into: Type.Optional(Type.Union([Type.String({ maxLength: 1000 }), Type.Null()])),
  }), { minItems: 1, maxItems: BATCH_MAX }),
});

const ConnectBody = Type.Object({
  library: Type.String(), conversation: Type.String({ minLength: 1, maxLength: 64 }),
  pages: Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { minItems: 1, maxItems: 200 }),
  title: Type.String({ minLength: 1, maxLength: 200 }), parent: Type.Union([Type.String({ maxLength: 1000 }), Type.Null()]),
  ask: Type.Optional(Type.String({ maxLength: 2000 })),
  into: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 1000 }), Type.Null()])),
});

const WebBody = Type.Object({ page: Type.Optional(Type.Union([Type.String({ maxLength: 1000 }), Type.Null()])), url: Type.String({ minLength: 1, maxLength: 2000 }) });

const SaveBody = Type.Object({ library: Type.String(), id: Type.String(), base: Type.Union([Type.String(), Type.Null()]), text: Type.String() });
/** A quick note is a few lines, not a page. */
const JotBody = Type.Object({ id: Type.String({ minLength: 1, maxLength: 1000 }), text: Type.String({ minLength: 1, maxLength: 20_000 }) });
const RevealBody = Type.Object({ id: Type.Optional(Type.Unknown()) });
const TidyBody = Type.Object({
  library: Type.String(), id: Type.String({ maxLength: 1000 }), fp: Type.String(),
  /** A file in the library to merge into the page (its path there), or words just pasted into it (notes-study.md 3). */
  material: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })),
  pasted: Type.Optional(Type.String({ maxLength: 100_000 })),
});

export function notesRoutes(notes: NotesRoutesOptions): ModuleRoute[] {
  return [
    /** POST /api/notes/save {library, id, base, text}: 200 {fp}, or refused with why (another library; the file is
     * not the version the text was made from, with the file as it is now in `detail.current`; a page of Zirma's). */
    defineRoute<{ library: string; id: string; base: string | null; text: string }>({
      method: "POST", path: "/api/notes/save", access: "device", body: { json: SaveBody, maxBytes: MAX_PAGE_BYTES },
      handle({ world, body, changed, log }) {
        const { library, id } = notes.library(world);
        // What the page was, to see which to-dos were ticked or unticked by this save.
        let before: string | null = null;
        try { before = library.read(body.id)?.text ?? null; } catch (error) {
          // The save itself says what is wrong with the file; only the to-dos' mirror is lost here, so say that.
          log(`notes: could not read "${body.id}" before saving; its ticked to-dos will not reach the todo list: ${(error as Error).message}`);
        }
        const answer = refusing(() => savePage(world, library, id, body));
        if (answer.ok) {
          // The page is saved now; the event that tells of it may be a moment behind (`announce`).
          changed();
          announce(world, body.id);
          if (before !== null) notes.saved(world, body.id, before, body.text);
        }
        return done(answer);
      },
    }),
    /** POST /api/notes/jot {id, text}: a quick note of the user's, put at the end of the page under today's heading
     * (jot.ts); the page is made if it is not there. 200 with the page, or refused with why not. Like a save, not an
     * operation: the words are the user's notes, and stay out of the event log. */
    defineRoute<{ id: string; text: string }>({
      method: "POST", path: "/api/notes/jot", access: "device", body: { json: JotBody, maxBytes: 64 * 1024 },
      handle({ world, body, changed }) {
        const { library, id } = notes.library(world);
        const answer = refusing(() => jotOnPage(world, library, id, body));
        if (answer.ok) { changed(); announce(world, answer.id); }
        return done(answer);
      },
    }),
    /** POST /api/notes/tidy {library, id, fp}: the user asked to have the page tidied into a note. 200 with the
     * tidying's id, or refused with why not (the page is not the version they were looking at, the web is off for a
     * page that is only an address…). Like a save, not an operation: it starts a run, and what the run is told
     * names the page. */
    defineRoute<{ library: string; id: string; fp: string; material?: string; pasted?: string; again?: boolean }>({
      method: "POST", path: "/api/notes/tidy", access: "device", body: { json: TidyBody, maxBytes: 512 * 1024 },
      async handle({ world, body, web, startJob, log }) {
        // The file is read before the press is answered, so the run has its words from the start.
        const material = body.material === undefined ? undefined : await notes.readFile(world, body.material).catch(logFailure("notes: read a file for tidying", log));
        return done(refusing(() => startTidy(world, notes.library(world), { ...body, material }, { webOn: web.on, startJob })));
      },
    }),
    /** POST /api/notes/connect/save {library, conversation, pages, title, parent, ask?, into?}: the user pressed save on
     * a conversation about some pages (notes-study.md 5.3): a permit for one new page, or with `into` for what it adds
     * to that page (notes-agent.md §3.5), and the run that writes it, started now. 200 with the save's id, or refused
     * with why not. */
    defineRoute<{ library: string; conversation: string; pages: string[]; title: string; parent: string | null; ask?: string; into?: string | null }>({
      method: "POST", path: "/api/notes/connect/save", access: "device", body: { json: ConnectBody },
      handle({ world, body, startJob }) {
        const { id } = notes.library(world);
        if (body.library !== id) throw no("library");
        const locale = userLocale(world);
        return startConnect(world, askConnect(world, { ...body, parent: body.parent || null }, locale), locale, startJob);
      },
    }),
    /** POST /api/notes/connect/retry {id}: a save that ended without a page, asked again as it was. 200 with the new
     * save's id, or refused with why not. */
    defineRoute<{ id: string }>({
      method: "POST", path: "/api/notes/connect/retry", access: "device", body: { json: Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) }) },
      handle({ world, body, startJob }) {
        const locale = userLocale(world);
        return startConnect(world, retryConnect(world, body.id, locale), locale, startJob);
      },
    }),
    /** POST /api/notes/batch {library, parent, items}: the user pressed start on the list of files put on a page
     * (notes-study.md 4): one page each under `parent`, or merged into the page `into`. Every file is read first; the
     * first one is started at once, the rest as each run ends. 200 with the batch's id, or refused with why not. */
    defineRoute<{ library: string; parent: string; items: Array<{ path: string; title: string; into?: string | null }> }>({
      method: "POST", path: "/api/notes/batch", access: "device", body: { json: BatchBody },
      async handle({ world, body, startJob, log }) {
        const { library, id } = notes.library(world);
        if (body.library !== id) throw no("library");
        for (const item of body.items) await notes.readFile(world, item.path).catch(logFailure("notes: read a file for a batch", log));
        const answer = refusing(() => startBatch(world, library, body));
        if (answer.ok) {
          const locale = userLocale(world);
          const run = nextBatchRun(world, library, id, locale);
          if (run) startJob("tidy", run);
        }
        return done(answer);
      },
    }),
    /** POST /api/notes/web {page, url}: a web page's words kept in the notes as a text file, beside the page that asks
     * about it (Zirma's square on a web card, notes-interaction.md §7.3; first notes-study.md 4.5).
     * 200 with what was kept (as attach answers a file), refused when the web is off or the page could not be read. */
    defineRoute<{ page?: string | null; url: string }>({
      method: "POST", path: "/api/notes/web", access: "device", body: { json: WebBody },
      async handle({ world, body, web }) {
        if (!web.on) throw no("web_off");
        let url: URL;
        try { url = new URL(body.url); } catch { throw no("unreadable"); }
        if (url.protocol !== "https:" && url.protocol !== "http:") throw no("unreadable");
        return done(await notes.keepWeb(world, { url: url.href, page: body.page ?? null }));
      },
    }),
    /** POST /api/notes/card {url}: what a web address in a page is shown with (notes-interaction.md §3.2): its title,
     * its site, its icon, a video's cover. Read from the web the first time it is asked for, then kept; with the web
     * off, only what is kept. In the body, not the address: which pages a user links stays out of every log. */
    defineRoute<{ url: string }>({
      method: "POST", path: "/api/notes/card", access: "device", body: { json: Type.Object({ url: Type.String({ minLength: 1, maxLength: 2000 }) }) },
      async handle({ world, body, web }) {
        const card = await notes.card(world, body.url, web.on);
        if (!card) throw new Refused("invalid", "Not a web address");
        return { status: 200, json: card };
      },
    }),
    /** POST /api/notes/attach?page=<id>&name=<file name>, the bytes as the body: a file the user put in a page (a
     * pasted picture, a dropped PDF), kept in the library's attachment folder. Answers the name to embed. */
    defineRoute<Uint8Array>({
      method: "POST", path: "/api/notes/attach", access: "device", body: { bytes: { max: MAX_FILE_BYTES, tooBig: "A file can be 20 MB at most", code: "file_too_big" } },
      async handle({ world, query, body: bytes, sniff, log }) {
        if (!bytes.length) throw new Refused("invalid", "The file is empty");
        const { library } = notes.library(world);
        const saved = refusing(() => library.saveAttachment(pageParam(query), (query.get("name") ?? "file").slice(0, 200), Buffer.from(bytes)));
        // A PDF or text file is read at once (notes-study.md 3.1): the page can say how many pages it has, and offer
        // to merge it in, without waiting for the library's next pass.
        const file = /\.(pdf|txt|csv)$/i.test(saved.path) ? await notes.readFile(world, saved.path).catch(logFailure("notes: read a file put in a page", log)) : null;
        return { status: 201, json: { ...saved, image: sniff(bytes)?.kind === "image", ...(file ? { file } : {}) } };
      },
    }),
    /** POST /api/notes/drop?name=<file name>[&parent=<a folder>], the bytes as the body: a file dropped on the notes'
     * home page (notes-interaction.md §4.1), or put in a long-term thing's folder from its Home (desk.md v0.5 §3.1 文件).
     * It becomes a page of its own at the top, or in that folder, named as the file is, with the file in it;
     * nothing is asked of a model. A Markdown file is a page already: its words are the new page's. Answers the new
     * page's id and the name embedded (null for a page). */
    defineRoute<Uint8Array>({
      method: "POST", path: "/api/notes/drop", access: "device", body: { bytes: { max: MAX_FILE_BYTES, tooBig: "A file can be 20 MB at most", code: "file_too_big" } },
      async handle({ world, query, body: bytes, log }) {
        if (!bytes.length) throw new Refused("invalid", "The file is empty");
        const { library } = notes.library(world);
        const given = (query.get("name") ?? "file").slice(0, 200);
        const parent = query.get("parent") || null;
        if (parent && !existsSync(library.folder(parent))) throw new Refused("missing", `No folder ${parent}`);
        // A page dropped is that page, not a file in a new one.
        if (/\.(md|markdown)$/i.test(given)) {
          const title = given.replace(/\.(md|markdown)$/i, "").trim() || given;
          const { id } = refusing(() => createPage(world, library, { parent, title, text: Buffer.from(bytes).toString("utf8") }));
          announce(world, id);
          return { status: 201, json: { id, name: null } };
        }
        const saved = refusing(() => library.saveAttachment(null, given, Buffer.from(bytes)));
        const dot = saved.name.lastIndexOf(".");
        const title = (dot > 0 ? saved.name.slice(0, dot) : saved.name).trim() || saved.name;
        const { id } = refusing(() => createPage(world, library, {
          parent, title, text: `---\ncreated: ${localDate()}\n---\n\n![[${saved.name}]]\n`,
        }));
        if (/\.(pdf|txt|csv)$/i.test(saved.path)) await notes.readFile(world, saved.path).catch(logFailure("notes: read a file made into a page", log));
        announce(world, id);
        return { status: 201, json: { id, name: saved.name } };
      },
    }),
    /** GET /api/notes/file?name=<embed target>&from=<page>, or ?path=<a picture's path>&from=<page>: a file in the
     * library, found as Obsidian finds it. Only bytes to a browser: a picture is shown as a picture, anything else
     * is handed over as a download; neither may run anything. */
    defineRoute({
      method: "GET", path: "/api/notes/file", access: "device",
      handle({ world, query, sniff }) {
        const { library } = notes.library(world);
        const target = query.get("name") ?? query.get("path") ?? "";
        let found: string | null = null;
        try { found = target.length <= 1000 ? library.findFile(target, pageParam(query)) : null; } catch { found = null; }
        if (!found || /\.md$/i.test(found)) throw new Refused("missing", "No such file in the notes");
        const name = found.split(/[\\/]/).pop()!;
        // What it is, from its first bytes; a video or a recording, which a player must be told, from its name.
        // Sent as it is read, a part at a time when asked: a player seeks in a lecture, the page's PDF reader takes
        // the pages it shows, and neither is held whole in memory.
        const kind = sniff(firstBytes(found));
        const media = mediaType(name);
        return {
          status: 200, file: found,
          headers: {
            "Content-Type": kind?.kind === "image" ? kind.type : kind?.kind === "pdf" ? "application/pdf" : media ?? "application/octet-stream",
            "Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            ...(kind?.kind === "image" || media ? {} : { "Content-Disposition": `${kind?.kind === "pdf" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}` }),
          },
        };
      },
    }),
    /** POST /api/notes/reveal {id?}: shows the notes folder, or one page's file, in the Finder of the Mac the home
     * node runs on. Only that Mac may ask. */
    defineRoute<{ id?: unknown }>({
      method: "POST", path: "/api/notes/reveal", access: "local", body: { json: RevealBody },
      handle({ world, body }) {
        const { library } = notes.library(world);
        let target = library.root;
        if (typeof body.id === "string" && body.id) {
          try { const file = library.file(body.id); if (existsSync(file)) target = file; } catch { /* the folder, then */ }
        }
        if (process.platform !== "darwin") throw new Refused("state", "Only on a Mac", undefined, 501);
        execFile("/usr/bin/open", target === library.root ? [target] : ["-R", target], () => {});
        return { status: 200, json: {} };
      },
    }),
  ];
}
