/** Folder search is also the goal switcher. Only explicit visits affect its recent order. */
import { deskBook, idNow } from "./benchBook.ts";
import { activeRow, recentDesks, type SavedDesk } from "./desks.ts";
import { useBooksVersion } from "./useBenches.ts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PageBar } from "../../shell/page.ts";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { PageGlyph } from "../note/pageIcons.tsx";

/** What a search lists: a thing, or a page in a thing's folder. */
export type Found = { kind: "desk"; goal: GoalSummary; row: SavedDesk } | { kind: "thing"; goal: GoalSummary } | { kind: "page"; goal: GoalSummary; page: NotePage };
/** No more pages than this are listed for a search. */
const PAGES_FOUND = 12;

/** The things whose names have every word typed, then the pages in their folders whose names do (their workbenches
 * left out), any case. */
export function foundIn(goals: readonly GoalSummary[], pages: readonly NotePage[], covers: ReadonlySet<string>, typed: string): Found[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (name: string) => words.every((word) => name.toLowerCase().includes(word));
  const things = goals.filter((goal) => has(goal.name)).map((goal): Found => ({ kind: "thing", goal }));
  const inThings = pages.flatMap((page): Found[] => {
    if (!page.file || covers.has(page.id) || !has(page.title)) return [];
    const goal = goals.find((one) => page.id.startsWith(`${one.folder}/`));
    return goal ? [{ kind: "page", goal, page }] : [];
  }).slice(0, PAGES_FOUND);
  const desks = goals.flatMap(goal => deskBook(goal).rows.flatMap((row): Found[] =>
    !row.archived && has(row.name || t("thing.desk")) ? [{ kind: "desk", goal, row }] : []));
  return [...things, ...desks, ...inThings];
}

/** Actual visits only. A removed goal or archived desk has no shortcut. */
function visited(goals: readonly GoalSummary[]) {
  const seen = new Set<string>();
  return recentDesks().flatMap(({ goal: key, id }): Exclude<Found, { kind: "page" }>[] => {
    const goal = goals.find(one => one.id === key);
    if (!goal) return [];
    if (!id) return [{ kind: "thing", goal }];
    const row = activeRow(deskBook(goal), idNow(key, id));
    // A visit under the id it had before is the same desk's.
    if (!row || seen.has(key + "/" + row.id)) return [];
    seen.add(key + "/" + row.id);
    return [{ kind: "desk", goal, row }];
  });
}

export function ShelfTools({ bar, goals, open, find }: {
  bar: PageBar;
  goals: readonly GoalSummary[];
  open(id: string, desk?: string | null): void;
  find(): void;
}) {
  const version = useBooksVersion();
  const recent = useMemo(() => visited(goals).slice(0, 3), [goals, version]);
  useLayoutEffect(() => {
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar]);
  return createPortal(
    <div className="gl-shelf-tools">
      <h1 className="topbar-title" data-k="violet"><Icon name="scope" /><span>{t("page.goals")}</span></h1>
      {!!recent.length && <nav className="gl-recent" aria-label={t("shelf.recent")}>
        <span>{t("shelf.recent")}</span>
        {recent.map(one => {
          const { goal } = one;
          const id = one.kind === "desk" ? one.row.id : null;
          const name = one.kind === "desk" ? one.row.name || t("thing.desk") : t("thing.home");
          return <button key={goal.id + "/" + id} type="button" data-k={goal.hue} title={goal.name + " / " + name}
            onClick={() => open(goal.id, id)}>
            <Icon name={id ? "desk" : "home"} /><span>{goal.name}</span><b>{name}</b>
          </button>;
        })}
      </nav>}
      <button type="button" className="gl-search" onClick={find} aria-label={t("shelf.find")} title={t("shelf.find")}><Icon name="search" /><span>{t("shelf.find")}</span></button>
    </div>, bar.host,
  );
}

export function ShelfSide({ goals, pages, covers, onThing, onPage, onNew }: {
  goals: readonly GoalSummary[];
  /** The notes' pages, for the pages' names and icons. */
  pages: readonly NotePage[];
  covers: ReadonlySet<string>;
  onThing(id: string, desk?: string | null): void;
  onPage(goal: string, page: string): void;
  /** 「新的」, with the name typed when there is one. */
  onNew(name?: string): void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const [find, setFind] = useState("");
  const typed = !!find.trim();
  const found = useMemo(() => {
    if (typed) return foundIn(goals, pages, covers, find);
    const recent: Found[] = visited(goals);
    for (const goal of goals) {
      if (!recent.some(one => one.kind === "thing" && one.goal.id === goal.id)) recent.push({ kind: "thing", goal });
      for (const row of deskBook(goal).rows) {
        if (!row.archived && !recent.some(one => one.kind === "desk" && one.goal.id === goal.id && one.row.id === row.id)) recent.push({ kind: "desk", goal, row });
      }
    }
    return recent;
  }, [goals, pages, covers, typed, find]);
  const go = (one: Found) => {
    setFind("");
    if (one.kind === "page") onPage(one.goal.id, one.page.id);
    else onThing(one.goal.id, one.kind === "desk" ? one.row.id : typed ? undefined : null);
  };
  const make = () => { const name = find.trim(); setFind(""); onNew(name); };

  /** A page of a thing: its icon in the thing's colour, its name; at its right, `aside` (when it was written, or
   * which thing it is in). */
  const pageRow = (key: string, goal: GoalSummary, page: NotePage | undefined, id: string, aside: string) => {
    const title = page?.title ?? id.slice(id.lastIndexOf("/") + 1);
    return (
      <div key={key} className="nt-node gl-side-row" data-k={goal.hue}>
        <span className="nt-tw-space" />
        <button type="button" className="nt-node-main" onClick={() => { setFind(""); onPage(goal.id, id); }} title={`${goal.name} / ${title}`}>
          <PageGlyph name={page?.icon} /><span className="nt-name">{title}</span><span className="gl-side-aside">{aside}</span>
        </button>
      </div>
    );
  };
  return (
    <nav className="nt-side nt-in-app gl-side" aria-label={t("page.goals")}>
      <div className="nt-find">
        <label className="nt-find-field"><Icon name="search" />
          <input ref={field} value={find} placeholder={t("shelf.find")} aria-label={t("shelf.find")} onChange={(event) => setFind(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && find) { event.stopPropagation(); setFind(""); return; }
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (found.length) go(found[0]); else make();
            }} />
        </label>
        <button type="button" className="nt-ib" onClick={() => onNew()} aria-label={t("shelf.newThing")} title={t("shelf.newThing")}><Icon name="plus" /></button>
      </div>
      <div className="nt-side-scroll">
        <div className="gl-side-found">
            {found.map((one) => (one.kind === "desk" ? (
              <div key={one.goal.id + "/" + one.row.id} className="nt-node gl-side-row">
                <span className="nt-tw-space" /><button type="button" className="nt-node-main" onClick={() => go(one)}>
                  <Icon name="desk" /><span className="nt-name">{one.row.name || t("thing.desk")}</span><span className="gl-side-aside">{one.goal.name}</span>
                </button>
              </div>
            ) : one.kind === "thing" ? (
              <div key={`t:${one.goal.id}`} className="nt-node gl-side-row" data-k={one.goal.hue}>
                <span className="nt-tw-space" />
                <button type="button" className="nt-node-main" onClick={() => go(one)} title={[one.goal.name, one.goal.sentence].filter(Boolean).join("\n")}>
                  <Icon name="folder" /><span className="nt-name">{one.goal.name}</span>
                </button>
              </div>
            ) : pageRow(`p:${one.page.id}`, one.goal, one.page, one.page.id, one.goal.name)))}
            {typed && !found.length && (
              <div className="nt-node"><span className="nt-tw-space" />
                <button type="button" className="nt-node-main" onClick={make}><Icon name="plus" /><span className="nt-name">{t("shelf.findNew", { name: find.trim() })}</span></button>
              </div>
            )}
          </div>
      </div>
    </nav>
  );
}
