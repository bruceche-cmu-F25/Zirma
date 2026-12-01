/** 串起来 (docs/design/notes-study.md 5): choose some pages (⌘-click in the tree, or a page with the pages under it),
 * talk about them in Zirma's panel, and save the conversation as a page of your own.
 *
 * - The pages chosen in the tree are this window's alone until the user presses 串起来: then the scope goes into the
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

interface Active { scope: Scope; name: string; parent: string | null; conversation: string | null }

/** The name a set of pages goes by: the page they are all under, else the one page, else the first and how many more. */
function nameOf(pages: readonly NotePage[], ids: readonly string[]): { name: string; parent: string | null } {
  const parents = ids.map((id) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : ""));
  // The deepest page every chosen page is in or under, if any.
  let common: string | null = parents[0] ?? "";
  for (const id of ids) while (common && !(id === common || id.startsWith(`${common}/`))) common = common.includes("/") ? common.slice(0, common.lastIndexOf("/")) : "";
  if (ids.length === 1 || (common && ids.includes(common))) {
    const top = common && ids.includes(common) ? common : ids[0];
    return { name: pages.find((page) => page.id === top)?.title ?? top.split("/").pop()!, parent: common && ids.includes(common) ? common : top.includes("/") ? top.slice(0, top.lastIndexOf("/")) : null };
  }
  if (common) return { name: pages.find((page) => page.id === common)?.title ?? common.split("/").pop()!, parent: common };
  const first = pages.find((page) => page.id === ids[0])?.title ?? ids[0].split("/").pop()!;
  return { name: t("notes.connect.andMore", { title: first, n: count(ids.length - 1) }), parent: null };
}

export function useConnect({ pages, line, library, notes, connects, onOpen }: {
  /** The user's pages (not Zirma's). */
  pages: readonly NotePage[];
  line: PageLine | undefined;
  library: string | undefined;
  notes: NotesAddresses;
  connects: readonly ConnectState[];
  onOpen(page: string): void;
}) {
  const tell = useTell();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [active, setActive] = useState<Active | null>(null);
  const [saving, setSaving] = useState(false);
  /** The save this window started, so its line shows here. */
  const [mine, setMine] = useState<string | null>(null);

  const choose = useCallback((id: string) => setChosen((was) => {
    const next = new Set(was);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);

  const end = useCallback(() => { setActive(null); setChosen(new Set()); line?.attach(null); }, [line]);

  const start = useCallback((ids: readonly string[]) => {
    if (!line || !ids.length) return;
    if (ids.length > MOST) { tell.say({ text: t("notes.connect.tooMany", { n: count(MOST) }) }); return; }
    const { name, parent } = nameOf(pages, ids);
    const scope: Scope = { title: t("notes.connect.title", { title: name }), pages: [...ids] };
    talking.current = null;
    setActive({ scope, name, parent, conversation: null });
    setChosen(new Set(ids));
  }, [line, pages, tell]);

  /** A page and every page under it. */
  const startWith = useCallback((id: string) => start(pages.filter((page) => page.id === id || page.id.startsWith(`${id}/`)).map((page) => page.id)), [pages, start]);

  // The scope sits in the bar under the page while the conversation is on: each question goes to it. `line` is a new
  // object on every turn, so it is read through a ref; the bar is set again only when the scope or conversation does.
  const lineNow = useRef(line);
  lineNow.current = line;
  const attached = useRef(false);
  const talking = useRef<string | null>(null);
  const scope = active?.scope, name = active?.name;
  useEffect(() => {
    const line = lineNow.current;
    if (!line || !scope || !name) { attached.current = false; return; }
    attached.current = true;
    line.attach({
      key: "connect",
      label: t("notes.connect.label", { title: name, n: count(scope.pages.length) }),
      placeholder: t("notes.connect.placeholder"),
      chips: [t("notes.connect.chip.overview"), t("notes.connect.chip.teach"), t("notes.connect.chip.quiz")],
      stays: true,
      send: async (text) => {
        const conversation = await line.talk(text, { conversation: talking.current, scope });
        talking.current = conversation;
        setActive((was) => (was && was.scope === scope ? { ...was, conversation } : was));
      },
    });
    // Put in the bar once per scope, not again when the conversation starts: putting it there closes the panel the
    // answer is in (the bar takes the panel's place), so the conversation it goes on with is read through `talking`.
  }, [scope, name]);
  // Taken out of the bar (its ×, another page): the conversation goes on in the panel, the scope leaves this page.
  // Only once the bar has shown it: right after it is put there, the bar has not drawn it yet.
  const shown = useRef(false);
  useEffect(() => {
    if (!active || !line) { shown.current = false; return; }
    if (line.about === "connect") { shown.current = true; return; }
    if (attached.current && shown.current) { attached.current = false; shown.current = false; setActive(null); setChosen(new Set()); }
  }, [line?.about, active, line]);

  const save = useCallback(async (input: { title: string; parent: string | null; ask: string }) => {
    if (!active?.conversation || !library) return;
    const go = async () => {
      const answer = await notes.connectSave({ library, conversation: active.conversation!, pages: active.scope.pages, title: input.title, parent: input.parent, ...(input.ask.trim() ? { ask: input.ask.trim() } : {}) });
      if (!answer.ok) { tell.say({ text: t(`notes.connect.refused.${answer.reason}`) }); return; }
      setSaving(false);
      setMine(answer.id);
    };
    await go().catch((error: unknown) => tell.failed(error, { retry: () => void go() }));
  }, [active, library, notes, tell]);

  const state = connects.find((one) => one.id === mine) ?? null;

  /** The bar at the top of the tree. */
  const bar: ReactNode = active ? (
    <div className="nt-connect-bar" role="group" aria-label={active.scope.title}>
      <span><Icon name="link" />{t("notes.connect.label", { title: active.name, n: count(active.scope.pages.length) })}</span>
      <button type="button" className="nt-btn nt-pri" disabled={!active.conversation} title={active.conversation ? undefined : t("notes.connect.first")} onClick={() => setSaving(true)}>{t("notes.connect.save")}</button>
      <button type="button" className="nt-btn" onClick={end}>{t("notes.connect.end")}</button>
    </div>
  ) : chosen.size ? (
    <div className="nt-connect-bar" role="group" aria-label={t("notes.connect.chosen", { n: count(chosen.size) })}>
      <span>{t("notes.connect.chosen", { n: count(chosen.size) })}</span>
      <button type="button" className="nt-btn nt-pri" onClick={() => start([...chosen])}>{t("notes.connect.go")}</button>
      <button type="button" className="nt-btn" onClick={() => setChosen(new Set())}>{t("common.cancel")}</button>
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
        {state.state === "done" && state.page && <button type="button" className="nt-btn nt-pri" onClick={() => onOpen(state.page!)}>{t("notes.connect.open")}</button>}
        {state.state !== "running" && <button type="button" className="nt-ib" onClick={() => setMine(null)} aria-label={t("common.close")}><Icon name="close" /></button>}
      </div>
    </div>
  ) : null;

  const card: ReactNode = saving && active ? <SaveCard pages={pages} active={active} onClose={() => setSaving(false)} onSave={save} /> : null;

  return { chosen, choose, start, startWith, active, end, bar, status, card };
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
        <Select label={t("notes.import.under")} value={parent} options={options} onChange={setParent} className="nt-import-where" />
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
