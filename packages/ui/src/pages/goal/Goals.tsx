/** Goals: the folders on the shelf (Shelf.tsx), and one open (Inside.tsx; docs/design/desk.md §17.1), which opens on its
 * overview. A phone has no desk: a folder there is its overview (OnPhone.tsx) and its pages. The search over the page (⌘K; on a phone, the button in its head) and the cards of
 * a new folder and of a goal are here. */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Conversation, CoreEvent, Proposal, Run } from "@zirma/protocol";
import { GOAL_HUES, MAIN_CHAT, type GoalDetail, type GoalHue, type GoalsSnapshot, type GoalSummary } from "@zirma/module-goals/types";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import type { Area } from "@zirma/protocol";
import { PickerPill } from "../../shell/AddBar.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { ApiError } from "../../api.ts";
import { intlLocale, t } from "../../i18n/index.ts";
import { ARCHIVED, deskItem, snapshotOf, thingPlace, type ThingPages, type ThingPlace } from "../../modules.ts";
import { desktop } from "../../desktop.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import type { PageLine } from "../../shell/about.ts";
import { Notes } from "../note/Notes.tsx";
import type { PickLink } from "../note/pickLinks.ts";
import { WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar, PageHeadSlots } from "../../shell/page.ts";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import "../note/notes.css";
import "./goals.css";
import "./side.css";
import { useArchiving } from "./archiving.ts";
import { useGoalOp } from "./goalOp.ts";
import { Inside, type FolderActions } from "./Inside.tsx";
import type { DeskTalk } from "./TalkSheet.tsx";
import { useBenchesSent } from "./useBenches.ts";
import { Finder, type FindTo, type Shelved } from "./Find.tsx";
import { moving } from "./moving.ts";
import { coverIcons, talkTitle, useThings, type Things } from "./names.tsx";
import { isWeb, MAIN_TALK } from "./onDesk.ts";
import { OnPhone } from "./OnPhone.tsx";
import { Shelf } from "./Shelf.tsx";
import { orderOf, rowsOf } from "./shelfRows.ts";
import { localDate } from "../../time.ts";

const PAGE = "goal.home";
const NOTHING_SAID = { name: "", group: null };

/** The last day of the month `months` from now: a deadline is a rough day, not an exact one. */
const monthEnd = (months: number, now = new Date()) => localDate(new Date(now.getFullYear(), now.getMonth() + months + 1, 0));

/** A deadline in words: "the end of May" when it is a month's last day, the date otherwise; the year when it is not this one. */
function dateWord(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d), sameYear = y === new Date().getFullYear();
  if (new Date(y, m, 0).getDate() === d) return t(sameYear ? "goals.monthEnd" : "goals.monthEndYear", { m, y, month: date.toLocaleDateString(intlLocale(), { month: "long" }) });
  return date.toLocaleDateString(intlLocale(), sameYear ? { month: "long", day: "numeric" } : { year: "numeric", month: "long", day: "numeric" });
}

/** What the notes' page needs besides the notes themselves, when it is shown inside a thing's folder. */
interface NotesProps {
  todos?: ReadonlyArray<{ source?: { kind: string; ref: string } }>;
  savedLinks?: readonly PickLink[];
  runs?: readonly Run[];
  receipts?: Readonly<Record<string, readonly CoreEvent[]>>;
  proposals?: readonly Proposal[];
  /** The bar under the page (docs/design/workbench.md §16.6; D1): a folder's pages ask Zirma as the notes' pages do. */
  line?: PageLine;
}

export function Goals({ snapshot, refresh, notes, things, modules, areas, item, go, side, bar, head, talk, conversations, ...forNotes }: {
  snapshot: GoalsSnapshot | undefined;
  /** Reads everything again after something done here (PageProps.refresh). */
  refresh(): void;
  notes: NotesSnapshot | undefined;
  /** Which pages of the notes are long-term things' (modules.ts `thingPages`): the covers among them are not listed. */
  things: ThingPages;
  /** Every module's snapshot and the user's areas, for the components on a bench (note/widgets/world.ts). */
  modules: Readonly<Record<string, unknown>>;
  areas: readonly Area[];
  item: string | null;
  go(page: string, item?: string): void;
  side: HTMLElement | null;
  /** The top bar's part that is the page's (PageProps.bar): an open theme's name goes there. */
  bar: PageBar | null;
  /** On a phone, where the shelf's search goes (PageProps.head). */
  head: PageHeadSlots | null;
  /** What a conversation on a folder's Desk or Home is drawn with (PageProps.chat). */
  talk: DeskTalk;
  /** Every conversation: a desk names its own by its title. */
  conversations?: readonly Conversation[];
} & NotesProps) {
  const goals = useMemo(() => snapshot?.goals ?? [], [snapshot?.goals]);
  useBenchesSent(goals);
  const where = thingPlace(item);
  /** A phone has no desk (workbench.md §16.9): a folder there is its pages and its cover, one at a time. */
  const phone = useMedia(PHONE);
  const world = useMemo<WidgetWorld>(() => ({ pages: notes?.pages ?? [], modules, areas, open: (id) => go("note.list", id) }), [notes?.pages, modules, areas, go]);
  const actions = useRef<FolderActions | null>(null);
  const [finding, setFinding] = useState(false);
  /** The search in the shelf's side, while that is there: ⌘K goes to it, and elsewhere brings the search over the page. */
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (phone) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.isComposing) return;
      if (!finding && document.querySelector(".ev-pop")) return;
      event.preventDefault();
      event.stopPropagation();
      if (field.current) { field.current.focus(); field.current.select(); } else setFinding((was) => !was);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [phone, finding]);

  /* ── Going somewhere ── */
  const leaving = (open: () => void) => { if (actions.current) actions.current.leave(open); else open(); };
  /** To a theme, at an address in it: out of its folder, from the shelf. */
  const jump = (goal: Pick<GoalSummary, "id">, item: string) => {
    setFinding(false);
    const open = () => go(PAGE, item);
    if (where.goal) leaving(open); else moving("open", goal.id, open);
  };
  /** The card for a new folder: the name it starts with, and the group it is made in. */
  const [starts, setStarts] = useState<{ name: string; group: string | null }>(NOTHING_SAID);
  const fresh = (name: string, group: string | null) => { setFinding(false); leaving(() => { setStarts({ name, group }); go(PAGE, "new"); }); };
  const to: FindTo = {
    theme: (goal) => jump(goal, goal.id),
    ...(phone ? {} : {
      view: (goal: GoalSummary, item: string) => jump(goal, item),
      bench: (goal: GoalSummary, bench: string) => jump(goal, deskItem(goal, null, bench)),
    }),
    // As pressed in the theme: a web page where the app has no pane for it opens in the user's browser.
    thing: (goal, thing) => {
      if (isWeb(thing) && !desktop?.browser) { setFinding(false); window.open(thing, "_blank", "noopener"); }
      else if (where.goal === goal.id && actions.current) { setFinding(false); actions.current.show(thing); }
      // A phone has the notes' own page for each of them, in its theme or not (usePages.ts).
      else if (phone) { setFinding(false); go("note.list", thing); }
      else jump(goal, deskItem(goal, thing));
    },
    fresh: (name) => fresh(name, null),
  };

  /* ── What there is to find ── */
  const { pages } = world, { runs } = forNotes;
  const talkName = useCallback((id: string) => (id === MAIN_CHAT ? t("theme.main") : talkTitle(id, conversations, runs)), [conversations, runs]);
  const named = useThings(pages, snapshotOf(world, "link")?.clips, talkName);
  const shelved = useMemo<Shelved>(() => {
    const byId = new Map(goals.map((goal) => [goal.id, goal])), rows = rowsOf(goals, snapshot?.groups ?? []);
    return { goals: [...orderOf(rows).map((id) => byId.get(id)!), ...goals.filter((goal) => goal.state !== "active")], rows, pages, covers: things.covers, icons: coverIcons(goals, pages), things: named };
  }, [goals, snapshot?.groups, pages, things.covers, named]);

  const listed = where.goal ? goals.find((goal) => goal.id === where.goal) : undefined;
  // An address that names a thing opens its folder even while the list here does not have it: the list catches up a
  // moment after a folder is made or brought back, here or elsewhere. The folder reads the thing itself, and only a
  // thing the home node no longer has turns the address into the folders' own (Folder).
  return (
    <WidgetWorldContext value={world}>
      {where.goal
        ? <Folder actions={actions} refresh={refresh} find={() => setFinding(true)} key={where.goal} id={where.goal} where={where} listed={listed} notes={notes} things={things} side={side} bar={bar} names={named} go={go} phone={phone} talk={talk} conversations={conversations} {...forNotes} />
        : (
          <Shelf snapshot={snapshot} shelved={shelved} archived={!!where.archived} to={to} side={side} bar={bar} head={head} field={field} onFind={() => setFinding(true)}
            onAll={() => go(PAGE)} onArchived={() => go(PAGE, ARCHIVED)} onNew={(group) => fresh("", group)}>
            {where.fresh && (
              <NewCard starts={starts} onClose={() => { setStarts(NOTHING_SAID); go(PAGE); }}
                onMade={(id) => { setStarts(NOTHING_SAID); jump({ id }, phone ? id : deskItem({ id, folder: "" }, MAIN_TALK)); }} />
            )}
          </Shelf>
        )}
      {finding && <Pop onClose={() => setFinding(false)}><div className="ev-edit gl-card gl-finder"><Finder shelved={shelved} to={to} /></div></Pop>}
    </WidgetWorldContext>
  );
}

/* ── A new folder ── */

/** A new folder: only its name is asked (docs/design/desk.md §17.9). It opens on its main thread, which asks the rest. */
function NewCard({ starts, onClose, onMade }: {
  /** What the name starts as (typed in the search, or nothing), and the group on the shelf it is made in. */
  starts: { name: string; group: string | null };
  onClose(): void; onMade(id: string): void;
}) {
  const op = useGoalOp();
  const tell = useTell();
  const [name, setName] = useState(starts.name);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const named = name.trim();
    if (!named || busy) return;
    setBusy(true);
    try {
      const made = await op("goal.create", { name: named, ...(starts.group !== null ? { group: starts.group } : {}) });
      if (made.id) onMade(made.id);
    } catch (error) { tell.failed(error); } finally { setBusy(false); }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("shelf.newThing")}>
        <p className="gl-card-title">{t("shelf.newThing")}</p>
        <label className="gl-field">
          <span>{t("goals.card.name")}</span>
          <input autoFocus value={name} maxLength={120} placeholder={t("shelf.new.nameHint")} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="gl-foot">
          <span className="gl-grow" />
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || !name.trim()}>{t("shelf.new.go")}</button>
        </div>
      </form>
    </Pop>
  );
}

/* ── An open folder ── */

function Folder({ actions, refresh, find, id, where, listed, notes, things, names, side, bar, go, phone, talk, conversations, ...given }: {
  actions: { current: FolderActions | null }; refresh(): void; find(): void; id: string; where: ThingPlace;
  /** The thing as the home node lists it; undefined until the list here has it (a moment after it is made or brought
   * back, here or elsewhere), or once it is gone. */
  listed: GoalSummary | undefined;
  notes: NotesSnapshot | undefined; things: ThingPages;
  /** What everything the app has is called. */
  names: Things;
  side: HTMLElement | null; bar: PageBar | null; go(page: string, item?: string): void;
  phone: boolean; talk: DeskTalk; conversations?: readonly Conversation[];
} & NotesProps) {
  // A page in the folder shows the conversations put in it as their cards (notes-links-chats.md §4).
  const forNotes = { ...given, conversations };
  const covers = things.covers;
  const op = useGoalOp();
  const tell = useTell();
  const act = useAct();
  const [card, setCard] = useState(false), openCard = () => setCard(true);
  // The thing as its files say it now; read again when the goals or the notes change, and after a change made here.
  const { data: goal = null, failed, again } = useRead<GoalDetail>(query("goal.detail", { id }));
  const reload = useCallback(() => void again(), [again]);
  // Gone (deleted elsewhere, or never there): back to the folders, which do not have it. One already read keeps what
  // was read of it, so the list, which no longer has it, says so.
  const missing = failed instanceof ApiError && failed.code === "missing";
  const wasListed = useRef(false);
  useEffect(() => {
    if (missing || (wasListed.current && !listed)) go(PAGE);
    if (listed) wasListed.current = true;
  }, [missing, listed, go]);
  /** Why the thing could not be read, while there is none to show (errors.md §4.4). */
  const readFailed = missing ? null : failed;

  // Its desks as the list has them: the thing itself is read only now and then.
  const shown = useMemo<GoalSummary | null>(() => (goal && listed ? { ...goal, benches: listed.benches } : goal ?? listed ?? null), [goal, listed]);
  /** 「让 Zirma 看这个网站」 on a web page of the desk: the sites it may read here, kept in the goal's file (D4). */
  const setReads = useCallback((reads: string[]) => void act(async () => {
    await op("goal.update", { id, reads });
    reload();
  })(), [act, op, id, reload]);
  // An older address named the big picture or the plan: each is a page of the folder now.
  const old = where.old, oldPage = old && goal ? goal.pages[old] : undefined;
  useEffect(() => {
    if (!old || !goal) return;
    go(PAGE, oldPage ? `${id}/p/${oldPage.slice(goal.pages.folder.length + 1)}` : id);
  }, [old, oldPage, goal, id, go]);

  // The notes' page, inside this folder, goes "to Recent" when it leaves a page: here that is the workbench.
  const within = useCallback((page: string, item?: string) => { if (page === "note.list" && !item) go(PAGE, id); else go(page, item); }, [go, id]);
  const openPage = useCallback((page: string) => go("note.list", page), [go]);

  if (!shown) {
    return <section className="goals" aria-label={t("page.goals")}><div className="gl-main"><div className="gl-scroll">{readFailed ? <div className="gl-col"><ReadFailed error={readFailed} retry={reload} /></div> : null}</div></div></section>;
  }
  const all = () => {
    const back = () => moving("close", id, () => go(PAGE));
    if (actions.current) actions.current.leave(back); else back();
  };
  const settings = <button type="button" className="nt-ib gl-settings" onClick={openCard} disabled={!goal} aria-label={t("goals.obj.title")} title={t("goals.obj.title")}><Icon name="more" /></button>;
  /** On a phone, over the folder's pages: the way back to the folders, and whose folder it is; its name opens the goal
   * switcher. */
  const head: ReactNode = (
    <div className="gl-fhead" data-k={shown.hue}>
      <div className="gl-fhead-row">
        <button type="button" className="gl-fback" onClick={all}><Icon name="back" /><span>{t("shelf.all")}</span></button>
        {settings}
      </div>
      <button type="button" className="gl-fname" onClick={find} title={t("shelf.find")}>
        <Icon name="folder" /><b>{shown.name}</b>
      </button>
    </div>
  );
  const failure = readFailed ? <ReadFailed error={readFailed} retry={reload} /> : null;
  return (
    <>
      {phone
        ? <Notes snapshot={notes} item={where.page ? `${shown.folder}/${where.page}` : null} go={within} side={side} covers={covers}
          scope={{
            root: shown.folder, name: shown.name, head,
            home: goal ? <OnPhone goal={goal} refresh={refresh} pages={notes?.pages} covers={covers} things={names} conversations={conversations} problem={failure} onPage={openPage} onCard={openCard} /> : failure && <div className="gl-col">{failure}</div>,
          }} {...forNotes} />
        : <Inside actions={actions} refresh={refresh} thing={shown} main={goal} reread={reload} problem={failure} where={where} notes={notes} covers={covers} things={names} hidden={things.hidden} side={side} bar={bar} go={go} settings={settings} onAll={all} forNotes={forNotes} talk={talk} conversations={conversations}
          reads={goal?.reads ?? null} setReads={setReads} />}
      {card && goal && (
        <GoalCard goal={goal} onClose={() => setCard(false)} onSaved={reload} onFailed={(error) => tell.failed(error)}
          onArchived={() => { setCard(false); go(PAGE); }}
          onRemoved={(entry) => {
            setCard(false);
            const name = goal.name;
            go(PAGE);
            tell.say({ text: t("goals.removed", { name }), undo: entry ? () => void act(async () => { await op("goal.restore", { entry }); go(PAGE, id); })() : undefined });
          }} />
      )}
    </>
  );
}

const PACES = [1, 2, 3, 4, 5, 6, 7];
const AHEAD = [3, 6, 12] as const;

/** The thing's card: what the user wants to reach and why, in their words; a deadline and a pace if they want them; its
 * colour and its name. Every field is theirs: Zirma writes none of them. At its foot, the folder is put away or deleted. */
function GoalCard({ goal, onClose, onSaved, onArchived, onRemoved, onFailed }: {
  goal: GoalDetail; onClose(): void; onSaved(): void; onArchived(): void; onRemoved(entry: string | null): void; onFailed(error: unknown): void;
}) {
  const op = useGoalOp();
  const archiving = useArchiving();
  const [sentence, setSentence] = useState(goal.sentence);
  const [why, setWhy] = useState(goal.why);
  const [deadline, setDeadline] = useState<string | null>(goal.deadline);
  const [pace, setPace] = useState<number | null>(goal.pace);
  const [name, setName] = useState(goal.name);
  const [hue, setHue] = useState<GoalHue>(goal.hue);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    const patch = {
      ...(sentence.trim() !== goal.sentence ? { sentence: sentence.trim() } : {}),
      ...(why.trim() !== goal.why ? { why: why.trim() } : {}),
      ...(deadline !== goal.deadline ? { deadline } : {}),
      ...(pace !== goal.pace ? { pace } : {}),
      ...(hue !== goal.hue ? { hue } : {}),
      ...(name.trim() !== goal.name ? { name: name.trim() } : {}),
    };
    if (!Object.keys(patch).length) { onClose(); return; }
    setBusy(true);
    try {
      await op("goal.update", { id: goal.id, ...patch });
      onSaved();
      onClose();
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  const away = goal.state !== "active";
  const archive = async () => {
    setBusy(true);
    const done = await (away ? archiving.putBack(goal) : archiving.archive(goal));
    setBusy(false);
    if (!done) return;
    if (away) { onSaved(); onClose(); } else onArchived();
  };
  const remove = async () => {
    setBusy(true);
    try {
      const { entry } = await op("goal.remove", { id: goal.id });
      onRemoved(entry ?? null);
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
          <textarea value={why} rows={3} maxLength={4000} placeholder={t("goals.card.whyHint")} onChange={(event) => setWhy(event.target.value)} />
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
        <div className="gl-field">
          <span>{t("auto.colour")}</span>
          <div className="gl-chips" role="group" aria-label={t("auto.colour")}>
            {GOAL_HUES.map((one) => <button type="button" key={one} className="gl-hue" data-k={one} aria-pressed={hue === one} onClick={() => setHue(one)} aria-label={t(`areas.k.${one}`)} title={t(`areas.k.${one}`)} />)}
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
            <button type="button" className="link gl-put" disabled={busy} onClick={() => void archive()}>{t(away ? "shelf.back" : "shelf.archive")}</button>
            <button type="button" className="link gl-remove" onClick={() => setRemoving(true)}>{t("goals.card.remove")}</button>
            <span className="gl-grow" />
            <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
            <button type="submit" className="nt-btn nt-pri" disabled={busy || !name.trim()}>{t("goals.card.save")}</button>
          </div>
        )}
      </form>
    </Pop>
  );
}
