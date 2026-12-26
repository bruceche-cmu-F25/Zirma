/** Zirma's layer of the notes (notes-two-layers.md 4.4–4.8): the pages Zirma keeps in `zirma_notes/`, each
 * gathering what the user wrote about one subject, every line with its sources; the user's "not this line", "make it
 * mine" and "give it back"; and Zirma's suggestions on the user's own pages.
 *
 * The rules are here, in code, not in what the model is told: Zirma writes only in its own folder, a line without a
 * source in the user's pages is dropped, a line the user removed is not written again, a subject the user deleted or
 * took is not kept again, and a page changed outside Zirma is left alone until the user says what to do. */
import { ASSISTANT_ACTOR, type AssistantActor, newId, plainSaid, proposeChange, recordDomainEvent, Refused, userLocale, whenSaid, withdrawProposals, type SaidHere, type World } from "@zirma/module-kit";
import { setProperty } from "./markdown/index.ts";
import { applyEdit, movePage, trashPage } from "./domain.ts";
import { indexLibrary, indexOne, pageIn, type NamedPage } from "./page-index.ts";
import { recordEdit, recordStep } from "./history.ts";
import { composeKept, localDay, readKept, sameKept, splitSources, type KeptLine, type KeptSource, type Locale } from "./kept-format.ts";
import {
  addReject, addSkip, dropKept, heldBack, isRejected, isSkipped, keptRow, keyOf, MUCH_ALIKE, noteKept, plainWords, rejectsOf, removeReject, alike,
} from "./layer-store.ts";
import { toTrash } from "./trash.ts";
import { pageWrites } from "./writes.ts";
import { Library, LibraryError, safeName, ZIRMA_DIR } from "./library.ts";
import { PAGE_ICONS, type KeptDetail, type MemoryStates, type Suggestion } from "./types.ts";

/** A page of Zirma's: one under its folder, never the folder itself. */
const zirmaPage = (id: string) => id.startsWith(`${ZIRMA_DIR}/`);
const titleOf = (id: string) => id.slice(id.lastIndexOf("/") + 1);

/** The page about the user (notes-two-layers.md 4.8), in the user's language. */
export const ABOUT: Record<Locale, string> = { zh: "关于你", en: "About you" };
export const aboutId = (locale: Locale) => `${ZIRMA_DIR}/${ABOUT[locale]}`;

/** The page about the user as it is: the one in the user's language, else the one kept under the other language's
 * name (made before they changed language), else where it will be made. One page, whichever its name: a change of
 * language does not start a second one. */
export function aboutOf(library: Library, locale: Locale): string {
  const own = aboutId(locale);
  if (library.read(own)) return own;
  return (Object.keys(ABOUT) as Locale[]).filter((one) => one !== locale).map(aboutId).find((id) => library.read(id)) ?? own;
}

/* ── The user's pages, by the names a link or the model gives them ── */

function userPages(world: World): NamedPage[] {
  return world.db.prepare("SELECT id, title FROM note_pages WHERE zirma = 0 AND file = 1").all().map((row) => ({ id: row.id as string, title: row.title as string }));
}

/** How a link names a page: its name when no other page in the library has it, else its path. */
function linkName(world: World, id: string): string {
  const others = world.db.prepare("SELECT count(*) AS n FROM note_pages WHERE lower(title) = lower(?) AND id != ?").get(titleOf(id), id)!.n as number;
  return others ? id : titleOf(id);
}

/** What a line's sources are compared by when checking the lines the user removed. */
const sourceKeys = (world: World, ids: readonly string[]) => [...new Set(ids.flatMap((id) => [id.toLowerCase(), titleOf(id).toLowerCase(), linkName(world, id).toLowerCase()]))];

/** The user's pages a line came from, as a line they said no to keeps them. */
const pagesOf = (line: KeptLine) => line.sources.filter((source) => source.target).map((source) => source.target!.toLowerCase());

/** Words from the model, as one line. */
const oneLine = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").replace(/^[-*+]\s+/, "").trim();

/* ── Writing one of Zirma's pages ── */

export interface KeepInput {
  title: string;
  icon?: string | null;
  sections: ReadonlyArray<{ heading?: string | null; lines: ReadonlyArray<{ text: string; sources: readonly string[] }> }>;
  /** One short line for the page's history: why it changed ("因为《周末想试的》，加了一行"). */
  why: string;
}

export type KeepAnswer =
  | { ok: true; id: string; created: boolean; unchanged: boolean; lines: number; unsourced: number; removed: number; entry: string | null }
  | { ok: false; reason: "bad_name" | "name_taken" | "skipped" | "edited" | "empty" | "reserved"; message: string };

/** Whether a title names the page about the user, in either language: only note_remember (and the user) write it. */
export function isAboutTitle(title: string): boolean {
  const key = safeName(title).replace(/^[.\s]+/, "").toLowerCase();
  return Object.values(ABOUT).some((name) => name.toLowerCase() === key);
}

/**
 * Writes one of Zirma's pages, whole. Each line keeps only sources that are pages of the user's; a line left with
 * none is dropped, and so is one the user removed before. Lines that came from outside the notes (a fact the user
 * said to remember) stay unless the new text has them. The page is refused when its name is one of the user's pages,
 * when the user deleted or took a page of that name, and when the file was changed outside Zirma.
 */
export function keepPage(world: World, library: Library, input: KeepInput, locale: Locale): KeepAnswer {
  // The page about the user goes into every run's instructions (index.ts guidance): only the weekly pass writes it
  // whole (keepAbout), and everything else adds one fact at a time.
  if (isAboutTitle(input.title)) {
    return { ok: false, reason: "reserved", message: `“${ABOUT[locale]}” is written only with note_remember, one fact at a time.` };
  }
  return writePage(world, library, input, locale);
}

/**
 * The weekly pass's understanding of the user (notes-two-layers.md 4.5, 4.8): the page about them, written whole.
 * As with any of Zirma's pages, a line needs one of the user's pages as a source, lines the user took off are not
 * written again, and lines the user said in a conversation stay whatever the pass writes. Refused when the user
 * removed the page, or changed it outside Zirma. Every version is in the page's history, so each pass can be undone.
 */
export function keepAbout(world: World, library: Library, input: Omit<KeepInput, "title" | "icon">, locale: Locale): KeepAnswer {
  const id = aboutOf(library, locale);
  if (Object.values(ABOUT).some((name) => isSkipped(world, name))) return { ok: false, reason: "skipped", message: `The user removed the page “${titleOf(id)}”: write nothing.` };
  const read = library.read(id);
  return writePage(world, library, { title: titleOf(id), icon: (read && readKept(read.text).props.icon) || "person", sections: input.sections, why: input.why }, locale);
}

/**
 * What Zirma's pass made before it kept only the page about the user (notes-two-layers.md 4.5), cleared once after the
 * upgrade that asked for it (note:20). Its pages on subjects go to the trash, each as if the user had deleted it, so it
 * can be taken back and its subject is not kept again; a page taken back is not cleared a second time. Its changes
 * still waiting on the user's pages are taken back (an edit or a move; a fact to remember still waits for its yes).
 * Answers the pages cleared.
 */
export function clearSubjectPages(world: World, library: Library): string[] {
  if (!world.db.prepare("SELECT 1 FROM note_pending WHERE step = 'clear-subjects'").get()) return [];
  withdrawProposals(world, "note:", ["note.edit", "note.move"]);
  const cleared: string[] = [];
  for (const page of library.list()) {
    // Only the pages right in Zirma's folder (one under them goes with it), and never the page about the user.
    if (!zirmaPage(page.id) || page.id.includes("/", ZIRMA_DIR.length + 1) || isAboutTitle(page.title)) continue;
    try {
      trashPage(world, library, page.id);
      cleared.push(page.id);
    } catch (error) {
      // Gone between the listing and the move (the user, or another window): nothing left to clear.
      if (!(error instanceof LibraryError && error.code === "not_found")) throw error;
    }
  }
  world.db.prepare("DELETE FROM note_pending WHERE step = 'clear-subjects'").run();
  return cleared;
}

function writePage(world: World, library: Library, input: KeepInput, locale: Locale): KeepAnswer {
  // A name is a file in Zirma's folder and nothing else: no dots or spaces in front ("../x" is "x").
  const title = safeName(input.title).replace(/^[.\s]+/, "");
  if (!title) return { ok: false, reason: "bad_name", message: "Give the page a name." };
  const id = `${ZIRMA_DIR}/${title}`;
  const pages = userPages(world);
  if (pages.some((page) => page.title.toLowerCase() === title.toLowerCase())) {
    return { ok: false, reason: "name_taken", message: `The user has a page called “${title}”. Your pages never share a name with theirs: call this one something else.` };
  }
  if (isSkipped(world, title)) return { ok: false, reason: "skipped", message: `The user deleted or took the page “${title}”: do not keep that subject.` };
  const read = library.read(id);
  if (read && keptRow(world, id)?.fp !== read.fp) {
    return { ok: false, reason: "edited", message: `“${title}” was changed outside Zirma; it stays as it is until the user decides. Leave it.` };
  }
  const rejects = rejectsOf(world, id);
  let unsourced = 0, removed = 0;
  const seen = new Set<string>();
  const sections: Array<{ heading: string | null; lines: Array<{ text: string; sources: KeptSource[] }> }> = [];
  for (const section of input.sections) {
    const lines: Array<{ text: string; sources: KeptSource[] }> = [];
    for (const line of section.lines) {
      const split = splitSources(oneLine(line.text));
      const names = [...line.sources, ...split.sources.filter((source) => source.target).map((source) => source.target!)];
      const ids = [...new Set(names.map((name) => pageIn(world, name, pages)).filter((found): found is string => !!found))];
      if (!split.text) continue;
      if (!ids.length) { unsourced++; continue; }
      if (isRejected(rejects, split.text, sourceKeys(world, ids))) { removed++; continue; }
      const key = plainWords(split.text);
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push({ text: split.text, sources: ids.map((one) => ({ target: linkName(world, one), label: titleOf(one) })) });
    }
    if (lines.length) sections.push({ heading: oneLine(section.heading) || null, lines });
  }
  // What the user said to remember from outside the notes is theirs to remove, not the model's to drop.
  if (read) {
    for (const line of readKept(read.text).lines) {
      if (!line.sources.length || line.sources.some((source) => source.target) || seen.has(plainWords(line.text))) continue;
      seen.add(plainWords(line.text));
      const home = sections.find((section) => section.heading === line.section) ?? sections[sections.length - 1];
      if (home) home.lines.push({ text: line.text, sources: line.sources });
      else sections.push({ heading: line.section, lines: [{ text: line.text, sources: line.sources }] });
    }
  }
  const count = sections.reduce((n, section) => n + section.lines.length, 0);
  if (!count) {
    return { ok: false, reason: "empty", message: `Nothing left to write: every line needs one of the user's pages as a source${removed ? `, and ${removed} line(s) were ones the user removed` : ""}.` };
  }
  const was = read ? readKept(read.text).props.icon : undefined;
  const icon = input.icon === undefined ? (was || null) : input.icon && (PAGE_ICONS as readonly string[]).includes(input.icon) ? input.icon : null;
  const text = composeKept({ icon, sections }, locale);
  if (read && sameKept(read.text, text)) return { ok: true, id, created: false, unchanged: true, lines: count, unsourced, removed, entry: null };
  return writeKept(world, library, id, read, text, { actor: ASSISTANT_ACTOR, why: oneLine(input.why).slice(0, 200) }, { lines: count, unsourced, removed });
}

/** Who writes a page of Zirma's and why, what its history entry keeps besides, and the event that tells of it. */
interface WrittenBy { actor: "user" | AssistantActor; why: string; extra?: Record<string, unknown>; event?: { kind: string; payload: Record<string, unknown> } }

function writeKept(
  world: World, library: Library, id: string, read: { text: string; fp: string } | null, text: string, by: WrittenBy,
  counts: { lines: number; unsourced: number; removed: number },
): KeepAnswer {
  return world.tx(() => {
    const saved = pageWrites(world, library).save(id, read?.fp ?? null, text);
    if ("left" in saved) return { ok: false, reason: "edited", message: `“${titleOf(id)}” was changed outside Zirma just now; left as it is.` };
    noteKept(world, id, text, saved.written);
    indexOne(world, library, id);
    const entry = read
      ? recordEdit(world, id, read.text, text, by.actor, by.why, by.extra)
      : recordStep(world, id, "create", { id, why: by.why, ...by.extra }, { after: text }, by.actor);
    recordDomainEvent(world, { kind: by.event?.kind ?? "note.kept", subject: `note:${id}`, actor: by.actor, payload: { page: id, entry, created: !read, ...by.event?.payload } });
    return { ok: true, id, created: !read, unchanged: false, entry, ...counts };
  });
}

/** Zirma's pages whose sources are gone (a page of the user's deleted or renamed past finding): the links that no
 * longer find a page are taken out, and a line that has no source left goes. No model needed. Returns the pages
 * changed. */
export function pruneSources(world: World, library: Library, locale: Locale): string[] {
  const pages = userPages(world);
  const changed: string[] = [];
  for (const row of world.db.prepare("SELECT id FROM note_pages WHERE zirma = 1 AND file = 1").all()) {
    const id = row.id as string;
    const read = library.read(id);
    if (!read || keptRow(world, id)?.fp !== read.fp) continue;
    const page = readKept(read.text);
    const gone = new Set<string>();
    let dropped = 0;
    const sections = page.sections.map((section) => ({
      heading: section.heading,
      lines: section.lines.flatMap((line) => {
        const sources = line.sources.filter((source) => {
          if (!source.target) return true;
          if (pageIn(world, source.target, pages)) return true;
          gone.add(source.label);
          return false;
        });
        if (line.sources.length && !sources.length) { dropped++; return []; }
        return [{ text: line.text, sources }];
      }),
    }));
    if (!gone.size) continue;
    const names = [...gone].map((name) => (locale === "zh" ? `《${name}》` : `“${name}”`)).join(locale === "zh" ? "、" : ", ");
    const why = locale === "zh" ? `${names}不在了${dropped ? `，去掉了只靠它的 ${dropped} 行` : "，去掉了出处"}` : `${names} is gone${dropped ? `; removed ${dropped} line(s) that relied on it` : "; removed it as a source"}`;
    const left = sections.reduce((n, section) => n + section.lines.length, 0);
    if (!left) continue; // A page with nothing left is the user's to delete, not Zirma's.
    const text = composeKept({ icon: page.props.icon || null, sections }, locale);
    const answer = writeKept(world, library, id, read, text, { actor: ASSISTANT_ACTOR, why }, { lines: left, unsourced: 0, removed: 0 });
    if (answer.ok) changed.push(id);
  }
  return changed;
}

/* ── What the user does with Zirma's pages ── */

export type LayerAnswer = { ok: true; id?: string; entry?: string | null };

/** Why the user's act on a page of Zirma's cannot be done (refusals.md §3.1): the page is not Zirma's, is gone, was
 * changed outside Zirma, or the line is no longer as shown. */
const notZirmas = () => new Refused("invalid", "Not one of Zirma's pages");
const pageGone = () => new Refused("missing", "The page is gone");
const editedOutside = () => new Refused("changed", "The page was changed outside Zirma");
const lineChanged = () => new Refused("changed", "That line has changed since");

/** "Not this; remove this line": the line goes, and Zirma does not write it again from the same place. */
export function rejectLine(world: World, library: Library, id: string, index: number, words: string): LayerAnswer {
  if (!zirmaPage(id)) throw notZirmas();
  const read = library.read(id);
  if (!read) throw pageGone();
  if (keptRow(world, id)?.fp !== read.fp) throw editedOutside();
  const line = readKept(read.text).lines[index];
  if (!line || line.text !== words) throw lineChanged();
  const lines = read.text.split("\n");
  lines.splice(line.at, 1);
  const text = lines.join("\n");
  return world.tx(() => {
    const saved = pageWrites(world, library).save(id, read.fp, text);
    if ("left" in saved) throw lineChanged();
    noteKept(world, id, text, saved.written);
    indexOne(world, library, id);
    const sources = pagesOf(line);
    const reject = addReject(world, id, line.text, sources);
    return { ok: true, entry: recordEdit(world, id, read.text, text, "user", "line.removed", { reject, words: line.text, sources }) };
  });
}

/** "Make it mine": the page moves to the top of the user's pages, without Zirma's properties; its sources stay at the
 * end of each line. Zirma does not keep that subject again. */
export function adoptPage(world: World, library: Library, id: string): LayerAnswer {
  if (!zirmaPage(id)) throw notZirmas();
  const read = library.read(id);
  if (!read) throw pageGone();
  let text = read.text;
  for (const key of ["zirma", "updated", "from"]) text = setProperty(text, key, null);
  text = text.replace(/^---\r?\n---\r?\n\r?\n?/, "");
  const to = library.freeName(null, titleOf(id));
  let entry: string | null = null;
  world.tx(() => {
    const writes = pageWrites(world, library);
    writes.create(to, text);
    writes.remove(id);
    world.db.prepare("UPDATE note_history SET page = ? WHERE page = ?").run(to, id);
    world.db.prepare("UPDATE note_suggestions SET state = 'stale', decided_at = ? WHERE page = ? AND state = 'open'").run(new Date().toISOString(), id);
    addSkip(world, titleOf(id), "adopted");
    dropKept(world, id);
    indexLibrary(world, library);
    entry = recordStep(world, to, "adopt", { from: id, to }, { before: read.text, after: text });
  });
  return { ok: true, id: to, entry };
}

/** A page of Zirma's changed outside Zirma, given back: the changed file is kept aside (`.trash/.versions/`) and the
 * page is again what Zirma last wrote. */
export function returnPage(world: World, library: Library, id: string): LayerAnswer {
  if (!zirmaPage(id)) throw notZirmas();
  const read = library.read(id);
  if (!read) throw pageGone();
  const kept = keptRow(world, id);
  if (kept?.fp === read.fp) return { ok: true, id };
  return world.tx(() => {
    const writes = pageWrites(world, library);
    const aside = writes.setAside(id);
    if (!kept) {
      indexLibrary(world, library);
      return { ok: true };
    }
    const saved = writes.save(id, null, kept.text);
    // Something took the page's place in the very instant: the transaction goes back, the file it set aside with it.
    if ("left" in saved) throw editedOutside();
    noteKept(world, id, kept.text, saved.written);
    indexOne(world, library, id);
    return { ok: true, id, entry: recordEdit(world, id, read.text, kept.text, "user", "returned", { aside }) };
  });
}

export function keptDetail(world: World, id: string, text: string, fp: string | null): KeptDetail {
  const page = readKept(text);
  const pages = userPages(world);
  const sources: KeptDetail["sources"] = [];
  const number = (source: KeptSource) => {
    const found = source.target ? pageIn(world, source.target, pages) : null;
    const key = found ?? source.label;
    let at = sources.findIndex((one) => (one.page ?? one.label) === key);
    if (at === -1) { sources.push({ page: found, label: found ? titleOf(found) : source.label }); at = sources.length - 1; }
    return at + 1;
  };
  return {
    state: keptRow(world, id)?.fp === fp ? "ok" : "edited",
    updated: page.props.updated || null,
    sections: page.sections.map((section) => ({ heading: section.heading, lines: section.lines.map((line) => ({ index: line.index, text: line.text, refs: line.sources.map(number) })) })),
    sources,
  };
}

/* ── Facts about the user (notes-two-layers.md 4.8) ── */

/** Puts the page about the user in Zirma's layer, empty, when the library is made, so it is in the tree before the
 * first fact. Not put back once the user deleted or took it, and not made a second time under the other language's
 * name. Returns whether it was made. */
export function ensureAbout(world: World, library: Library, locale: Locale): boolean {
  if (Object.values(ABOUT).some((name) => library.read(`${ZIRMA_DIR}/${name}`) || isSkipped(world, name))) return false;
  const text = composeKept({ icon: "person", sections: [] }, locale);
  const why = locale === "zh" ? "放了一张空页，记下关于你的事" : "An empty page for what Zirma learns about you";
  // Marked as setting up, not as something Zirma wrote: it is in the page's history, but never told as news.
  return writeKept(world, library, aboutId(locale), null, text, { actor: ASSISTANT_ACTOR, why, extra: { setup: true } }, { lines: 0, unsourced: 0, removed: 0 }).ok;
}

/** Two pages about the user, one under each language's name (the user changed language, and the page was looked
 * up by the new language's name only, so a second was made): the other page's lines go onto the one in the user's
 * language, under the same headings, with their sources; its open questions and the lines the user took off it go
 * with them; and it goes to the trash, where the user can still find it. Zirma moved it, so it is not a page the user
 * deleted: the subject is still kept. Left as it is when the page in the user's language was changed outside Zirma.
 * Questions waiting on a page about the user that is not there go to the one that is. Returns whether pages merged. */
export function mergeAbout(world: World, library: Library, locale: Locale): boolean {
  const into = aboutOf(library, locale);
  const others = (Object.keys(ABOUT) as Locale[]).map(aboutId).filter((id) => id !== into);
  let merged = false;
  for (const from of others) {
    const other = library.read(from);
    if (other) {
      const read = library.read(into);
      if (!read || keptRow(world, into)?.fp !== read.fp) return merged;
      const page = readKept(read.text);
      const sections = page.sections.map((section) => ({ heading: section.heading, lines: section.lines.map((line) => ({ text: line.text, sources: line.sources })) }));
      const lines = [...page.lines];
      for (const section of readKept(other.text).sections) {
        const moving = section.lines.filter((line) => !lines.some((there) => alike(there.text, line.text) >= 0.8));
        if (!moving.length) continue;
        lines.push(...moving);
        let place = sections.find((one) => (one.heading ?? "").toLowerCase() === (section.heading ?? "").toLowerCase());
        if (!place) sections.push(place = { heading: section.heading, lines: [] });
        place.lines.push(...moving.map((line) => ({ text: line.text, sources: line.sources })));
      }
      if (lines.length > page.lines.length) {
        const text = composeKept({ icon: page.props.icon || "person", sections }, locale);
        const why = locale === "zh" ? `并进了《${titleOf(from)}》里的 ${lines.length - page.lines.length} 条` : `Brought in ${lines.length - page.lines.length} from “${titleOf(from)}”`;
        if (!writeKept(world, library, into, read, text, { actor: ASSISTANT_ACTOR, why, extra: { merged: from } }, { lines: 0, unsourced: 0, removed: 0 }).ok) return merged;
      }
      world.tx(() => {
        const trashed = toTrash(world, library, from);
        dropKept(world, from);
        recordStep(world, from, "delete", { ...trashed, merged: into }, { before: other.text }, ASSISTANT_ACTOR);
      });
      merged = true;
    }
    world.tx(() => {
      world.db.prepare("UPDATE note_suggestions SET page = ? WHERE page = ? AND state = 'open'").run(into, from);
      world.db.prepare("UPDATE note_rejects SET page = ? WHERE page = ?").run(into, from);
    });
  }
  return merged;
}

/* ── Suggestions on the user's pages ── */

const toSuggestion = (row: Record<string, unknown>): Suggestion => ({
  id: row.id as string, page: row.page as string, kind: row.kind as Suggestion["kind"], find: (row.find as string | null) ?? null,
  replace: (row.replace as string | null) ?? null, under: (row.under as string | null) ?? null, reason: row.reason as string,
  sources: JSON.parse(row.sources as string) as Suggestion["sources"], at: row.at as string,
});

function sameAsBefore(world: World, key: string): string | null {
  const row = world.db.prepare("SELECT state FROM note_suggestions WHERE key = ? AND state IN ('open', 'declined', 'accepted') ORDER BY at DESC LIMIT 1").get(key);
  if (!row) return null;
  return row.state === "declined" ? "The user already said no to this suggestion; do not make it again." : row.state === "open" ? "This suggestion is already waiting for the user." : "The user already took this suggestion.";
}

function insertSuggestion(world: World, input: Omit<Suggestion, "id" | "at"> & { key: string }): string {
  const id = newId();
  world.tx(() => {
    world.db.prepare("INSERT INTO note_suggestions (id, page, kind, find, replace, under, reason, sources, key, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)")
      .run(id, input.page, input.kind, input.find, input.replace, input.under, input.reason, JSON.stringify(input.sources), input.key, new Date().toISOString());
    // A fact to remember is asked under the reply too (memory.md 4.3): the line there needs its words.
    const asked = input.kind === "remember" ? { fact: input.replace, from: input.reason, ...(input.find ? { was: input.find } : {}) } : {};
    recordDomainEvent(world, { kind: "note.suggested", subject: `note:${input.page}`, actor: ASSISTANT_ACTOR, payload: { page: input.page, kind: input.kind, id, ...asked } });
  });
  return id;
}

/** Changing words in one of the user's pages, suggested: waits on that page for the user's yes or no. Answers what
 * the model reads back. */
export function suggestEdit(world: World, library: Library, input: { page: string; find: string; replace: string; reason: string; sources: readonly string[] }): string {
  const pages = userPages(world);
  const id = pageIn(world, input.page, pages);
  if (!id) return zirmaPage(input.page) ? "Suggestions are for the user's pages; rewrite your own with note_keep." : `The user has no page “${input.page}”.`;
  const read = library.read(id);
  if (!read) return `The user has no page “${input.page}”.`;
  const at = input.find ? read.text.indexOf(input.find) : -1;
  if (at === -1) return "Those words are not in the page; read it again and copy them exactly.";
  if (read.text.indexOf(input.find, at + 1) !== -1) return "Those words appear more than once in the page; include more of the sentence.";
  if (input.find === input.replace) return "That changes nothing.";
  const reason = oneLine(input.reason);
  if (!reason) return "Say in one line why, for the user.";
  const sources = [...new Set(input.sources.map((name) => pageIn(world, name, pages)).filter((found): found is string => !!found))];
  const key = keyOf("edit", id, plainWords(input.find), plainWords(input.replace));
  const zh = userLocale(world) === "zh";
  const per = sources.length ? (zh ? `（依据${sources.map((one) => `《${titleOf(one)}》`).join("、")}）` : ` (per ${sources.map((one) => `“${titleOf(one)}”`).join(", ")})`) : "";
  return proposed(world, key, {
    title: zh ? `改《${titleOf(id)}》里的一句？` : `Change a line in “${titleOf(id)}”?`,
    summary: `${reason.slice(0, 300)}${per}`,
    steps: [{ op: "note.edit", input: { id, find: input.find, replace: input.replace, mark: newId() }, preview: id, detail: `- ${input.find}\n+ ${input.replace}` }],
    subjects: [`note:${id}`],
  }, `Suggested on [[${id}]]; it waits there for the user.`);
}

/** How long a change the tidying found waits for the user (docs/design/notes-suggestions.md §6 #2): a month, not the
 * week a reply's proposal waits, since the user may not open the page this week. */
const SUGGESTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** A change the tidying found, proposed for the user's yes (S2): quiet (no notice; it waits on the page and marks it in
 * the tree), for a month, and not again once it is waiting, said no to or done (`key`; a no said before this, in the
 * notes' own table, counts too). Answers what the model reads back. */
function proposed(world: World, key: string, proposal: { title: string; summary: string; steps: Array<{ op: string; input: unknown; preview: string; detail?: string }>; subjects: string[] }, done: string): string {
  const before = sameAsBefore(world, key);
  if (before) return before;
  const made = proposeChange(world, { ...proposal, key: `note:${key}`, ttlMs: SUGGESTION_TTL_MS, quiet: true });
  if (made.ok) return done;
  return made.why === "declined" ? "The user already said no to this suggestion; do not make it again." : made.why === "open" ? "This suggestion is already waiting for the user." : "The user already took this suggestion.";
}

/** Moving one of the user's pages under another (or to the top), suggested. */
export function suggestMove(world: World, input: { page: string; under: string; reason: string }): string {
  const pages = userPages(world);
  const id = pageIn(world, input.page, pages);
  if (!id) return `The user has no page “${input.page}”.`;
  const under = input.under.trim() ? pageIn(world, input.under, pages) : "";
  if (under === null) return `The user has no page “${input.under}”.`;
  const parent = id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : "";
  if (under === parent) return "The page is already there.";
  if (under === id || under.startsWith(`${id}/`)) return "A page cannot go under itself.";
  const reason = oneLine(input.reason);
  if (!reason) return "Say in one line why, for the user.";
  const key = keyOf("move", id, under);
  const zh = userLocale(world) === "zh";
  return proposed(world, key, {
    title: under ? (zh ? `把《${titleOf(id)}》放到《${titleOf(under)}》下面？` : `Put “${titleOf(id)}” under “${titleOf(under)}”?`) : (zh ? `把《${titleOf(id)}》放到最上层？` : `Move “${titleOf(id)}” to the top?`),
    summary: reason.slice(0, 300),
    steps: [{ op: "note.move", input: { id, parent: under || null }, preview: `${id} → ${under || "/"}` }],
    subjects: [`note:${id}`],
  }, `Suggested moving [[${id}]]; it waits there for the user.`);
}

/* ── A fact beside the lines already there (memory.md 4.3) ── */

/** What the model says about a fact and the lines on the page: the line it takes the place of, or that a line much
 * like it is another fact and both are true. */
export interface Beside { replaces?: string | null; both_true?: boolean | null }

const SEVERAL = "More than one line on the page reads like that; say which, with the line's own words.";

/** The line of the page that `words` name, as the model copied it: it may still end with where the line came from. */
function lineNamed(lines: readonly KeptLine[], words: string): KeptLine | "none" | "several" {
  const wanted = splitSources(oneLine(words)).text;
  const exact = lines.find((line) => plainWords(line.text) === plainWords(wanted));
  if (exact) return exact;
  const scored = lines.map((line) => ({ line, score: alike(line.text, wanted) })).filter((one) => one.score >= MUCH_ALIKE).sort((a, b) => b.score - a.score);
  if (!scored.length) return "none";
  return scored[1] && scored[0].score - scored[1].score < 0.1 ? "several" : scored[0].line;
}

/**
 * Where a fact goes on the page about the user: in the place of the line it replaces (`old`), or after the last one.
 * The same words are the same fact, and nothing is written. Words much like a line's may say the same, correct it, or
 * be another fact, which only who read the conversation can tell: the model is asked, never left with the old line
 * taken for the new. `say` is what it reads back when nothing is to be written.
 */
function placeOf(lines: readonly KeptLine[], fact: string, beside: Beside): { old: KeptLine | null; missed: boolean } | { say: string } {
  const named = oneLine(beside.replaces) ? lineNamed(lines, beside.replaces!) : null;
  if (named === "several") return { say: SEVERAL };
  const same = lines.find((line) => plainWords(line.text) === plainWords(fact));
  const old = named && named !== "none" && named !== same ? named : null;
  if (same && !old) return { say: "That is already on the page." };
  if (!old && !beside.both_true) {
    const [near] = lines.map((line) => ({ line, score: alike(line.text, fact) })).sort((a, b) => b.score - a.score);
    if (near && near.score >= MUCH_ALIKE) {
      return { say: `Not written yet: the page has a line much like it, “${near.line.text}”. If it says the same, leave it. If this corrects or changes it, call note_remember again with that line as \`replaces\`. If they are two facts and both are true, call it again with \`both_true\`.` };
    }
  }
  return { old, missed: named === "none" };
}

/** Writes a fact on the page about the user, in the place `placeOf` found for it. A line it replaces that came from the
 * user's own pages is not written again from there (it would come back with the next weekly pass). */
function writeFact(
  world: World, library: Library, id: string, read: { text: string; fp: string } | null, input: { fact: string; label: string; old: KeptLine | null },
  by: WrittenBy, locale: Locale,
): KeepAnswer {
  const { fact, old } = input;
  const page = read ? readKept(read.text) : null;
  const line = { text: fact, sources: [{ target: null, label: input.label }] };
  const there = page?.lines.some((one) => one !== old && plainWords(one.text) === plainWords(fact));
  const put = there ? [] : [line];
  const sections = (page?.sections ?? []).map((section) => ({
    heading: section.heading,
    lines: section.lines.flatMap((one) => (old && one.at === old.at ? put : [{ text: one.text, sources: one.sources }])),
  }));
  if (!old) {
    if (!sections.length) sections.push({ heading: null, lines: [] });
    sections[sections.length - 1].lines.push(...put);
  }
  const text = composeKept({ icon: page?.props.icon || "person", sections }, locale);
  const sources = old ? pagesOf(old) : [];
  return world.tx(() => {
    const gone = old && sources.length ? { reject: addReject(world, id, old.text, sources), words: old.text, sources } : null;
    const answer = writeKept(world, library, id, read, text, { ...by, extra: { ...by.extra, ...gone } }, { lines: 0, unsourced: 0, removed: 0 });
    if (!answer.ok && gone) removeReject(world, gone.reject);
    return answer;
  });
}

/** A fact about the user from outside the notes (a conversation, a mail, the calendar): asked first, on the page
 * about them, never written straight in. */
export function suggestRemember(world: World, library: Library, input: { fact: string; from: string } & Beside, locale: Locale): string {
  const fact = oneLine(input.fact);
  const from = oneLine(input.from).slice(0, 120);
  if (!fact || !from) return "Give the fact and where it came from.";
  if (looksSecret(fact)) return SECRET;
  const id = aboutOf(library, locale);
  const read = library.read(id);
  const place = placeOf(read ? readKept(read.text).lines : [], fact, input);
  if ("say" in place) return place.say;
  if (isRejected(rejectsOf(world, id), fact, [])) return "The user removed that before; leave it.";
  const key = keyOf("remember", plainWords(fact));
  const before = sameAsBefore(world, key);
  if (before) return before;
  const label = locale === "zh" ? `来自${from}` : `from ${from}`;
  insertSuggestion(world, { page: id, kind: "remember", find: place.old?.text ?? null, replace: fact.slice(0, 300), under: null, reason: label, sources: [{ page: null, label }], key });
  return `Asked the user whether to remember it${place.old ? `, in place of “${place.old.text}”` : ""}: they answer on a line under your reply, or on the page “${titleOf(id)}”. It is not remembered until they say yes.`;
}

/* ── What the user said themself (memory.md 4.3) ── */

const SECRET = "Not kept: it looks like a key, a password, a card or an ID number. Those are never remembered.";

/** Whether a line looks like something that opens a door: twelve or more digits in a row (a card, an ID; a phone
 * number is shorter, and one written with its country code, "+86…", is let through), a card written in groups of
 * four, or a long run of letters and digits mixed (a key, a token). */
export function looksSecret(text: string): boolean {
  if ((text.match(/\+?\d{12,}/g) ?? []).some((run) => !run.startsWith("+") || run.length > 16)) return true;
  if (/(?<!\d)\d{4}(?:[ -]\d{4}){2,}(?!\d)/.test(text)) return true;
  if (/-----BEGIN [A-Z ]+-----|\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\b(?:ghp|gho|ghs|github_pat|xox[abpr])[-_][A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{12,}/.test(text)) return true;
  // Twenty letters and digits unbroken, or longer with a key's separators and both cases: not a word, a name or a path.
  if ((text.match(/[A-Za-z0-9]{20,}/g) ?? []).some((run) => /[A-Za-z]/.test(run) && /\d/.test(run))) return true;
  return (text.match(/[A-Za-z0-9_+/=-]{24,}/g) ?? []).some((run) => /[A-Z]/.test(run) && /[a-z]/.test(run) && /\d/.test(run));
}

const HAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Whether the user's words have anything to do with the fact: they share two Chinese characters in a row, or four
 * letters or digits. A quote that is the user's but about something else ("看看这封邮件") does not carry a fact
 * that came from somewhere else. It is a bar, not a proof: what was written is shown under the reply either way. */
export function supports(quote: string, fact: string): boolean {
  const said = plainSaid(quote), kept = plainSaid(fact);
  for (let i = 0; i + 2 <= kept.length; i++) {
    const two = kept.slice(i, i + 2);
    if (HAN.test(two[0]) && HAN.test(two[1]) && said.includes(two)) return true;
    if (i + 4 <= kept.length && said.includes(kept.slice(i, i + 4))) return true;
  }
  return false;
}

/** Where a fact the user said is marked as coming from, at the end of its line. */
const saidLabel = (locale: Locale, day: string) => (locale === "zh" ? `来自对话 · ${day}` : `from a chat · ${day}`);

/**
 * A fact about the user, from the everyday assistant. With the user's own words for it (`quote`: part of a message
 * they wrote in this conversation, about the same thing) it is written on the page about them at once, and the
 * reply shows a line that takes it back. Without them, or with words that are not the user's, it is asked first, as
 * anything read in a mail, the calendar or a page is. Answers what the model reads back.
 */
export function rememberSaid(
  world: World, library: Library, input: { fact: string; quote?: string | null; from?: string | null } & Beside, said: SaidHere | null, locale: Locale,
): string {
  const fact = oneLine(input.fact).slice(0, 300);
  if (!fact) return "Give the fact.";
  if (looksSecret(fact)) return SECRET;
  const quote = String(input.quote ?? "").trim();
  const saidAt = quote && supports(quote, fact) ? whenSaid(said, quote) : null;
  if (!saidAt) {
    const from = oneLine(input.from) || (locale === "zh" ? "对话" : "the conversation");
    const asked = suggestRemember(world, library, { fact, from, replaces: input.replaces, both_true: input.both_true }, locale);
    return quote && asked.startsWith("Asked") ? `Those are not the user's own words about this in this conversation, so it is not written straight in. ${asked}` : asked;
  }
  const id = aboutOf(library, locale);
  const name = titleOf(id);
  if (Object.values(ABOUT).some((one) => isSkipped(world, one))) return `The user removed the page “${name}”: nothing is remembered there.`;
  // The page is made empty first, so taking this fact back takes back a line, not the page.
  if (!library.read(id)) writeKept(world, library, id, null, composeKept({ icon: "person", sections: [] }, locale), { actor: ASSISTANT_ACTOR, why: locale === "zh" ? "放了一张空页，记下关于你的事" : "An empty page for what Zirma learns about you" }, { lines: 0, unsourced: 0, removed: 0 });
  const read = library.read(id);
  if (!read || keptRow(world, id)?.fp !== read.fp) return `“${name}” was changed outside Zirma; it stays as it is until the user decides. Nothing was written.`;
  const place = placeOf(readKept(read.text).lines, fact, input);
  if ("say" in place) return place.say;
  if (heldBack(rejectsOf(world, id), fact, saidAt)) return "The user took that back before; leave it.";
  const was = place.old?.text;
  const answer = writeFact(world, library, id, read, { fact, label: saidLabel(locale, localDay()), old: place.old }, {
    actor: ASSISTANT_ACTOR, why: locale === "zh" ? "你在对话里说的" : "You said it in a chat",
    extra: said ? { said: { run: said.runId, conversation: said.conversationId } } : undefined,
    event: { kind: "note.remembered", payload: { fact, ...(was ? { was } : {}) } },
  }, locale);
  if (!answer.ok) return answer.message;
  const done = was ? `Changed on the page “${name}”: “${was}” is now “${fact}”.` : `Noted on the page “${name}”${place.missed ? ` (it has no line like “${oneLine(input.replaces)}” to replace)` : ""}.`;
  return `${done} The user sees a line under your reply and can take it back there: do not ask them to confirm it, and do not make a point of it.`;
}

/**
 * "Forget that": the line on the page about the user goes, and is not written again. Only on the user's own asking,
 * in a conversation. The page's history keeps it, so the line under the reply can put it back.
 */
export function forgetFact(world: World, library: Library, input: { fact: string }, said: SaidHere | null, locale: Locale): string {
  if (!said?.asked) return "Only when the user asks for it, in a conversation with them.";
  if (!oneLine(input.fact)) return "Say which fact, as the page has it.";
  const id = aboutOf(library, locale);
  const read = library.read(id);
  if (!read) return "There is no such fact: the page about the user is empty.";
  if (keptRow(world, id)?.fp !== read.fp) return `“${titleOf(id)}” was changed outside Zirma; it stays as it is until the user decides.`;
  const line = lineNamed(readKept(read.text).lines, input.fact);
  if (line === "none") return "That is not on the page about the user; nothing to forget. Copy the line as the page has it.";
  if (line === "several") return SEVERAL;
  const lines = read.text.split("\n");
  lines.splice(line.at, 1);
  const text = lines.join("\n");
  const forgot = world.tx(() => {
    const saved = pageWrites(world, library).save(id, read.fp, text);
    if ("left" in saved) return false;
    noteKept(world, id, text, saved.written);
    indexOne(world, library, id);
    const sources = pagesOf(line);
    // The no is as old as the message it was asked in: what they say in it or after it is not held back.
    const reject = addReject(world, id, line.text, sources, said.at);
    const entry = recordEdit(world, id, read.text, text, ASSISTANT_ACTOR, locale === "zh" ? "你说忘掉这一条" : "You said to forget this", { reject, words: line.text, sources, forgot: { run: said.runId, conversation: said.conversationId } });
    recordDomainEvent(world, { kind: "note.forgotten", subject: `note:${id}`, actor: ASSISTANT_ACTOR, payload: { page: id, entry, fact: line.text } });
    return true;
  });
  if (!forgot) return `“${titleOf(id)}” was changed just now; left as it is.`;
  return `Forgotten: “${line.text}”, taken off the notes' page about the user (a fact, not a preference). The user sees a line under your reply and can put it back there.`;
}

/* ── Where the lines under a reply stand now ── */

/** What the lines under a reply ("Noted … Undo", "Note this? Yes / No") need to show how things stand now: they
 * were recorded when the reply was written, and the user may have answered or taken something back since, here or
 * on the page. */
export function memoryStates(world: World, input: { entries?: readonly string[]; suggestions?: readonly string[] }): MemoryStates {
  const entry = (id: string) => {
    const row = world.db.prepare("SELECT undone, before IS NOT NULL OR after IS NOT NULL AS can FROM note_history WHERE id = ?").get(id);
    return row ? { undone: row.undone === 1, can: row.can === 1 } : null;
  };
  const out: MemoryStates = { entries: {}, suggestions: {} };
  for (const id of new Set(input.entries ?? [])) {
    const found = entry(id);
    if (found) out.entries[id] = found;
  }
  for (const id of new Set(input.suggestions ?? [])) {
    const row = world.db.prepare("SELECT state FROM note_suggestions WHERE id = ?").get(id);
    if (!row) continue;
    const made = row.state === "accepted"
      ? world.db.prepare("SELECT id FROM note_history WHERE json_extract(extra, '$.suggestion') = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(id)?.id as string | undefined
      : undefined;
    const found = made ? entry(made) : null;
    out.suggestions[id] = { state: row.state as MemoryStates["suggestions"][string]["state"], entry: made ?? null, undone: found?.undone ?? false, can: found?.can ?? false };
  }
  return out;
}

/** The suggestions waiting for the user, on one page or on all. An edit whose words are no longer in its page is not
 * shown: it no longer fits. */
export function openSuggestions(world: World, library: Library, page?: string): Suggestion[] {
  const rows = page
    ? world.db.prepare("SELECT * FROM note_suggestions WHERE state = 'open' AND page = ? ORDER BY at").all(page)
    : world.db.prepare("SELECT * FROM note_suggestions WHERE state = 'open' ORDER BY at").all();
  const texts = new Map<string, string | null>();
  const text = (id: string) => {
    if (!texts.has(id)) { try { texts.set(id, library.read(id)?.text ?? null); } catch { texts.set(id, null); } }
    return texts.get(id)!;
  };
  return rows.map(toSuggestion).filter((one) => one.kind === "remember" || (text(one.page) !== null && (one.kind !== "edit" || text(one.page)!.includes(one.find!))));
}

/** `stale`: the suggestion no longer fits the page (its words are gone, or the move cannot be made), so it was put
 * away instead of done: that is what the yes did. */
export type DecideAnswer = { ok: true; id: string; entry: string | null; stale?: true };

/** The user's yes or no to a suggestion. A yes does exactly what was shown, and the page's history says so. */
export function decideSuggestion(world: World, library: Library, libraryId: string, id: string, accept: boolean, locale: Locale): DecideAnswer {
  const row = world.db.prepare("SELECT * FROM note_suggestions WHERE id = ? AND state = 'open'").get(id);
  if (!row) throw new Refused("missing", "That suggestion is no longer open");
  const suggestion = toSuggestion(row);
  const close = (state: "accepted" | "declined" | "stale") => world.tx(() => {
    world.db.prepare("UPDATE note_suggestions SET state = ?, decided_at = ? WHERE id = ?").run(state, new Date().toISOString(), id);
    recordDomainEvent(world, { kind: `note.suggestion_${state}`, subject: `note:${suggestion.page}`, payload: { page: suggestion.page, id } });
  });
  if (!accept) { close("declined"); return { ok: true, id: suggestion.page, entry: null }; }
  switch (suggestion.kind) {
    case "edit": {
      // The same change of words as a yes to a proposal (applyEdit), its history entry naming this suggestion.
      let applied: ReturnType<typeof applyEdit>;
      try {
        applied = applyEdit(world, library, libraryId, { id: suggestion.page, find: suggestion.find!, replace: suggestion.replace! }, { summary: "suggestion.accepted", extra: { suggestion: id } });
      } catch (error) {
        if (error instanceof LibraryError) { close("stale"); return { ok: true, id: suggestion.page, entry: null, stale: true }; }
        throw error;
      }
      if (!applied.ok) {
        if (applied.reason === "stale") { close("stale"); return { ok: true, id: suggestion.page, entry: null, stale: true }; }
        throw new Refused("changed", "The page changed since; read it again");
      }
      close("accepted");
      return { ok: true, id: suggestion.page, entry: applied.entry ?? null };
    }
    case "move": {
      let moved: { id: string };
      try { moved = movePage(world, library, { id: suggestion.page, parent: suggestion.under || null }); } catch (error) {
        if (error instanceof LibraryError) { close("stale"); return { ok: true, id: suggestion.page, entry: null, stale: true }; }
        throw error;
      }
      const entry = world.db.prepare("SELECT id FROM note_history WHERE page = ? AND kind = 'rename' ORDER BY at DESC, rowid DESC LIMIT 1").get(moved.id)?.id as string | undefined;
      close("accepted");
      return { ok: true, id: moved.id, entry: entry ?? null };
    }
    case "remember": {
      const about = aboutOf(library, locale);
      const read = library.read(about);
      if (read && keptRow(world, about)?.fp !== read.fp) throw editedOutside();
      // The line it was to replace may have gone or changed since: then the fact is one more line.
      const old = (suggestion.find && read && readKept(read.text).lines.find((line) => line.text === suggestion.find)) || null;
      const answer = writeFact(world, library, about, read, { fact: suggestion.replace!, label: suggestion.sources[0]?.label ?? suggestion.reason, old }, { actor: "user", why: "suggestion.accepted", extra: { suggestion: id } }, locale);
      if (!answer.ok) throw editedOutside();
      close("accepted");
      return { ok: true, id: about, entry: answer.entry };
    }
  }
}
