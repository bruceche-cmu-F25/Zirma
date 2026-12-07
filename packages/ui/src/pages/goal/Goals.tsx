/** The Goals mode (docs/design/goals.md 4.13; G1): one long-term goal at a time. The sidebar says which goal and
 * lists its three pages and the steps of the stage at hand; the page is the desk, the big picture or the route.
 * The desk is the folder's cover, its workbench (docs/design/workbench.md §4; W1): a page of the notes whose
 * components are laid out in three places.
 *
 * A goal is a folder of the notes. The big picture and the route are read from their pages by their headings and
 * shown as a board and as steps; changing them by hand is the notes' own editor on the same page. Nothing here asks
 * a model for anything yet, and nothing judges the user: a step is done when they say so. */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { GoalDetail, GoalOp, GoalsSnapshot, GoalStep, GoalSummary } from "@zirma/module-goals/types";
import type { NotePage, NotesSnapshot, PageDetail } from "@zirma/module-notes/types";
import type { Area } from "@zirma/protocol";
import { PickerPill } from "../../shell/AddBar.tsx";
import { useChanged } from "../../changed.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { refusal } from "../../failure.ts";
import { useClient } from "../../client.tsx";
import { intlLocale, t } from "../../i18n/index.ts";
import { Markdown } from "../../markdown/Markdown.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { NoteEditor, type EditorHandle, type SaveState } from "../note/NoteEditor.tsx";
import { WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { quietly } from "../../failure.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import "../../shell/side-tree.css";
import "../note/notes.css";
import "./goals.css";
import { stored, store } from "../../stored.ts";

type View = "desk" | "picture" | "route";
const VIEWS: readonly View[] = ["desk", "picture", "route"];
const VIEW_ICON: Record<View, IconName> = { desk: "desk", picture: "globe", route: "route" };
const PAGE = "goal.home";
const KEPT = "zirma.goal";

type Answer = { error?: string; code?: string; id?: string; page?: string; key?: string; entry?: string | null; ok?: boolean };
/** A goal op, answered with its result alone. */
const useOp = () => useOpAnswer<GoalOp, Answer>();

/** Where the address points: a goal and one of its pages (`<id>/route`), or the page for a new goal. */
function place(item: string | null): { goal: string | null; view: View } {
  if (!item || item === "new") return { goal: null, view: "desk" };
  const [goal, view] = item.split("/");
  return { goal: goal || null, view: VIEWS.includes(view as View) ? view as View : "desk" };
}

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** The last day of the month `months` from now: a deadline is a rough day, not an exact one. */
const monthEnd = (months: number, now = new Date()) => iso(new Date(now.getFullYear(), now.getMonth() + months + 1, 0));

/** A deadline in words: "the end of May" when it is a month's last day, the date otherwise; the year when it is not this one. */
function dateWord(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d), sameYear = y === new Date().getFullYear();
  if (new Date(y, m, 0).getDate() === d) return t(sameYear ? "goals.monthEnd" : "goals.monthEndYear", { m, y, month: date.toLocaleDateString(intlLocale(), { month: "long" }) });
  return date.toLocaleDateString(intlLocale(), sameYear ? { month: "long", day: "numeric" } : { year: "numeric", month: "long", day: "numeric" });
}
const objective = (goal: Pick<GoalSummary, "sentence" | "deadline">) => (goal.deadline ? t("goals.objective", { date: dateWord(goal.deadline), sentence: goal.sentence }) : goal.sentence);

/** The stage at hand: the first with a step not done yet; when every step is done, the last one that has steps. */
function stageAtHand(goal: GoalSummary) {
  const laidOut = goal.stages.filter((stage) => stage.steps.length);
  return laidOut.find((stage) => stage.steps.some((step) => !step.done)) ?? laidOut.at(-1) ?? null;
}

export function Goals({ snapshot, notes, modules, areas, item, go, side }: {
  snapshot: GoalsSnapshot | undefined;
  notes: NotesSnapshot | undefined;
  /** Every module's snapshot and the user's areas, for the components on a bench (note/widgets/world.ts). */
  modules: Readonly<Record<string, unknown>>;
  areas: readonly Area[];
  item: string | null;
  go(page: string, item?: string): void;
  side: HTMLElement | null;
}) {
  const api = useClient();
  const op = useOp();
  const goals = snapshot?.goals ?? [];
  // With nothing named in the address: back where this device last was, else the first goal, else a new one.
  const asked = item ?? (() => {
    const last = stored(KEPT);
    return last && goals.some((goal) => goal.id === place(last).goal) ? last : goals[0] ? `${goals[0].id}/desk` : "new";
  })();
  const { goal: goalId, view } = place(asked);
  const listed = goals.find((goal) => goal.id === goalId);

  const [detail, setDetail] = useState<GoalDetail | null>(null);
  /** Why the goal could not be read, while there is none to show (errors.md §4.4). */
  const [readFailed, setReadFailed] = useState<unknown>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [menu, setMenu] = useState(false);
  const [card, setCard] = useState(false);
  const [openTopic, setOpenTopic] = useState<string | null>(null);
  const [openStep, setOpenStep] = useState<string | null>(null);
  /** The page being written by hand, and the address it was opened at. */
  const [editing, setEditing] = useState<{ which: "picture" | "route"; page: PageDetail; at: string } | null>(null);
  const at = `${goalId}/${view}`;
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const tell = useTell();
  const act = useAct();
  const editor = useRef<EditorHandle>(null);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  // The goal as its files say it now; read again when the index says something about it changed.
  const stamp = JSON.stringify(listed ?? null);
  useEffect(() => {
    if (!goalId) { setDetail(null); return; }
    let alive = true;
    api.query<GoalDetail & { error?: string }>("goal.detail", { id: goalId }).then((found) => {
      if (!alive) return;
      setReadFailed(null);
      if (found.error) { setDetail(null); setGone(goalId); } else { setDetail(found); setGone(null); }
    }, (error: unknown) => { if (alive) setReadFailed(error); });
    return () => { alive = false; };
  }, [goalId, view, stamp, tick]);
  useEffect(() => { if (goalId) store(KEPT, `${goalId}/${view}`); }, [goalId, view]);
  // The address moved from under the editor (the browser's Back): the editor goes, and saves as it closes.
  if (editing && editing.at !== at) setEditing(null);
  // What was open in one goal means nothing in another (two routes may both have a step `s1`).
  if (useChanged(goalId)) { setOpenTopic(null); setOpenStep(null); }
  useEffect(() => {
    if (!menu) return;
    const away = (down: PointerEvent) => { if (!(down.target as HTMLElement).closest?.(".gl-pick-wrap")) setMenu(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [menu]);

  const goal = detail?.id === goalId ? detail : null;
  const shown: GoalSummary | null = goal ?? listed ?? null;
  const fresh = !goalId || gone === goalId;

  /** Leaves the editor, with its last words saved, before going anywhere else. */
  const closeEditor = async () => {
    if (!editing) return;
    await editor.current?.flush();
    setEditing(null);
    setSave({ kind: "saved" });
    reload();
  };
  const open = async (to: string) => { await closeEditor(); setMenu(false); go(PAGE, to); };
  const fail = (answer: Answer) => { if (answer.error) tell.failed(refusal(answer)); return !!answer.error; };

  const edit = act(async (which: "picture" | "route") => {
    if (!goal) return;
    const made = await op("goal.page", { id: goal.id, which });
    if (fail(made) || !made.page) return;
    const page = await api.query<PageDetail & { error?: string }>("note.page", { id: made.page });
    if (page.error) { tell.failed(refusal(page)); return; }
    setSave({ kind: "saved" });
    setEditing({ which, page, at });
  });
  const setDone = act(async (step: GoalStep, done: boolean) => {
    if (!goal) return;
    const answer = await op("goal.step", { id: goal.id, step: step.key, done });
    if (fail(answer)) return;
    // A step that just got its id is still the open one.
    if (openStep === step.key && answer.key) setOpenStep(answer.key);
    reload();
  });
  /** The page of the notes a link names, if there is one. */
  const linked = (target: string) => {
    const name = target.toLowerCase().replace(/\.md$/, "");
    return (notes?.pages ?? []).find((one) => one.id.toLowerCase() === name || one.title.toLowerCase() === name);
  };
  const exists = (target: string) => !!linked(target);

  /* ── The sidebar ── */
  const stage = shown ? stageAtHand(shown) : null;
  const sideEl = (
    <div className="st-list gl-side" data-k="violet">
      {!fresh && shown ? (
        <>
          <div className="gl-pick-wrap">
            <button type="button" className="gl-pick" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((was) => !was)} title={shown.sentence}>
              <Icon name="scope" /><span className="st-name">{shown.name}</span><Icon name="down" />
            </button>
            {menu && (
              <div className="gl-menu" role="menu" aria-label={t("page.goals")}>
                {goals.map((one) => (
                  <button type="button" key={one.id} role="menuitemradio" aria-checked={one.id === shown.id} onClick={() => void open(`${one.id}/desk`)}>
                    <span className="gl-ck">{one.id === shown.id && <Icon name="check" />}</span><span className="st-name">{one.name}</span>
                  </button>
                ))}
                <hr />
                <button type="button" role="menuitem" onClick={() => void open("new")}><span className="gl-ck"><Icon name="plus" /></span><span className="st-name">{t("goals.new")}</span></button>
              </div>
            )}
          </div>
          {VIEWS.map((one) => (
            <button type="button" key={one} className="st-node" aria-current={view === one ? "true" : undefined} onClick={() => void open(`${shown.id}/${one}`)}>
              <span className="st-space" /><Icon name={VIEW_ICON[one]} /><span className="st-name">{t(`goals.view.${one}`)}</span>
            </button>
          ))}
          {stage && (
            <>
              <p className="st-label"><span className="st-name">{t("goals.thisStage", { stage: stage.title })}</span></p>
              {stage.steps.map((step) => (
                <button type="button" key={step.key} className="st-node gl-side-step" data-done={step.done || undefined} title={t(step.done ? "goals.st.done" : "goals.st.none")}
                  onClick={() => { setOpenStep(step.key); void open(`${shown.id}/route`); }}>
                  <span className="st-space" /><Icon name={step.done ? "ringDone" : "ring"} /><span className="st-name">{step.title}</span>
                </button>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <p className="st-label">{t("page.goals")}</p>
          {goals.map((one) => (
            <button type="button" key={one.id} className="st-node" onClick={() => void open(`${one.id}/desk`)} title={one.sentence}>
              <span className="st-space" /><Icon name="scope" /><span className="st-name">{one.name}</span>
            </button>
          ))}
          <button type="button" className="st-node" aria-current="true"><span className="st-space" /><Icon name="plus" /><span className="st-name">{t("goals.new")}</span></button>
        </>
      )}
    </div>
  );

  /* ── The page ── */
  let body: ReactNode = null;
  if (fresh) {
    body = <NewGoal onMade={(id) => void open(`${id}/picture`)} onFailed={(error) => tell.failed(error)} />;
  } else if (!goal && readFailed) {
    body = <div className="gl-col"><ReadFailed error={readFailed} retry={reload} /></div>;
  } else if (goal && editing && editing.at === at) {
    const state = save.kind;
    body = (
      <div className="gl-col gl-edit">
        <header className="gl-head">
          <h2>{t(`goals.view.${editing.which}`)}</h2>
          <span className="gl-saved" data-state={state} role="status">{t(state === "saved" ? "goals.edit.saved" : state === "saving" ? "goals.edit.saving" : "goals.edit.unsaved")}</span>
          <button type="button" className="nt-btn nt-pri" onClick={() => void closeEditor()}>{t("goals.edit.done")}</button>
        </header>
        <p className="gl-hint">{t(`goals.${editing.which}.shape`)}</p>
        <SaveLines save={save} onTheirs={(current) => { editor.current?.load(current.text, current.fp); setSave({ kind: "saved" }); }} />
        <NoteEditor key={`${editing.page.library}:${editing.page.id}`} detail={editing.page} readOnly={false} handle={editor} onState={setSave}
          onLink={(target) => { const page = linked(target); if (page) void closeEditor().then(() => go("note.list", page.id)); }}
          exists={exists} onError={(message) => tell.say({ text: message })} />
      </div>
    );
  } else if (goal) {
    const head = (which: "picture" | "route", empty: boolean) => (
      <header className="gl-head">
        <h2>{t(`goals.view.${which}`)}</h2>
        {!empty && <button type="button" className="nt-btn" onClick={() => void edit(which)}><Icon name="write" />{t("goals.edit")}</button>}
      </header>
    );
    const blank = (which: "picture" | "route") => (
      <div className="gl-empty">
        <p className="gl-empty-title">{t(`goals.${which}.empty`)}</p>
        <p>{t(`goals.${which}.emptyHint`)}</p>
        <p className="gl-hint">{t(`goals.${which}.shape`)}</p>
        <button type="button" className="nt-btn nt-pri" onClick={() => void edit(which)}><Icon name="write" />{t("goals.write")}</button>
      </div>
    );
    const stepButton = (step: GoalStep) => (
      <button type="button" className={step.done ? "nt-btn" : "nt-btn nt-pri"} onClick={() => void setDone(step, !step.done)}>
        {!step.done && <Icon name="check" />}{t(step.done ? "goals.step.undo" : "goals.step.done")}
      </button>
    );
    if (view === "picture") {
      const { whole, parts, more } = goal.picture;
      const empty = !whole && !parts.length && !more.length;
      const picked = parts.flatMap((part, p) => part.topics.map((topic, i) => ({ key: `${p}:${i}`, part, topic }))).find((one) => one.key === openTopic);
      body = (
        <div className="gl-col gl-wide">
          {head("picture", empty)}
          {empty ? blank("picture") : (
            <>
              {whole && <Markdown className="gl-whole" text={whole} />}
              {parts.length > 0 && (
                <div className="gl-board">
                  {parts.map((part, p) => (
                    <section className="gl-part" key={p} aria-label={part.title || undefined}>
                      {part.title && <h3>{part.title}</h3>}
                      {part.line && <Markdown className="gl-line" text={part.line} />}
                      {part.topics.map((topic, i) => (
                        <button type="button" key={i} className="gl-row" aria-expanded={openTopic === `${p}:${i}`} onClick={() => setOpenTopic((was) => (was === `${p}:${i}` ? null : `${p}:${i}`))}>{topic.title}</button>
                      ))}
                    </section>
                  ))}
                </div>
              )}
              {picked && (
                <article className="gl-topic" aria-live="polite">
                  {picked.part.title && <p className="gl-over">{picked.part.title}</p>}
                  <h3>{picked.topic.title}</h3>
                  {picked.topic.body ? <Markdown text={picked.topic.body} /> : <p className="quiet">{t("goals.picture.noBody")}</p>}
                </article>
              )}
              {more.map((section, index) => (
                <section className="gl-more" key={index}>
                  {section.title && <h4>{section.title}</h4>}
                  {section.text && <Markdown text={section.text} />}
                </section>
              ))}
            </>
          )}
        </div>
      );
    } else if (view === "route") {
      const { intro, stages } = goal.route;
      const empty = !intro && !stages.length;
      body = (
        <div className="gl-col">
          {head("route", empty)}
          {empty ? blank("route") : (
            <>
              {intro && <Markdown className="gl-whole" text={intro} />}
              {stages.map((one, at) => (
                <section className="gl-stage" key={at} data-later={!one.steps.length || undefined}>
                  {one.title && <h3>{one.title}</h3>}
                  {one.note && <Markdown className="gl-line" text={one.note} />}
                  {one.steps.length > 0 && (
                    <ol className="gl-steps">
                      {one.steps.map((step) => (
                        <li key={step.key} data-done={step.done || undefined}>
                          <button type="button" className="gl-step" aria-expanded={openStep === step.key} onClick={() => setOpenStep((was) => (was === step.key ? null : step.key))}>
                            <Icon name={step.done ? "ringDone" : "ring"} /><span className="gl-step-name">{step.title}</span>
                            {step.done && <span className="gl-st">{t("goals.st.done")}</span>}
                          </button>
                          {openStep === step.key && (
                            <div className="gl-step-body">
                              {step.body && <Markdown text={step.body} />}
                              <div className="gl-acts">{stepButton(step)}</div>
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            </>
          )}
        </div>
      );
    } else {
      // The desk is the folder's cover (docs/design/workbench.md §4): a page of the notes, its components laid out.
      body = <Desk key={goal.id} goal={goal} mtime={(notes?.pages ?? []).find((one) => one.id === goal.pages.bench)?.mtime} linked={linked} onPage={(id) => go("note.list", id)} onMade={reload} />;
    }
  }
  const world = useMemo<WidgetWorld>(() => ({ pages: notes?.pages ?? [], modules, areas, open: (id) => go("note.list", id) }), [notes?.pages, modules, areas, go]);

  return (
    <section className="goals" data-k="violet" aria-label={t("page.goals")}>
      {side ? createPortal(sideEl, side) : <aside className="gl-side-here">{sideEl}</aside>}
      <div className="gl-main">
        {!fresh && shown && (
          <div className="gl-obj">
            <button type="button" className="gl-objb" onClick={() => setCard(true)} disabled={!goal} title={t("goals.obj.title")}>{objective(goal ?? shown)}</button>
          </div>
        )}
        <div className="gl-scroll"><WidgetWorldContext value={world}>{body}</WidgetWorldContext></div>
      </div>
      {card && goal && (
        <GoalCard goal={goal} onClose={() => setCard(false)} onSaved={reload} onFailed={(error) => tell.failed(error)}
          onRemoved={(entry) => {
            setCard(false);
            const name = goal.name, id = goal.id;
            const rest = goals.find((one) => one.id !== id);
            void open(rest ? `${rest.id}/desk` : "new");
            tell.say({ text: t("goals.removed", { name }), undo: entry ? () => void act(async () => { if (!fail(await op("goal.restore", { entry }))) go(PAGE, `${id}/desk`); })() : undefined });
          }} />
      )}
    </section>
  );
}

/** What is said above a page of the notes written here when a save did not go through: the file changed elsewhere
 * (the user chooses), or it was not saved. */
function SaveLines({ save, onTheirs }: { save: SaveState; onTheirs(current: { text: string; fp: string }): void }) {
  if (save.kind === "changed") {
    const current = save.current;
    return (
      <div className="nt-banner" role="alert">
        <span>{t("goals.edit.changed")}</span>
        {current && <button type="button" className="nt-btn" onClick={() => onTheirs(current)}>{t("goals.edit.theirs")}</button>}
      </div>
    );
  }
  return save.kind === "failed" || save.kind === "library" || save.kind === "unsaved" ? <p className="nt-banner" role="alert">{t("goals.edit.notSaved")}</p> : null;
}

/** A goal's desk: its folder's cover (docs/design/workbench.md §4), the page 工作台 in the notes' own editor, its
 * components in three places. 「原文」 shows the same page as the blocks it is, to change by hand. A folder with no
 * cover yet offers to set one up; nothing is written into the user's notes before they ask. */
function Desk({ goal, mtime, linked, onPage, onMade }: {
  goal: GoalDetail;
  /** When the cover's file last changed, as the notes' page list has it. */
  mtime: number | undefined;
  linked(target: string): NotePage | undefined;
  onPage(id: string): void;
  /** The cover was just made: the goal is read again. */
  onMade(): void;
}) {
  const api = useClient();
  const op = useOp();
  const tell = useTell();
  const act = useAct();
  const bench = goal.pages.bench;
  const [page, setPage] = useState<PageDetail | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [source, setSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const editor = useRef<EditorHandle>(null);
  const loadedAt = useRef(0);

  useEffect(() => {
    setPage(null);
    setFailed(null);
    if (!bench) return;
    let live = true;
    api.query<PageDetail & { error?: string }>("note.page", { id: bench }).then((found) => {
      if (!live) return;
      if (found.error) { setFailed(refusal(found)); return; }
      loadedAt.current = found.mtime;
      setPage(found);
    }, (error: unknown) => { if (live) setFailed(error); });
    return () => { live = false; };
  }, [api, bench, tries]);
  // Changed elsewhere (in the notes, by another device): taken in while nothing here is waiting to be saved.
  useEffect(() => {
    if (!bench || !page || mtime === undefined || mtime <= loadedAt.current) return;
    loadedAt.current = mtime;
    void quietly(api.query<PageDetail>("note.page", { id: bench }).then((found) => {
      if (found.fp === editor.current?.fp() || editor.current?.dirty()) return;
      editor.current?.load(found.text, found.fp);
    }), "refresh");
  }, [api, bench, page, mtime]);

  const make = act(async () => {
    setBusy(true);
    try {
      const made = await op("goal.page", { id: goal.id, which: "bench" });
      if (made.error) tell.failed(refusal(made)); else onMade();
    } finally { setBusy(false); }
  });

  if (!bench) {
    return (
      <div className="gl-col">
        <div className="gl-empty">
          <p className="gl-empty-title">{t("bench.none")}</p>
          <p>{t("bench.noneHint")}</p>
          <button type="button" className="nt-btn nt-pri" disabled={busy} onClick={() => void make()}><Icon name="desk" />{t("bench.make")}</button>
        </div>
      </div>
    );
  }
  if (!page) return failed ? <div className="gl-col"><ReadFailed error={failed} retry={() => setTries((n) => n + 1)} /></div> : null;
  return (
    <div className="gl-col gl-bench">
      <div className="gl-bench-top">
        <span className="gl-saved" data-state={save.kind} role="status">{save.kind === "saving" ? t("goals.edit.saving") : ""}</span>
        <button type="button" className="chip bench-as" aria-pressed={source} onClick={() => setSource((was) => !was)}><Icon name="code" />{t("bench.source")}</button>
      </div>
      <SaveLines save={save} onTheirs={(current) => { editor.current?.load(current.text, current.fp); setSave({ kind: "saved" }); }} />
      <NoteEditor key={`${page.library}:${page.id}`} detail={page} readOnly={false} mode={source ? "page" : "bench"} handle={editor} onState={setSave}
        onLink={(target) => { const to = linked(target); if (to) void editor.current?.flush().then(() => onPage(to.id)); }}
        exists={(target) => !!linked(target)} onError={(message) => tell.say({ text: message })} />
    </div>
  );
}

/** The page for a goal that does not exist yet: one question, and the user's own sentence as the answer. */
function NewGoal({ onMade, onFailed }: { onMade(id: string): void; onFailed(error: unknown): void }) {
  const op = useOp();
  const [sentence, setSentence] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const words = sentence.trim();
    if (!words || busy) return;
    setBusy(true);
    try {
      const made = await op("goal.create", { sentence: words });
      if (made.id) onMade(made.id); else onFailed(refusal(made));
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  return (
    <div className="gl-col gl-new">
      <h2>{t("goals.new.title")}</h2>
      <p>{t("goals.new.lead")}</p>
      <form onSubmit={(event) => void submit(event)}>
        <textarea value={sentence} rows={2} maxLength={500} autoFocus aria-label={t("goals.new.label")} placeholder={t("goals.new.placeholder")}
          onChange={(event) => setSentence(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
        <button type="submit" className="nt-btn nt-pri" disabled={!sentence.trim() || busy}>{t("goals.new.go")}</button>
      </form>
    </div>
  );
}

const PACES = [1, 2, 3, 4, 5, 6, 7];
const AHEAD = [3, 6, 12] as const;

/** The goal's card: what the user wants to reach and why, in their words; a deadline and a pace if they want them;
 * the folder's name. Every field is theirs: Zirma writes none of them. */
function GoalCard({ goal, onClose, onSaved, onRemoved, onFailed }: { goal: GoalDetail; onClose(): void; onSaved(): void; onRemoved(entry: string | null): void; onFailed(error: unknown): void }) {
  const op = useOp();
  const [sentence, setSentence] = useState(goal.sentence);
  const [why, setWhy] = useState(goal.why);
  const [deadline, setDeadline] = useState<string | null>(goal.deadline);
  const [pace, setPace] = useState<number | null>(goal.pace);
  const [name, setName] = useState(goal.name);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !sentence.trim() || !name.trim()) return;
    const patch = {
      ...(sentence.trim() !== goal.sentence ? { sentence: sentence.trim() } : {}),
      ...(why.trim() !== goal.why ? { why: why.trim() } : {}),
      ...(deadline !== goal.deadline ? { deadline } : {}),
      ...(pace !== goal.pace ? { pace } : {}),
      ...(name.trim() !== goal.name ? { name: name.trim() } : {}),
    };
    if (!Object.keys(patch).length) { onClose(); return; }
    setBusy(true);
    try {
      const answer = await op("goal.update", { id: goal.id, ...patch });
      if (answer.error) onFailed(refusal(answer)); else { onSaved(); onClose(); }
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try {
      const answer = await op("goal.remove", { id: goal.id });
      if (answer.error) onFailed(refusal(answer)); else onRemoved(answer.entry ?? null);
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("goals.card.label")}>
        <label className="gl-field">
          <span>{t("goals.card.goal")}</span>
          <textarea value={sentence} rows={2} maxLength={500} onChange={(event) => setSentence(event.target.value)} />
        </label>
        <label className="gl-field">
          <span>{t("goals.card.why")}</span>
          <textarea value={why} rows={4} maxLength={4000} placeholder={t("goals.card.whyHint")} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <div className="gl-field">
          <span>{t("goals.card.deadline")}</span>
          <div className="gl-chips">
            {AHEAD.map((months) => (
              <button type="button" key={months} className="chip" aria-pressed={deadline === monthEnd(months)} onClick={() => setDeadline(monthEnd(months))}>{t(`goals.card.in${months}`)}</button>
            ))}
            <PickerPill type="date" icon="day" value={deadline ?? ""} empty={t("goals.card.pickDay")} text={deadline ? dateWord(deadline) : undefined} label={t("goals.card.deadline")}
              onChange={(value) => setDeadline(value || null)} />
          </div>
        </div>
        <div className="gl-field">
          <span>{t("goals.card.pace")}</span>
          <div className="gl-chips" role="group" aria-label={t("goals.card.pace")}>
            {PACES.map((n) => (
              <button type="button" key={n} className="chip gl-n" aria-pressed={pace === n} onClick={() => setPace(pace === n ? null : n)}>{n}</button>
            ))}
            <span className="gl-unit">{t("goals.card.paceUnit")}</span>
          </div>
        </div>
        <label className="gl-field">
          <span>{t("goals.card.name")}</span>
          <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
        </label>
        {removing ? (
          <div className="gl-foot" role="alert">
            <span className="gl-ask">{t("goals.card.removeAsk")}</span>
            <button type="button" className="nt-btn" onClick={() => setRemoving(false)}>{t("common.cancel")}</button>
            <button type="button" className="nt-btn gl-bad" disabled={busy} onClick={() => void remove()}>{t("goals.card.removeYes")}</button>
          </div>
        ) : (
          <div className="gl-foot">
            <button type="button" className="link gl-remove" onClick={() => setRemoving(true)}>{t("goals.card.remove")}</button>
            <span className="gl-grow" />
            <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
            <button type="submit" className="nt-btn nt-pri" disabled={busy || !sentence.trim() || !name.trim()}>{t("goals.card.save")}</button>
          </div>
        )}
      </form>
    </Pop>
  );
}
