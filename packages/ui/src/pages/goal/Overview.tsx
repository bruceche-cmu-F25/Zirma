/** A theme's overview (docs/design/desk.md §17.2): only what its side does not already say. The icon and the user's own
 * sentence over three things: where to go back to (接着做: the last two side by side, then the workbenches kept, a picture
 * each, in the order the user drags them to), what can be done (接下来, NextUp.tsx), and the few notes and links the user
 * keeps at hand (手边). Nothing on it is put there or sorted by Zirma, and nothing on it is asked of a model. A question in
 * the bar goes to the main thread, which opens. A phone (OnPhone.tsx) has no desk to go back to and no side: there 接着做
 * is left out, and what the theme has from elsewhere is under 手边. */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { SENTENCE_MAX, type GoalSummary } from "@zirma/module-goals/types";
import { PAGE_ICONS } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { useInPlace } from "../../shell/inPlace.ts";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { useAct } from "../../shell/Tell.tsx";
import { PageGlyph } from "../note/pageIcons.tsx";
import type { BenchActs } from "./benchActs.ts";
import { movedBeside, type Bench, type ListOf } from "./benchBook.ts";
import { carried, dropped, edgeOf, heldBench, heldThing, holdBench, holdThing, useDropPlaces, type Carried, type DropProps } from "./drag.ts";
import { ActMenu, Float, type Act } from "./Float.tsx";
import { useGoalOp } from "./goalOp.ts";
import { benchName, itemName, ThingMark } from "./names.tsx";
import { NextUp } from "./NextUp.tsx";
import { isTalk, isWeb, thingOf, type Pair } from "./onDesk.ts";
import { isAtHand, isTheirs, keptActs, nearby, thingActs, type ListsFailed, type Theme } from "./theme.ts";
import { Naming } from "./ThemeBar.tsx";
import { ThingPick } from "./ThingPick.tsx";
import { useZones, Zones } from "./zones.tsx";
import "./overview.css";

/** What there is to go back to on the desk. */
interface Work {
  /** 「上次」; null when there is none, or it is a workbench. */
  last: Pair | null;
  benches: readonly Bench[];
  acts: BenchActs;
  onLast(): void;
  onBench(bench: Bench): void;
}
export function Overview({ theme, refresh, cover, icon, work, near, failed, problem, start, status }: {
  theme: Theme;
  refresh(): void;
  /** The page of the overview, whose icon is the theme's; null while the folder has none. */
  cover: string | null; icon: string | null;
  /** Null where there is no desk. */
  work: Work | null;
  /** What 手边's ＋ offers first: the theme's own. */
  near: readonly string[];
  failed: ListsFailed;
  /** That the theme itself could not be read, with the way to try again; null while it could. */
  problem: ReactNode;
  /** First on the page: the way to the side, while it is folded away; on a phone, whose folder it is. */
  start: ReactNode;
  status?: ReactNode;
}) {
  const { goal, making } = theme;
  const elsewhere = useMemo(() => (work ? NONE : nearby(theme, "web")), [work, theme]);
  const page = useRef<HTMLDivElement>(null);
  const zones = useZones<"hand">((held) => {
    if (typeof held === "object" && (isTalk(held.thing) || isAtHand(theme, held.thing))) return [];
    return [{ key: "hand", way: "hand", label: t("atHand.put"), icon: "pin", left: 0, top: 0, width: page.current!.offsetWidth, height: page.current!.offsetHeight }];
  });
  return (
    <div ref={page} className="ov">
      {start && <div className="ov-strip">{start}</div>}
      {status}
      <div className="ov-scroll"><div className="ov-in">
        <header className="ov-head"><Face hue={goal.hue} cover={cover} icon={icon} refresh={refresh} /><Sentence goal={goal} /></header>
        {problem}
        {work && <PickUp theme={theme} {...work} />}
        <div className="ov-two">
          <NextUp goal={goal} />
          <Listed theme={theme} list="hand" near={near} failed={failed} />
          {!work && <Listed theme={theme} list="kept" near={elsewhere} failed={null} />}
        </div>
      </div></div>
      <Zones zones={zones} onLet={(event) => void dropped(event, making).then((come) => { if (come.length) theme.hand(come); })} />
    </div>
  );
}

/** The theme's icon: a folder in its colour until the user chooses one of the pages' icons, kept as its cover's. */
function Face({ hue, cover, icon, refresh }: { hue: string; cover: string | null; icon: string | null; refresh(): void }) {
  const api = useClient(), act = useAct();
  const [by, setBy] = useState<HTMLElement | null>(null);
  const choose = act(async (name: string | null) => {
    setBy(null);
    await api.op("note.icon", { id: cover, icon: name });
    // The notes tell of a page changed once in ten minutes (history.ts), and a workbench kept changes this one too.
    refresh();
  });
  return (
    <>
      <button type="button" className="ov-face" data-k={hue} disabled={!cover} aria-haspopup="menu" aria-expanded={!!by} aria-label={t("notes.icon.change")} title={t("notes.icon.change")} onClick={(event) => setBy(by ? null : event.currentTarget)}>
        {icon ? <PageGlyph name={icon} size={24} /> : <Icon name="folder" />}
      </button>
      {by && (
        <Float by={by} label={t("notes.icon.change")} className="gl-icons" onClose={() => setBy(null)}>
          {PAGE_ICONS.map((name) => <button type="button" key={name} role="menuitemradio" aria-checked={icon === name} aria-label={name} title={name} onClick={() => void choose(name)}><PageGlyph name={name} size={18} /></button>)}
          {icon && <button type="button" className="gl-icons-off" role="menuitem" onClick={() => void choose(null)}>{t("notes.icon.remove")}</button>}
        </Float>
      )}
    </>
  );
}

/** What the theme is for, in the user's words. Pressed, it is written in place. Words that could not be kept are in the
 * field again. */
function Sentence({ goal }: { goal: GoalSummary }) {
  const op = useGoalOp(), act = useAct();
  /** What the field starts with; null while nothing is being written. */
  const [writing, setWriting] = useState<string | null>(null);
  /** Written here, until the theme says it too. */
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => setSaid(null), [goal.sentence]);
  const shown = said ?? goal.sentence;
  const keep = act(async (sentence: string) => {
    setSaid(sentence);
    try { await op("goal.update", { id: goal.id, sentence }); } catch (error) { setSaid(null); setWriting(sentence); throw error; }
  });
  if (writing !== null) {
    return <SentenceField starts={writing} done={(value) => {
      setWriting(null);
      const next = value?.replace(/\s+/g, " ").trim();
      if (next !== undefined && next !== shown) void keep(next);
    }} />;
  }
  return <h1><button type="button" className="ov-for" data-none={shown ? undefined : ""} title={t("over.for.edit")} onClick={() => setWriting(shown)}>{shown || t("over.for")}</button></h1>;
}
function SentenceField({ starts, done }: { starts: string; done(said: string | null): void }) {
  const field = useInPlace<HTMLTextAreaElement>(done);
  return <textarea {...field} className="ov-for" rows={1} defaultValue={starts} maxLength={SENTENCE_MAX} placeholder={t("over.for")} aria-label={t("over.for")} />;
}

/* ── 接着做 ── */

function PickUp({ theme, last, benches, acts, onLast, onBench }: Work & { theme: Theme }) {
  const live = benches.filter((one) => !one.archived), away = benches.filter((one) => one.archived);
  const [menu, setMenu] = useState<{ bench: Bench; by: HTMLElement } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const place = useDropPlaces<"before" | "after">();
  if (!last && !benches.length) return null;
  const { things } = theme.pool, { web } = theme.desk;
  const sheets = (bench: Bench) => bench.items.map((item) => { const thing = thingOf(item); return { thing, name: itemName(item, thing, things) }; });
  const picture = (bench: Bench) => (
    <Picture key={bench.id} theme={theme} sheets={sheets(bench)} name={benchName(bench)} onOpen={() => onBench(bench)}
      naming={naming === bench.id && <Naming called={bench.name} done={(name) => { setNaming(null); if (name && name !== bench.name) acts.rename(bench.id, name); }} />}
      onMenu={(by) => setMenu((was) => (was?.by === by ? null : { bench, by }))} onDrag={bench.archived ? undefined : (event) => holdBench(event, bench.id, benchName(bench))}
      drop={bench.archived ? undefined : place(bench.id, (event) => (heldBench() && heldBench() !== bench.id ? edgeOf(event, true) : null), (_event, edge) => { const held = heldBench(); if (held) acts.move(held, bench.id, edge); })} />
  );
  const rows: Act[] = !menu ? [] : [
    { icon: "write", name: t("bench.rename"), run: () => setNaming(menu.bench.id) },
    ...(menu.bench.archived ? [{ icon: "again" as const, name: t("bench.back"), run: () => acts.restore(menu.bench.id) }] : []),
    { icon: "close", name: t("bench.drop"), run: () => acts.drop(menu.bench.id, benchName(menu.bench)) },
  ];
  return (
    <section className="ov-on" aria-label={t("over.on")}>
      <h2 className="ov-h">{t("over.on")}</h2>
      {(last || !!live.length) && <div className="ov-cards">
        {last && <Picture theme={theme} sheets={last.flatMap((thing) => (thing ? [{ thing, name: things.name(thing, web) }] : []))} name={t("over.last")} onOpen={onLast} />}
        {live.map(picture)}
      </div>}
      {!!away.length && <button type="button" className="ov-more-line" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>{t("over.archived", { n: away.length })}</button>}
      {unfolded && !!away.length && <div className="ov-cards">{away.map(picture)}</div>}
      {menu && <ActMenu by={menu.by} label={benchName(menu.bench)} acts={rows} onClose={() => setMenu(null)} />}
    </section>
  );
}

/** Two side by side as a small window of the app: a half each, with its icon and its name. */
function Picture({ theme, sheets, name, naming, onOpen, onMenu, onDrag, drop }: {
  theme: Theme;
  sheets: readonly { thing: string; name: string }[];
  name: string;
  /** Its name being written, in its place. */
  naming?: ReactNode;
  onOpen(): void;
  onMenu?(by: HTMLElement): void;
  onDrag?(event: DragEvent): void;
  drop?: DropProps;
}) {
  const said = `${name}\n${sheets.map((one) => one.name).join(" · ")}`;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dragging and the right button are more ways to do what its buttons do
    <div className="ov-card" draggable={!!onDrag && !naming} onDragStart={onDrag} onContextMenu={onMenu && ((event) => { event.preventDefault(); onMenu(event.currentTarget); })} {...drop}>
      <button type="button" className="ov-card-main" onClick={onOpen} title={said} aria-label={name}>
        <span className="ov-thumb" aria-hidden="true">{sheets.map(({ thing, name: called }) => <i key={thing}><ThingMark thing={thing} things={theme.pool.things} /><span>{called}</span></i>)}</span>
        {!naming && <b>{name}</b>}
      </button>
      {naming}
      {onMenu && !naming && <button type="button" className="nt-ib ov-card-more" aria-haspopup="menu" aria-label={t("desks.more", { name })} title={t("desks.moreShort")} onClick={(event) => onMenu(event.currentTarget)}><Icon name="more" /></button>}
    </div>
  );
}

/* ── 手边 ── */

const NONE: readonly string[] = [];
/** One of the theme's lists: what is at hand, or what it has from elsewhere that is not (a phone's, in place of the side). */
const LISTED = {
  hand: { name: "over.hand", add: "atHand.put", from: "desk.pick.near", kinds: ["page", "web"], acts: thingActs },
  kept: { name: "desk.links", add: "desk.add.link", from: "theme.add.fromLinks", kinds: ["web"], acts: keptActs },
} as const;
function Listed({ theme, list, near, failed }: { theme: Theme; list: ListOf; near: readonly string[]; failed: ListsFailed }) {
  const { pool, making, lists } = theme, { things } = pool, said = LISTED[list];
  const items = useMemo(() => (list === "hand" ? lists.hand : lists.kept.filter((item) => item.kind !== "chat" && !isAtHand({ lists }, thingOf(item)))), [list, lists]);
  const all = useMemo(() => items.map(thingOf), [items]);
  const put = (come: readonly string[]) => (list === "hand" ? theme.hand(come) : theme.keep(come));
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  const [menu, setMenu] = useState<{ thing: string; by: HTMLElement } | null>(null);
  const place = useDropPlaces<"before" | "after">();
  const takes = (kind: Carried | null) => kind === "thing" && !!heldThing() && all.includes(heldThing()!);
  return (
    <section aria-label={t(said.name)}>
      <h2 className="ov-h">{t(said.name)}<button type="button" className="nt-ib" aria-haspopup="dialog" aria-expanded={!!adding} onClick={(event) => setAdding(adding ? null : event.currentTarget)} aria-label={t(said.add)} title={t(said.add)}><Icon name="plus" /></button></h2>
      {failed && <ReadFailed error={failed.error} retry={failed.again} />}
      {!!all.length && <div className="ov-hands">
        {items.map((item) => {
          const thing = thingOf(item), name = itemName(item, thing, things), gone = !isWeb(thing) && !theme.there(thing);
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: dragging and the right button are more ways to do what its buttons do
            <div key={thing} className="ov-hand" data-gone={gone || undefined} draggable={!gone} onDragStart={(event) => holdThing(event, thing, name)} onContextMenu={(event) => { event.preventDefault(); setMenu({ thing, by: event.currentTarget }); }}
              {...place(thing, (event) => (takes(carried(event.dataTransfer)) && heldThing() !== thing ? edgeOf(event, true) : null), (_event, edge) => { const held = heldThing(); if (held) theme.sort(list, movedBeside(all, held, thing, edge)); })}>
              <button type="button" className="ov-hand-main" aria-disabled={gone || undefined} title={gone ? t("bench.links.gone") : name} onClick={() => { if (!gone) theme.open(thing); }}><i><ThingMark thing={thing} things={things} /></i><span>{name}</span></button>
              <button type="button" className="nt-ib ov-hand-more" aria-haspopup="menu" aria-label={t("desks.more", { name })} title={t("desks.moreShort")} onClick={(event) => { const by = event.currentTarget; setMenu((was) => (was?.by === by ? null : { thing, by })); }}><Icon name="more" /></button>
            </div>
          );
        })}
      </div>}
      {adding && (
        <ThingPick by={adding} label={t(said.add)} kinds={said.kinds} near={near} nearName={t(said.from)} has={(thing) => (list === "hand" ? isAtHand(theme, thing) : isTheirs(theme, thing))} pool={pool} making={making}
          onPick={put} onMade={(page) => put([page])} onClose={() => setAdding(null)} />
      )}
      {menu && <ActMenu by={menu.by} label={things.name(menu.thing)} acts={said.acts(theme, menu.thing)} onClose={() => setMenu(null)} />}
    </section>
  );
}
