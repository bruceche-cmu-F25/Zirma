/** 规整 (docs/design/notes-study.md 5): choose some pages (⌘-click in the tree, or a page with the pages under it),
 * talk about them in Zirma's panel, and save the conversation as a page of your own.
 *
 * - The pages chosen in the tree are this window's alone until the user presses 规整: then they are the pages the
 *   next question is about, as if picked with the 「页」 button in the input (notes-agent.md §3.5, shell/pagePick.ts),
 *   shown there as chips; the question goes to a conversation that keeps them (core keeps them on the conversation).
 * - The bar at the top of the tree says what is going on and holds 存成一页: a card over the blurred page asks the
 *   name, where, and what the page should be; the home node makes it in the background (modules/notes connect.ts).
 *   With a page of the user's open, 整理进这一页 too (notes-agent.md §3.5): the same card asks only what is wanted,
 *   and what the conversation adds goes at that page's end through the one guarded write (modules/notes put.ts).
 * - A save in progress or just done has its line there too, with the page to open. */
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { ConnectState, NotePage } from "@zirma/module-notes/types";
import { failureKind } from "../../failure.ts";
import { t, type Key } from "../../i18n/index.ts";
import type { PageLine, Scope } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { Select } from "../../shell/Select.tsx";
import { useTell, type Tell } from "../../shell/Tell.tsx";
import { notesReason, type NotesAddresses } from "./addresses.ts";
import { Slip } from "./Slip.tsx";
import { count } from "./Tidy.tsx";

/** The most pages one conversation is about (core SCOPE_PAGES). */
const MOST = 200;

/** What 规整 is about on this page: pages picked for the next question, before their first question
 * (`conversation` null), or the open conversation's own scope. */
export interface Active { scope: Scope; name: string; parent: string | null; conversation: string | null }

/** 「记进笔记」 (notes-study.md 5.3): a conversation saved as a new page of the user's, the run that writes it started;
 * `done` hears which. A refusal is said in the bottom line; a failure there too, with a way to ask again. Saved from
 * the notes' own list, and from a conversation on a goal's desk (TalkSheet.tsx). */
/** Why a save was refused, in the notes' words for it (the notes moved, the conversation has no answer yet…). */
const REFUSED: Partial<Record<string, Key>> = {
  library: "notes.connect.refused.library", conversation: "notes.connect.refused.conversation", pages: "notes.connect.refused.pages",
  parent: "notes.connect.refused.parent", not_failed: "notes.connect.refused.not_failed", title: "notes.connect.refused.title", into: "notes.connect.refused.into",
};
/** A save refused for one of those reasons is said in its words (and answers null); anything else is thrown on, to
 * be said with a way to ask again. */
const refusedSave = (tell: Tell) => (error: unknown): null => {
  const words = failureKind(error) === "refused" ? REFUSED[notesReason(error) ?? ""] : undefined;
  if (!words) throw error;
  tell.say({ text: t(words) });
  return null;
};

export async function saveTalk(notes: NotesAddresses, tell: Tell, body: { library: string; conversation: string; pages: string[]; title: string; parent: string | null; ask: string; into?: string }, done: (id: string) => void): Promise<void> {
  const { ask, into, ...rest } = body;
  const go = async () => {
    const answer = await notes.connectSave({ ...rest, ...(ask.trim() ? { ask: ask.trim() } : {}), ...(into ? { into } : {}) }).catch(refusedSave(tell));
    if (answer) done(answer.id);
  };
  await go().catch((error: unknown) => tell.failed(error, { retry: () => void go() }));
}

/** The name a set of pages goes by, and where a page saved from them goes by default: the deepest page all of them are
 * or are under (one of them, or the page above them); for one page, that page and the page above it; with nothing in
 * common, the first and how many more, at the top. */
export function nameOf(pages: readonly NotePage[], ids: readonly string[]): { name: string; parent: string | null } {
  const titleOf = (id: string) => pages.find((page) => page.id === id)?.title ?? id.split("/").pop()!;
  const above = (id: string) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : "");
  let common = ids[0] ?? "";
  for (const id of ids) while (common && !(id === common || id.startsWith(`${common}/`))) common = above(common);
  if (!common) return { name: t("notes.connect.andMore", { title: titleOf(ids[0]), n: count(ids.length - 1) }), parent: null };
  return { name: titleOf(common), parent: ids.length === 1 ? above(common) || null : common };
}

/** The scope's identity: the same pages under the same name are the same scope, whichever object carries them. */
/** What a conversation about these pages is called. */
export const scopeTitle = (pages: readonly NotePage[], ids: readonly string[]) => t("notes.connect.title", { title: nameOf(pages, ids).name });

export function useConnect({ pages, line, library, notes, connects, at, onOpen }: {
  /** The user's pages (not Zirma's). */
  pages: readonly NotePage[];
  line: PageLine | undefined;
  library: string | undefined;
  notes: NotesAddresses;
  connects: readonly ConnectState[];
  /** The page open now. */
  at: string | null;
  onOpen(page: string): void;
}) {
  const tell = useTell();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  /** The save card is open: for a new page, or into the open page. */
  const [saving, setSaving] = useState<false | "page" | "into">(false);
  /** The save this window started, so its line shows here. */
  const [mine, setMine] = useState<string | null>(null);

  // What it is about: the conversation open in the panel, when it has a scope, else the pages picked for the next
  // question once 规整 was started here (pages brought into one question with the 「页」 button show only in the input,
  // until it is asked).
  const scoped = line?.scoped ?? null;
  const picked = line?.picked ?? [];
  const [startedHere, setStartedHere] = useState(false);
  if (startedHere && !picked.length) setStartedHere(false);
  const active: Active | null = scoped ? { scope: scoped.scope, ...nameOf(pages, scoped.scope.pages), conversation: scoped.conversation }
    : startedHere && picked.length ? { scope: { title: scopeTitle(pages, picked), pages: [...picked] }, ...nameOf(pages, picked), conversation: null } : null;

  /** Choosing pages to 规整: started from the 规整 row (a click on a page then picks it), or by ⌘/Ctrl-clicking one. */
  const [choosing, setChoosing] = useState(false);
  /** The 规整 bar lists the pages it is about. */
  const [showPages, setShowPages] = useState(false);
  const choose = useCallback((id: string) => {
    setChoosing(true);
    setChosen((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  /** The 规整 row: choosing begins with the page that is open, when it is one of the user's. */
  const pick = useCallback((open: string | null) => {
    setChoosing(true);
    setChosen(open && pages.some((page) => page.id === open) ? new Set([open]) : new Set());
  }, [pages]);
  const stopChoosing = useCallback(() => { setChoosing(false); setChosen(new Set()); }, []);

  /** 结束: the pages leave the input, and the conversation leaves the panel, so the next question is a new one (core
   * would keep any later turn of it to these pages). The conversation itself stays, in the chats list. */
  const lineNow = useRef(line);
  lineNow.current = line;
  const end = useCallback(() => {
    setChosen(new Set());
    setStartedHere(false);
    lineNow.current?.pick(null);
    if (lineNow.current?.scoped) lineNow.current.leave();
  }, []);

  const start = useCallback((ids: readonly string[]) => {
    if (!line || !ids.length) return;
    if (ids.length > MOST) { tell.say({ text: t("notes.connect.tooMany", { n: count(MOST) }) }); return; }
    // Leaving whatever conversation is open: this one starts with its first question, asked in the input.
    if (line.scoped) line.leave();
    line.pick(ids);
    setStartedHere(true);
    line.focus();
    setChosen(new Set());
    setChoosing(false);
  }, [line, tell]);

  /** A page and every page under it. */
  const startWith = useCallback((id: string) => start(pages.filter((page) => page.id === id || page.id.startsWith(`${id}/`)).map((page) => page.id)), [pages, start]);

  /** The open page, when it is one of the user's: what 整理进这一页 puts the conversation into. */
  const into = at && pages.some((page) => page.id === at && page.file !== false) ? pages.find((page) => page.id === at)! : null;

  const save = useCallback(async (input: { title: string; parent: string | null; ask: string; into?: string }) => {
    if (!active?.conversation || !library) return;
    await saveTalk(notes, tell, { library, conversation: active.conversation, pages: active.scope.pages, ...input }, (id) => { setSaving(false); setMine(id); });
  }, [active, library, notes, tell]);

  const state = connects.find((one) => one.id === mine) ?? null;
  /** The save that failed, asked again as it was; its line follows the new one. */
  const retry = useCallback(async (id: string) => {
    const go = async () => {
      const answer = await notes.connectRetry(id).catch(refusedSave(tell));
      if (answer) setMine(answer.id);
    };
    await go().catch((error: unknown) => tell.failed(error, { retry: () => void go() }));
  }, [notes, tell]);

  /** The bar at the top of the tree. */
  const bar: ReactNode = active ? (
    <div className="nt-connect-bar" role="group" aria-label={active.scope.title}>
      {/* The name, kept to two lines; a click on it shows which pages it is about, each one to open. */}
      <button type="button" className="nt-connect-name" aria-expanded={showPages} title={active.scope.title} onClick={() => setShowPages((was) => !was)}>
        <Icon name="link" /><span>{t("notes.connect.label", { title: active.name, n: count(active.scope.pages.length) })}</span>
      </button>
      {showPages && (
        <ul className="nt-connect-pages">
          {[...active.scope.pages].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((id) => <li key={id}><button type="button" onClick={() => onOpen(id)}>{pages.find((page) => page.id === id)?.title ?? id.split("/").pop()}</button></li>)}
        </ul>
      )}
      {/* What to do next: before the first question there is nothing to save yet. */}
      <p className="nt-connect-next">{t(active.conversation ? "notes.connect.nextSave" : "notes.connect.nextAsk")}</p>
      <button type="button" className="nt-btn nt-pri" disabled={!active.conversation} onClick={() => setSaving("page")}>{t("notes.connect.save")}</button>
      {into && <button type="button" className="nt-btn" disabled={!active.conversation} onClick={() => setSaving("into")}>{t("notes.connect.into")}</button>}
      <button type="button" className="nt-btn" onClick={end}>{t("notes.connect.end")}</button>
    </div>
  ) : choosing ? (
    <div className="nt-connect-bar" role="group" aria-label={t("notes.connect.chosen", { n: count(chosen.size) })}>
      <span><Icon name="link" />{chosen.size ? t("notes.connect.chosen", { n: count(chosen.size) }) : t("notes.connect.choosing")}</span>
      <button type="button" className="nt-btn nt-pri" disabled={!chosen.size} onClick={() => start([...chosen])}>{t("notes.connect.go")}</button>
      <button type="button" className="nt-btn" onClick={stopChoosing}>{t("common.cancel")}</button>
    </div>
  ) : null;

  /** The line for the save this window started: being made, made (with the page), or not made. */
  const status: ReactNode = state ? (
    <Slip kind={`connect-${state.state}`} label={t("notes.connect.save")} busy={state.state === "running"}
      said={state.state === "running" ? t(state.into ? "notes.connect.putting" : "notes.connect.saving", { title: state.title })
        : state.state === "done" ? `${t(state.into ? "notes.connect.put" : "notes.connect.saved", { title: state.title })}${state.dropped ? ` · ${t("notes.connect.dropped", { n: count(state.dropped) })}` : ""}`
        : t(state.into ? "notes.connect.putFailed" : "notes.connect.failed")}
      acts={<>
        {state.state === "done" && state.page && state.page !== at && <button type="button" className="nt-btn nt-pri" onClick={() => onOpen(state.page!)}>{t("notes.connect.open")}</button>}
        {state.state === "failed" && <button type="button" className="nt-btn nt-pri" onClick={() => void retry(state.id)}>{t("notes.batch.retry")}</button>}
        {state.state !== "running" && <button type="button" className="nt-ib" onClick={() => setMine(null)} aria-label={t("common.close")}><Icon name="close" /></button>}
      </>} />
  ) : null;

  const card: ReactNode = saving && active ? <SaveCard pages={pages} active={active} into={saving === "into" ? into : null} onClose={() => setSaving(false)} onSave={save} /> : null;

  // The tree marks the pages it is about while it is on, else the ones being chosen.
  const marked: ReadonlySet<string> = active ? new Set(active.scope.pages) : chosen;
  // While choosing, a click on a page picks it (no key held): the tree marks each page with a box to tick.
  return { chosen: marked, choosing: choosing && !active, choose, pick, start, startWith, active, end, bar, status, card };
}

/** The card that saves the conversation: as a new page (name, where, what it should be), or into the open page (only
 * what it should be). */
export function SaveCard({ pages, active, into, onClose, onSave }: {
  pages: readonly NotePage[]; active: Active; into: NotePage | null; onClose(): void; onSave(input: { title: string; parent: string | null; ask: string; into?: string }): Promise<void>;
}) {
  const [title, setTitle] = useState(t("notes.connect.pageName", { title: active.name }));
  const [parent, setParent] = useState(active.parent ?? "");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const options = [{ value: "", label: t("notes.import.top") }, ...pages.filter((page) => page.file !== false).map((page) => ({ value: page.id, label: page.id.split("/").join(" / ") }))];
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-import nt-connect-save" role="dialog" aria-label={t(into ? "notes.connect.into" : "notes.connect.save")}>
        <div className="nt-slide-head">
          <b>{into ? t("notes.connect.intoTitle", { title: into.title }) : t("notes.connect.save")}</b>
          <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.cancel")}><Icon name="close" /></button>
        </div>
        {into ? <p className="nt-connect-intro">{t("notes.connect.intoSaid")}</p> : <>
          <label className="nt-import-lab" htmlFor="nt-connect-name">{t("notes.connect.name")}</label>
          <input id="nt-connect-name" className="nt-connect-name" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
          <label className="nt-import-lab">{t("notes.import.under")}</label>
          <Select label={t("notes.import.under")} value={parent} options={options} onChange={setParent} className="nt-import-where"
            search={{ placeholder: t("notes.import.find"), none: t("notes.import.findNone") }} />
        </>}
        <label className="nt-import-lab" htmlFor="nt-connect-ask">{t("notes.connect.ask")}</label>
        <textarea id="nt-connect-ask" className="nt-import-urls nt-connect-ask" rows={2} value={ask} maxLength={2000} placeholder={t(into ? "notes.connect.intoHint" : "notes.connect.askHint")} onChange={(event) => setAsk(event.target.value)} />
        <div className="nt-batch-foot">
          <span>{t("notes.connect.note")}</span>
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="nt-btn nt-pri" disabled={(!into && !title.trim()) || busy}
            onClick={() => { setBusy(true); void onSave({ title: into ? into.title : title.trim(), parent: into ? null : parent || null, ask, ...(into ? { into: into.id } : {}) }).finally(() => setBusy(false)); }}>{t(into ? "notes.connect.intoBtn" : "notes.connect.saveBtn")}</button>
        </div>
      </div>
    </Pop>
  );
}
