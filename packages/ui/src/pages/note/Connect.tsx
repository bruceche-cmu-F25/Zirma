/** 规整 (docs/design/notes-study.md 5): choose some pages (⌘-click in the tree, or a page with the pages under it),
 * talk about them in Zirma's panel, and save the conversation as a page of your own.
 *
 * - The pages chosen in the tree are this window's alone until the user presses 规整: then the scope goes into the
 *   bar under the page (shell/about.ts), with three sample questions, and every question asked there goes to one
 *   conversation that keeps that scope (core keeps it on the conversation).
 * - The bar at the top of the tree says what is going on and holds 存成一页: a card over the blurred page asks the
 *   name, where, and what the page should be; the home node makes it in the background (modules/notes connect.ts).
 * - A save in progress or just done has its line there too, with the page to open. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ConnectState, NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import type { PageLine, Scope } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { Select } from "../../shell/Select.tsx";
import { useTell } from "../../shell/Tell.tsx";
import type { NotesAddresses } from "./addresses.ts";
import { count } from "./Tidy.tsx";

/** The most pages one conversation is about (core SCOPE_PAGES). */
const MOST = 200;

/** What 规整 is about on this page: pages chosen and started on, before their first question (`conversation` null),
 * or the open conversation's own scope. */
interface Active { scope: Scope; name: string; parent: string | null; conversation: string | null }

/** The name a set of pages goes by, and where a page saved from them goes by default: the deepest page all of them are
 * or are under (one of them, or the page above them); for one page, that page and the page above it; with nothing in
 * common, the first and how many more, at the top. */
function nameOf(pages: readonly NotePage[], ids: readonly string[]): { name: string; parent: string | null } {
  const titleOf = (id: string) => pages.find((page) => page.id === id)?.title ?? id.split("/").pop()!;
  const above = (id: string) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : "");
  let common = ids[0] ?? "";
  for (const id of ids) while (common && !(id === common || id.startsWith(`${common}/`))) common = above(common);
  if (!common) return { name: t("notes.connect.andMore", { title: titleOf(ids[0]), n: count(ids.length - 1) }), parent: null };
  return { name: titleOf(common), parent: ids.length === 1 ? above(common) || null : common };
}

/** The scope's identity: the same pages under the same name are the same scope, whichever object carries them. */
const keyOf = (scope: Scope | undefined) => (scope ? `${scope.title}\n${scope.pages.join("\n")}` : "");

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
  /** Started here and not asked yet; once asked, the conversation carries the scope (`line.scoped`). */
  const [pending, setPending] = useState<Active | null>(null);
  const [saving, setSaving] = useState(false);
  /** The save this window started, so its line shows here. */
  const [mine, setMine] = useState<string | null>(null);

  // What it is about: the conversation open in the panel, when it has a scope, else what was just started here.
  const scoped = line?.scoped ?? null;
  const fromConversation = scoped ? { scope: scoped.scope, ...nameOf(pages, scoped.scope.pages), conversation: scoped.conversation } : null;
  const active: Active | null = pending && (!fromConversation || keyOf(fromConversation.scope) !== keyOf(pending.scope)) ? pending : fromConversation;
  // The first answer is in: from here on the conversation is what holds the scope.
  useEffect(() => { if (pending && fromConversation && keyOf(fromConversation.scope) === keyOf(pending.scope)) setPending(null); }, [pending, fromConversation]);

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

  /** 结束: the scope leaves this page, and the conversation leaves the panel, so the next question is a new one (core
   * would keep any later turn of it to these pages). The conversation itself stays, in the chats list. */
  const end = useCallback(() => {
    setPending(null);
    setChosen(new Set());
    if (lineNow.current?.scoped) lineNow.current.leave(); else lineNow.current?.attach(null);
  }, []);

  const start = useCallback((ids: readonly string[]) => {
    if (!line || !ids.length) return;
    if (ids.length > MOST) { tell.say({ text: t("notes.connect.tooMany", { n: count(MOST) }) }); return; }
    const { name, parent } = nameOf(pages, ids);
    const scope: Scope = { title: t("notes.connect.title", { title: name }), pages: [...ids] };
    // Leaving whatever conversation is open: this one starts with its first question.
    if (line.scoped) line.leave();
    setPending({ scope, name, parent, conversation: null });
    setChosen(new Set());
    setChoosing(false);
  }, [line, pages, tell]);

  /** A page and every page under it. */
  const startWith = useCallback((id: string) => start(pages.filter((page) => page.id === id || page.id.startsWith(`${id}/`)).map((page) => page.id)), [pages, start]);

  // The scope sits in the bar under the page while it is on: each question there goes to its conversation. `line` is
  // a new object on every turn, so it is read through a ref, and the bar is set again only when the scope changes.
  // Started here, the bar comes up for the first question; a conversation opened with its scope (from the panel, the
  // chats list) leaves the panel where it is.
  const lineNow = useRef(line);
  lineNow.current = line;
  const conversationNow = useRef<string | null>(null);
  conversationNow.current = active?.conversation ?? null;
  const attached = useRef(false);
  const scopeKey = keyOf(active?.scope);
  const activeNow = useRef(active);
  activeNow.current = active;
  useEffect(() => {
    const line = lineNow.current, now = activeNow.current;
    if (!line || !now) { attached.current = false; return; }
    const scope = now.scope;
    attached.current = true;
    line.attach({
      key: "connect",
      // Short: the bar under the page has little room (on a phone, a few characters); the full name is in the bar above.
      label: t("notes.connect.short", { n: count(scope.pages.length) }),
      placeholder: t("notes.connect.placeholder"),
      chips: [t("notes.connect.chip.overview"), t("notes.connect.chip.teach"), t("notes.connect.chip.quiz")],
      stays: true,
      sticky: true,
      send: async (text) => { await line.talk(text, { conversation: conversationNow.current, scope }); },
    }, { show: !now.conversation });
  }, [scopeKey]);
  // Taken out of the bar with its ×: the same as 结束. Only once the bar has shown it (right after it is put there, the
  // bar has not drawn it yet).
  const shown = useRef(false);
  useEffect(() => {
    if (!active || !line) { shown.current = false; return; }
    if (line.about === "connect") { shown.current = true; return; }
    if (attached.current && shown.current) { attached.current = false; shown.current = false; end(); }
  }, [line?.about, active, line, end]);

  const save = useCallback(async (input: { title: string; parent: string | null; ask: string }) => {
    if (!active?.conversation || !library) return;
    const conversation = active.conversation, scope = active.scope;
    const go = async () => {
      const answer = await notes.connectSave({ library, conversation, pages: scope.pages, title: input.title, parent: input.parent, ...(input.ask.trim() ? { ask: input.ask.trim() } : {}) });
      if (!answer.ok) { tell.say({ text: t(`notes.connect.refused.${answer.reason}`) }); return; }
      setSaving(false);
      setMine(answer.id);
    };
    await go().catch((error: unknown) => tell.failed(error, { retry: () => void go() }));
  }, [active, library, notes, tell]);

  const state = connects.find((one) => one.id === mine) ?? null;
  /** The save that failed, asked again as it was; its line follows the new one. */
  const retry = useCallback(async (id: string) => {
    const go = async () => {
      const answer = await notes.connectRetry(id);
      if (!answer.ok) { tell.say({ text: t(`notes.connect.refused.${answer.reason}`) }); return; }
      setMine(answer.id);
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
      <button type="button" className="nt-btn nt-pri" disabled={!active.conversation} onClick={() => setSaving(true)}>{t("notes.connect.save")}</button>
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
    <div className="nt-tidy" role="group" aria-label={t("notes.connect.save")} data-kind={`connect-${state.state}`}>
      <Icon name="zirma" />
      <p className="nt-tidy-said">{state.state === "running"
        ? <span className="nt-tidy-busy" role="status">{t("notes.connect.saving", { title: state.title })}</span>
        : state.state === "done" ? `${t("notes.connect.saved", { title: state.title })}${state.dropped ? ` · ${t("notes.connect.dropped", { n: count(state.dropped) })}` : ""}`
        : t("notes.connect.failed")}</p>
      <div className="nt-tidy-acts">
        {state.state === "done" && state.page && state.page !== at && <button type="button" className="nt-btn nt-pri" onClick={() => onOpen(state.page!)}>{t("notes.connect.open")}</button>}
        {state.state === "failed" && <button type="button" className="nt-btn nt-pri" onClick={() => void retry(state.id)}>{t("notes.batch.retry")}</button>}
        {state.state !== "running" && <button type="button" className="nt-ib" onClick={() => setMine(null)} aria-label={t("common.close")}><Icon name="close" /></button>}
      </div>
    </div>
  ) : null;

  const card: ReactNode = saving && active ? <SaveCard pages={pages} active={active} onClose={() => setSaving(false)} onSave={save} /> : null;

  // The tree marks the pages it is about while it is on, else the ones being chosen.
  const marked: ReadonlySet<string> = active ? new Set(active.scope.pages) : chosen;
  // While choosing, a click on a page picks it (no key held): the tree marks each page with a box to tick.
  return { chosen: marked, choosing: choosing && !active, choose, pick, start, startWith, active, end, bar, status, card };
}

function SaveCard({ pages, active, onClose, onSave }: {
  pages: readonly NotePage[]; active: Active; onClose(): void; onSave(input: { title: string; parent: string | null; ask: string }): Promise<void>;
}) {
  const [title, setTitle] = useState(t("notes.connect.pageName", { title: active.name }));
  const [parent, setParent] = useState(active.parent ?? "");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const options = [{ value: "", label: t("notes.import.top") }, ...pages.filter((page) => page.file !== false).map((page) => ({ value: page.id, label: page.id.split("/").join(" / ") }))];
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-import nt-connect-save" role="dialog" aria-label={t("notes.connect.save")}>
        <div className="nt-slide-head">
          <b>{t("notes.connect.save")}</b>
          <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.cancel")}><Icon name="close" /></button>
        </div>
        <label className="nt-import-lab" htmlFor="nt-connect-name">{t("notes.connect.name")}</label>
        <input id="nt-connect-name" className="nt-connect-name" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        <label className="nt-import-lab">{t("notes.import.under")}</label>
        <Select label={t("notes.import.under")} value={parent} options={options} onChange={setParent} className="nt-import-where"
          search={{ placeholder: t("notes.import.find"), none: t("notes.import.findNone") }} />
        <label className="nt-import-lab" htmlFor="nt-connect-ask">{t("notes.connect.ask")}</label>
        <textarea id="nt-connect-ask" className="nt-import-urls nt-connect-ask" rows={2} value={ask} maxLength={2000} placeholder={t("notes.connect.askHint")} onChange={(event) => setAsk(event.target.value)} />
        <div className="nt-batch-foot">
          <span>{t("notes.connect.note")}</span>
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="nt-btn nt-pri" disabled={!title.trim() || busy}
            onClick={() => { setBusy(true); void onSave({ title: title.trim(), parent: parent || null, ask }).finally(() => setBusy(false)); }}>{t("notes.connect.saveBtn")}</button>
        </div>
      </div>
    </Pop>
  );
}
