/** Folder search is also the goal switcher. Only explicit visits affect its recent order. */
import { activeRow, loadDesks, recentDesks, type SavedDesk } from "./desks.ts";
import { useEffect, useMemo, useRef, useState } from "react";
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
  const desks = goals.flatMap(goal => loadDesks(goal.id).rows.flatMap((row): Found[] =>
    !row.archived && has(row.name || t("thing.desk")) ? [{ kind: "desk", goal, row }] : []));
  return [...things, ...desks, ...inThings];
}

export function ShelfSide({ goals, pages, covers, focus, onThing, onPage, onNew }: {
  goals: readonly GoalSummary[];
  /** The notes' pages, for the pages' names and icons. */
  pages: readonly NotePage[];
  covers: ReadonlySet<string>;
  focus?: boolean;
  onThing(id: string, desk?: string | null): void;
  onPage(goal: string, page: string): void;
  /** 「新的」, with the name typed when there is one. */
  onNew(name?: string): void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) field.current?.focus(); }, [focus]);
  const [find, setFind] = useState("");
  const typed = !!find.trim();
  const found = useMemo(() => {
    if (typed) return foundIn(goals, pages, covers, find);
    const recent = recentDesks().flatMap(({ goal: key, id }): Found[] => {
      const goal = goals.find(one => one.id === key);
      if (!goal) return [];
      if (!id) return [{ kind: "thing", goal }];
      const row = activeRow(loadDesks(key), id);
      return row ? [{ kind: "desk", goal, row }] : [];
    });
    if (focus) for (const goal of goals) {
      if (!recent.some(one => one.kind === "thing" && one.goal.id === goal.id)) recent.push({ kind: "thing", goal });
      for (const row of loadDesks(goal.id).rows) {
        if (!row.archived && !recent.some(one => one.kind === "desk" && one.goal.id === goal.id && one.row.id === row.id)) recent.push({ kind: "desk", goal, row });
      }
    }
    return recent;
  }, [goals, pages, covers, typed, find, focus]);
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
              if (event.key === "Escape") { setFind(""); return; }
              if (event.key !== "Enter" || event.nativeEvent.isComposing || (!typed && !focus)) return;
              event.preventDefault();
              if (found.length) go(found[0]); else make();
            }} />
        </label>
        <button type="button" className="nt-ib" onClick={() => onNew()} aria-label={t("shelf.newThing")} title={t("shelf.newThing")}><Icon name="plus" /></button>
      </div>
      <div className="nt-side-scroll">
        {!typed && !focus && !!found.length && <div className="nt-label">{t("shelf.recent")}</div>}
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
