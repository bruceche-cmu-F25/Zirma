/** The goals' sidebar on the folders screen (docs/design/workbench.md §16.14): the same column a folder opened has
 * (its pages), one level out, holding only what the folders beside it do not show. At its top 「搜索或新建」, which
 * finds things and the pages in them, and starts a new thing with the name typed. Then 「最近」: the pages lately
 * written in, whichever thing they are in, the way back into the work in one press. At its foot, the templates. The
 * things themselves are the folders in the middle: they are not listed again here (the user: 「侧栏不用展示一些重复
 * 信息」). A page or a thing pressed opens its folder, and the sidebar goes into it; 「全部」 there comes back out
 * (goals.css "In and out of a folder"). */
import { useMemo, useState } from "react";
import type { GoalRecent, GoalSummary, GoalTemplates } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { PageGlyph } from "../note/pageIcons.tsx";

/** What a search lists: a thing, or a page in a thing's folder. */
export type Found = { kind: "thing"; goal: GoalSummary } | { kind: "page"; goal: GoalSummary; page: NotePage };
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
  return [...things, ...inThings];
}

export function ShelfSide({ goals, pages, covers, recent, templates, onThing, onPage, onNew, onTemplates }: {
  goals: readonly GoalSummary[];
  /** The notes' pages, for the pages' names and icons. */
  pages: readonly NotePage[];
  covers: ReadonlySet<string>;
  /** The pages lately written in (goal.recent); undefined until read. */
  recent: readonly GoalRecent[] | undefined;
  templates: GoalTemplates | undefined;
  onThing(id: string): void;
  onPage(goal: string, page: string): void;
  /** 「新的」, with the name typed when there is one. */
  onNew(name?: string): void;
  onTemplates(): void;
}) {
  const [find, setFind] = useState("");
  const typed = !!find.trim();
  const found = useMemo(() => foundIn(goals, pages, covers, find), [goals, pages, covers, find]);
  const byId = useMemo(() => new Map(pages.map((page) => [page.id, page] as const)), [pages]);
  const goalOf = (id: string) => goals.find((goal) => goal.id === id);
  const go = (one: Found) => { setFind(""); if (one.kind === "thing") onThing(one.goal.id); else onPage(one.goal.id, one.page.id); };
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
  const listed = (recent ?? []).flatMap((one) => { const goal = goalOf(one.goal); return goal ? [{ one, goal }] : []; });
  return (
    <nav className="nt-side nt-in-app gl-side" aria-label={t("page.goals")}>
      <div className="nt-find">
        <label className="nt-find-field"><Icon name="search" />
          <input value={find} placeholder={t("shelf.find")} aria-label={t("shelf.find")} onChange={(event) => setFind(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") { setFind(""); return; }
              if (event.key !== "Enter" || event.nativeEvent.isComposing || !typed) return;
              event.preventDefault();
              if (found.length) go(found[0]); else make();
            }} />
        </label>
        <button type="button" className="nt-ib" onClick={() => onNew()} aria-label={t("shelf.newThing")} title={t("shelf.newThing")}><Icon name="plus" /></button>
      </div>
      <div className="nt-side-scroll">
        {typed ? (
          <div className="gl-side-found">
            {found.map((one) => (one.kind === "thing" ? (
              <div key={`t:${one.goal.id}`} className="nt-node gl-side-row" data-k={one.goal.hue}>
                <span className="nt-tw-space" />
                <button type="button" className="nt-node-main" onClick={() => go(one)} title={[one.goal.name, one.goal.sentence].filter(Boolean).join("\n")}>
                  <Icon name="folder" /><span className="nt-name">{one.goal.name}</span>
                </button>
              </div>
            ) : pageRow(`p:${one.page.id}`, one.goal, one.page, one.page.id, one.goal.name)))}
            {!found.length && (
              <div className="nt-node"><span className="nt-tw-space" />
                <button type="button" className="nt-node-main" onClick={make}><Icon name="plus" /><span className="nt-name">{t("shelf.findNew", { name: find.trim() })}</span></button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="nt-label">{t("shelf.recent")}</div>
            {listed.length
              ? listed.map(({ one, goal }) => pageRow(one.page, goal, byId.get(one.page), one.page, dayOf(one.mtime).at))
              : recent && <p className="nt-hint">{t("shelf.recent.none")}</p>}
          </>
        )}
      </div>
      <div className="gl-side-foot">
        <div className="nt-node"><span className="nt-tw-space" />
          <button type="button" className="nt-node-main" onClick={onTemplates}><Icon name="grid" /><span className="nt-name">{t("shelf.templates")}</span>
            {templates && <span className="nt-count">{templates.list.length}</span>}</button>
        </div>
      </div>
    </nav>
  );
}
