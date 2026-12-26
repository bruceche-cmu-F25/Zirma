/** The shelf (docs/design/desk.md §17.1): a folder for each goal, its name under it and nothing else. The
 * ones in no group come first, then each group under the name the user gave it; a folder is dragged to where it should
 * stand, in its row or in another group. Beside it is its side (ShelfSide.tsx). The folders put away have the same page to
 * themselves, and are put back from there. A folder opens on its goal's overview, in one movement (moving.ts). */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { GROUP_MAX, type GoalsSnapshot, type GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar, PageHeadSlots } from "../../shell/page.ts";
import { useTell } from "../../shell/Tell.tsx";
import { useArchiving } from "./archiving.ts";
import type { FindTo, Shelved } from "./Find.tsx";
import { ActMenu, type Act } from "./Float.tsx";
import { useGoalOp } from "./goalOp.ts";
import { useShelfDrag, type ShelfDrag } from "./shelfDrag.ts";
import { groupOf, orderOf, sameRows, withMoved, type Row } from "./shelfRows.ts";
import { ShelfSide } from "./ShelfSide.tsx";
import { Naming } from "./GoalBar.tsx";

/** The folders have been in view since the app was opened: their papers settle in the first time only. */
let seen = false;

const NO_GROUPS: readonly string[] = [];

export function Shelf({ snapshot, shelved, archived, to, side, bar, head, field, onFind, onAll, onArchived, onNew, children }: {
  snapshot: GoalsSnapshot | undefined;
  shelved: Shelved;
  /** The folders put away, not those on the shelf. */
  archived: boolean;
  to: FindTo;
  side: HTMLElement | null; bar: PageBar | null;
  /** On a phone, which has no top bar: where a page's own buttons go. */
  head: PageHeadSlots | null;
  field: RefObject<HTMLInputElement | null>;
  /** The search over the page, where there is no side to have it. */
  onFind(): void;
  onAll(): void; onArchived(): void;
  /** A new folder, in the group its place is in. */
  onNew(group: string | null): void;
  /** Its cards, over it. */
  children: ReactNode;
}) {
  /** The folders come into view on their own (not out of an open folder), for the first time since the app was
   * opened: their papers settle in. Seen every time the page is come to, it would only be in the way. */
  const [arriving] = useState(() => !seen && !document.documentElement.dataset.folder);
  useEffect(() => { seen = true; }, []);
  /** The group pressed in the side's tree: its place is come to as soon as the shelf is there. */
  const [come, setCome] = useState<string | null>(null);
  const onCome = useCallback(() => setCome(null), []);
  const away = useMemo(() => shelved.goals.filter((goal) => goal.state !== "active"), [shelved.goals]);
  return (
    <section className="goals" aria-label={t("page.goals")}>
      <div className="gl-main">
        <div className="gl-scroll">
          {/* The app's sidebar folded away, or none (a phone): the way back is here. */}
          {!side && archived && <button type="button" className="gl-back gl-shelf-back" onClick={onAll}><Icon name="back" /><span>{t("shelf.all")}</span></button>}
          {archived ? <Away goals={away} open={to.goal} /> : (
            <Rows snapshot={snapshot} shelved={shelved} arriving={arriving} come={come} onCome={onCome} open={to.goal} onNew={onNew}
              more={!side && away.length > 0 && <button type="button" className="gl-quiet" onClick={onArchived}><Icon name="archive" /><span>{t("shelf.archived")}</span></button>} />
          )}
        </div>
      </div>
      {bar && <ShelfBar bar={bar} name={t(archived ? "shelf.archived" : "page.goals")} onFind={side ? undefined : onFind} />}
      {head?.end && createPortal(<FindButton onFind={onFind} />, head.end)}
      {side && createPortal(<ShelfSide shelved={shelved} to={to} field={field} archived={archived} onAll={onAll} onArchived={onArchived}
        onGroup={(group) => { setCome(group); if (archived) onAll(); }} />, side)}
      {children}
    </section>
  );
}

const FindButton = ({ onFind }: { onFind(): void }) => <button type="button" className="nt-ib gl-top-find" onClick={onFind} aria-label={t("shelf.find")} title={t("shelf.find")}><Icon name="search" /></button>;

/** The top bar over the shelf: which folders these are, and the search while the side that has it is folded away. */
function ShelfBar({ bar, name, onFind }: { bar: PageBar; name: string; onFind: (() => void) | undefined }) {
  useLayoutEffect(() => {
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar]);
  return createPortal(
    <div className="gl-top">
      <h1 className="topbar-title" data-k="violet"><Icon name="scope" /><span>{name}</span></h1>
      {onFind && <FindButton onFind={onFind} />}
    </div>, bar.host,
  );
}

/** A folder's board with its blank tab, as one shape, so the tab runs down to it in one line; dashed, the place for a new one. */
const FolderShape = () => (
  <svg className="gl-f-back" viewBox="0 0 120 92" aria-hidden="true">
    <path d="M0 10A10 10 0 0 1 10 0h24.5c4.1 0 6.700 1.200 9.300 3.900l2.400 2.500c2.400 2.500 4.800 3.600 8.800 3.600h55a10 10 0 0 1 10 10v62a10 10 0 0 1-10 10H10A10 10 0 0 1 0 82z" />
  </svg>
);

/** A folder: a board in its colour with a blank tab, a sheet of paper in it, and a front with nothing on it; under it its
 * name. The sheet comes up a little under the pointer, and is what grows into the goal when the folder is opened
 * (`moving`). Its whole name and what it is for are said when the pointer rests on it. */
function GoalFolder({ goal, nth, held, drag, end, onMenu, open }: {
  goal: GoalSummary;
  /** Its turn when the papers settle in. */
  nth: number;
  /** Its likeness is being dragged: it stands, faint, where it would land. */
  held?: boolean;
  drag?: ShelfDrag;
  /** At the corner of its front. */
  end: ReactNode;
  onMenu?(by: HTMLElement): void;
  open(goal: GoalSummary): void;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the right button is one more way to its menu
    <div className="gl-folder" data-k={goal.hue} data-id={goal.id} data-held={held || undefined} style={{ "--i": nth } as CSSProperties}
      onContextMenu={onMenu && ((event) => { event.preventDefault(); onMenu(event.currentTarget.querySelector<HTMLElement>(".gl-f-more")!); })}>
      {/* The name first: under the folder a long one is cut short, and nowhere else on this page says it whole. */}
      <button type="button" className="gl-f-open" title={[goal.name, goal.sentence].filter(Boolean).join("\n")}
        onPointerDown={drag && ((event) => drag.press(event, goal.id))} onClick={(event) => { if (!drag?.dragged(event)) open(goal); }}>
        <span className="gl-f-art" aria-hidden="true">
          <FolderShape />
          <span className="gl-f-sheet" />
          <span className="gl-f-face"><span className="gl-f-front" /></span>
        </span>
        <b className="gl-folder-name">{goal.name}</b>
      </button>
      {end}
    </div>
  );
}
const More = ({ name, open, onOpen }: { name: string; open: boolean; onOpen(by: HTMLElement): void }) => (
  <button type="button" className="nt-ib gl-f-more" aria-haspopup="menu" aria-expanded={open} onClick={(event) => onOpen(event.currentTarget)} aria-label={t("desks.more", { name })} title={t("desks.moreShort")}><Icon name="more" /></button>
);

/** The folders put away, each with the way back at its corner. */
function Away({ goals, open }: { goals: readonly GoalSummary[]; open(goal: GoalSummary): void }) {
  const { putBack } = useArchiving();
  if (!goals.length) return <div className="gl-shelf"><p className="gl-hint">{t("shelf.archived.none")}</p></div>;
  return (
    <div className="gl-shelf">
      <div className="gl-folders">
        {goals.map((goal, nth) => (
          <GoalFolder key={goal.id} goal={goal} nth={nth} open={open}
            end={<button type="button" className="nt-ib gl-f-more" onClick={() => void putBack(goal)} aria-label={t("shelf.backOf", { name: goal.name })} title={t("shelf.back")}><Icon name="again" /></button>} />
        ))}
      </div>
    </div>
  );
}

type Menu = { by: HTMLElement } & ({ goal: GoalSummary } | { group: string });
/** By this long after the home node put a folder in its place, its list has it (useZirma.ts reads a change at once). */
const LISTED_MS = 2000;

/** A group's row brought into view, and its name lit for a moment: the page may not have had to move for it. */
function comeTo(row: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
  row.removeAttribute("data-flash");
  // Read the layout so the light starts over when it was still on.
  void row.offsetWidth;
  row.setAttribute("data-flash", "");
  setTimeout(() => row.removeAttribute("data-flash"), 1300);
}

/** The rows of the shelf. What is done to them shows at once, and is kept by the home node; not kept, they go back. */
function Rows({ snapshot, shelved, arriving, come, onCome, open, onNew, more }: {
  snapshot: GoalsSnapshot | undefined; shelved: Shelved; arriving: boolean;
  /** A group to come to, once. */
  come: string | null; onCome(): void;
  open(goal: GoalSummary): void;
  onNew(group: string | null): void;
  /** At the foot, after 「新分组」. */
  more: ReactNode;
}) {
  const op = useGoalOp(), tell = useTell();
  const { archive } = useArchiving();
  const { goals, rows: listed } = shelved, groups = snapshot?.groups ?? NO_GROUPS;
  /** The rows as the user just put them, until the home node's list says the same, or has been read since and says
   * something else: another window changed the shelf too. */
  const [placed, setPlaced] = useState<readonly Row[] | null>(null);
  useEffect(() => { if (placed && sameRows(placed, listed)) setPlaced(null); }, [placed, listed]);
  const drag = useShelfDrag(placed ?? listed, (rows, id) => put(rows, id));
  const put = (rows: readonly Row[], id: string) => {
    setPlaced(rows);
    op("goal.place", { ids: orderOf(rows), into: { id, group: groupOf(rows, id) } })
      .then(() => setTimeout(() => setPlaced((now) => (now === rows ? null : now)), LISTED_MS), (error: unknown) => { setPlaced(null); tell.failed(error); });
  };
  useEffect(() => {
    if (come === null) return;
    const row = [...drag.shelf.current?.querySelectorAll("section") ?? []].find((one) => one.getAttribute("aria-label") === come);
    if (row) comeTo(row);
    onCome();
  }, [come, onCome, drag.shelf]);
  const [menu, setMenu] = useState<Menu | null>(null);
  /** The group that is being named: one there is, or a new one. */
  const [naming, setNaming] = useState<{ group: string | null } | null>(null);
  const byId = useMemo(() => new Map(goals.map((goal) => [goal.id, goal])), [goals]);

  /** A change to the groups. Rows put in place a moment ago are let go of: they would not have it. */
  const change = async (name: Parameters<typeof op>[0], input: unknown) => {
    try { const answer = await op(name, input); setPlaced(null); return answer; } catch (error) { tell.failed(error); return null; }
  };
  const named = (group: string | null, said: string | null) => {
    setNaming(null);
    const name = said?.replace(/\s+/g, " ").trim();
    if (!name || name === group) return;
    if (groups.includes(name)) { tell.say({ text: t("shelf.group.taken", { name }) }); return; }
    void (group === null ? change("goal.group_make", { name }) : change("goal.group_rename", { name: group, to: name }));
  };
  const letGo = async (group: string) => {
    const was = await change("goal.group_remove", { name: group });
    if (was) tell.say({ text: t("shelf.group.removed", { name: group }), undo: () => void change("goal.group_make", { name: group, at: was.at, goals: was.goals }) });
  };
  const swap = (at: number, by: number) => void change("goal.group_order", { names: groups.toSpliced(at, 1).toSpliced(at + by, 0, groups[at]!) });
  const actsOf = (one: Menu): { acts: Act[]; to: Act[] } => {
    if ("group" in one) {
      const at = groups.indexOf(one.group);
      return { to: [], acts: [
        { icon: "write", name: t("shelf.group.rename"), run: () => setNaming({ group: one.group }) },
        ...(at > 0 ? [{ icon: "up" as const, name: t("shelf.group.up"), run: () => swap(at, -1) }] : []),
        ...(at < groups.length - 1 ? [{ icon: "down" as const, name: t("shelf.group.down"), run: () => swap(at, 1) }] : []),
        { icon: "close", name: t("shelf.group.remove"), run: () => void letGo(one.group) },
      ] };
    }
    const { goal } = one, rows = placed ?? listed, now = groupOf(rows, goal.id);
    return {
      acts: [{ icon: "archive", name: t("shelf.archive"), run: () => void archive(goal) }],
      // Another way to change its group than dragging it there: the only one on a touch screen.
      to: [...groups, ...(groups.length ? [null] : [])].filter((group) => group !== now)
        .map((group) => ({ name: group ?? t("shelf.group.none"), run: () => flushSync(() => put(withMoved(rows, goal.id, group), goal.id)) })),
    };
  };
  const press = (one: Menu) => setMenu((was) => (was?.by === one.by ? null : one));
  const acts = menu && actsOf(menu);

  let nth = 0;
  return (
    <div className="gl-shelf" ref={drag.shelf} data-sorting={drag.held ? "" : undefined}>
      {snapshot && !drag.rows.some((row) => row.ids.length) && <p className="gl-hint">{t("shelf.empty")}</p>}
      {drag.rows.map(({ group, ids }, at) => {
        const last = at === drag.rows.length - 1;
        return (
          <section key={group ?? ""} data-row={at} aria-label={group ?? undefined}>
            {group !== null && (naming?.group === group ? <div className="gl-shelf-h"><Naming called={group} label={t("shelf.group.name")} most={GROUP_MAX} done={(name) => named(group, name)} /></div> : (
              <div className="gl-shelf-h">
                <h2>{group}</h2>
                <button type="button" className="nt-ib" aria-haspopup="menu" aria-expanded={!!menu && "group" in menu && menu.group === group} onClick={(event) => press({ by: event.currentTarget, group })}
                  aria-label={t("desks.more", { name: group })} title={t("desks.moreShort")}><Icon name="more" /></button>
              </div>
            ))}
            <div className="gl-folders" data-arriving={arriving ? "" : undefined}>
              {ids.map((id) => {
                const goal = byId.get(id);
                if (!goal) return null;
                const onMenu = (by: HTMLElement) => press({ by, goal });
                return (
                  <GoalFolder key={id} goal={goal} nth={nth++} held={drag.held === id} drag={drag} onMenu={onMenu} open={open}
                    end={<More name={goal.name} open={!!menu && "goal" in menu && menu.goal.id === id} onOpen={onMenu} />} />
                );
              })}
              {last && (
                <button type="button" className="gl-folder-new" onClick={() => onNew(group)} title={t("shelf.newThing")}>
                  <span className="gl-f-art"><FolderShape /><Icon name="plus" /></span><span>{t("shelf.new")}</span>
                </button>
              )}
              {!last && !ids.length && <p className="gl-folders-none">{t("shelf.group.empty")}</p>}
            </div>
          </section>
        );
      })}
      <div className="gl-shelf-foot">
        {goals.length > 0 && (naming && naming.group === null
          ? <Naming called="" label={t("shelf.group.name")} most={GROUP_MAX} done={(name) => named(null, name)} />
          : <button type="button" className="gl-quiet" onClick={() => setNaming({ group: null })}><Icon name="plus" /><span>{t("shelf.group.new")}</span></button>)}
        {more}
      </div>
      {menu && acts && <ActMenu by={menu.by} label={"group" in menu ? menu.group : menu.goal.name} acts={acts.acts} to={{ label: t("shelf.moveTo"), acts: acts.to }} onClose={() => setMenu(null)} />}
    </div>
  );
}
