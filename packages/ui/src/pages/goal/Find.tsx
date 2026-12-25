/** The goals' own search (docs/design/desk.md §17.1): themes, workbenches, and the notes and links in the themes, by their
 * names. In the shelf's side it is the field at the top, and what it finds takes the place of the rows under it; where
 * there is no such side, ⌘K brings it over the page, with the views lately open and every theme until something is typed.
 * A press goes straight there. Nothing of the name: a new theme can be made with it. */
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { GoalsKept, GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { query } from "../../reads.ts";
import { Icon } from "../../shell/icons.tsx";
import { useRead } from "../../useRead.ts";
import { hostOf } from "../note/widgets/where.ts";
import { arrowStep } from "./arrows.ts";
import { benchesNow, listsNow } from "./benchBook.ts";
import { ownPage } from "./lists.ts";
import { BenchMark, benchName, itemName, ThemeMark, ThingMark, type Things } from "./names.tsx";
import { isPage, isWeb, thingOf } from "./onDesk.ts";
import { recentViews, type View } from "./recent.ts";
import type { Row } from "./shelfRows.ts";
import { SideLabel, SideRow } from "./Side.tsx";
import { useBooksVersion } from "./useBenches.ts";

/** What the shelf has to look through, and to name things by. */
export interface Shelved {
  /** The themes as they stand on the shelf, then those put away. */
  goals: readonly GoalSummary[];
  /** The shelf's rows: which of them are in which group. */
  rows: readonly Row[];
  pages: readonly NotePage[];
  covers: ReadonlySet<string>;
  /** The icon chosen for each theme, by its id. */
  icons: ReadonlyMap<string, string>;
  things: Things;
}
/** Where a press leads. */
export interface FindTo {
  theme(goal: GoalSummary): void;
  /** To a view and to a workbench: absent on a phone, which has no two things side by side, so neither is listed there. */
  view?(goal: GoalSummary, item: string): void;
  bench?(goal: GoalSummary, bench: string): void;
  thing(goal: GoalSummary, thing: string): void;
  /** A new theme, by the name typed. */
  fresh(name: string): void;
}

export type Found = { goal: GoalSummary; name: string } & ({ kind: "theme" } | { kind: "bench"; id: string } | { kind: "thing"; thing: string });
/** No more notes than this are listed, nor links. */
const MOST = 12;

/** What has every word typed in its name, any case: themes, then workbenches, notes and links; of each, those of the
 * themes put away last. */
function foundIn({ goals, pages, covers, things }: Pick<Shelved, "goals" | "pages" | "covers" | "things">, kept: GoalsKept, typed: string): Found[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (name: string) => { const low = name.toLowerCase(); return words.every((word) => low.includes(word)); };
  const listed = goals.map((goal) => ({ goal, items: (listsNow(goal, { kept: kept[goal.id] ?? [], hand: [] })?.kept ?? []).map((item) => ({ thing: thingOf(item), name: itemName(item, thingOf(item), things) })) }));
  const there = new Set(pages.map((page) => page.id));
  const notes = listed.flatMap(({ goal, items }) => [
    ...pages.filter((page) => ownPage(page, goal, covers)).map((page) => ({ thing: page.id, name: page.title })),
    ...items.filter((item) => isPage(item.thing) && there.has(item.thing)),
  ].map((item): Found => ({ kind: "thing", goal, ...item })));
  const links = listed.flatMap(({ goal, items }) => items.filter((item) => isWeb(item.thing)).map((item): Found => ({ kind: "thing", goal, ...item })));
  const named = (one: Found) => has(one.name);
  return [
    ...goals.map((goal): Found => ({ kind: "theme", goal, name: goal.name })).filter(named),
    ...goals.flatMap((goal) => benchesNow(goal).filter((row) => !row.archived).map((row): Found => ({ kind: "bench", goal, id: row.id, name: benchName(row) }))).filter(named),
    ...notes.filter(named).slice(0, MOST),
    ...links.filter((one) => named(one) || (one.kind === "thing" && has(hostOf(one.thing)))).slice(0, MOST),
  ];
}

/** The field, and under it what it found or, with nothing typed, `children`. */
export function Find({ shelved, to, field, children }: { shelved: Shelved; to: FindTo; field?: Ref<HTMLInputElement>; children: ReactNode }) {
  const [typed, setTyped] = useState("");
  const { data: kept } = useRead<GoalsKept>(typed.trim() ? query("goal.kept", {}) : null);
  const version = useBooksVersion();
  const benches = !!to.bench;
  const found = useMemo(() => foundIn(shelved, kept ?? {}, typed).filter((one) => benches || one.kind !== "bench"), [shelved, kept, typed, benches, version]);
  const name = typed.trim();
  const go = (one: Found) => {
    setTyped("");
    if (one.kind === "theme") to.theme(one.goal);
    else if (one.kind === "bench") to.bench?.(one.goal, one.id);
    else to.thing(one.goal, one.thing);
  };
  const fresh = () => { setTyped(""); to.fresh(name); };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrows go through what the field found
    <div className="gl-find" onKeyDown={(event) => arrowStep(event, "input, .nt-node-main")}>
      <label className="nt-find-field"><Icon name="search" />
        <input ref={field} value={typed} placeholder={t("shelf.find")} aria-label={t("shelf.find")} onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && typed) { event.stopPropagation(); setTyped(""); }
            if (event.key !== "Enter" || !name) return;
            event.preventDefault();
            if (found[0]) go(found[0]); else fresh();
          }} />
      </label>
      <div className="gl-nav-scroll">
        {!name ? children : <>
          {found.map((one) => {
            const { goal } = one, id = one.kind === "thing" ? one.thing : one.kind === "bench" ? one.id : "";
            return (
              <SideRow key={`${one.kind}:${goal.id}/${id}`} name={one.name} under={one.kind !== "theme" ? goal.name : goal.state !== "active" ? t("shelf.archived") : undefined} title={one.kind === "theme" ? goal.name : `${goal.name} / ${one.name}`} onOpen={() => go(one)}
                mark={one.kind === "theme" ? <ThemeMark icon={shelved.icons.get(goal.id) ?? null} hue={goal.hue} /> : one.kind === "bench" ? <BenchMark hue={goal.hue} /> : <ThingMark thing={one.thing} things={shelved.things} />} />
            );
          })}
          {!found.length && <SideRow mark={<span className="gl-mark"><Icon name="plus" /></span>} name={t("shelf.findNew", { name })} onOpen={fresh} />}
        </>}
      </div>
    </div>
  );
}

/** What a view is called: its workbench's name, or its note's, or what it has. */
const viewName = ({ bench, things: held, web }: View, things: Things): string => (bench ? benchName(bench) : things.name(held.findLast(isPage) ?? held[0]!, web));

/** The views lately open, each by its name over its theme's. */
export function RecentRows({ shelved: { goals, pages, things }, to }: { shelved: Shelved; to: FindTo }) {
  const version = useBooksVersion();
  const views = useMemo(() => { const there = new Set(pages.map((page) => page.id)); return recentViews(goals, (page) => there.has(page)); }, [goals, pages, version]);
  const { view: open } = to;
  if (!open || !views.length) return null;
  return (
    <section className="gl-group" aria-label={t("shelf.recent")}>
      <SideLabel>{t("shelf.recent")}</SideLabel>
      {views.map((view) => {
        const { goal, bench, things: held, item } = view, name = viewName(view, things);
        return (
          <SideRow key={item} name={name} under={goal.name} title={`${goal.name} / ${name}`} onOpen={() => open(goal, item)}
            mark={bench || held.length > 1 ? <BenchMark hue={goal.hue} /> : <ThingMark thing={held[0]!} things={things} />} />
        );
      })}
    </section>
  );
}

/** ⌘K over the page. */
export function Finder({ shelved, to }: { shelved: Shelved; to: FindTo }) {
  const field = useRef<HTMLInputElement>(null), [from] = useState(() => document.activeElement);
  // The cursor is in the field once, as it comes; when it goes, back where it was, if that is still there.
  useEffect(() => {
    field.current?.focus();
    return () => { if (from instanceof HTMLElement && from.isConnected && from !== document.body) from.focus({ preventScroll: true }); };
  }, [from]);
  return (
    <nav className="gl-nav" aria-label={t("shelf.find")}>
      <Find shelved={shelved} to={to} field={field}>
        <RecentRows shelved={shelved} to={to} />
        <section className="gl-group" aria-label={t("shelf.all")}>
          <SideLabel>{t("shelf.all")}</SideLabel>
          {shelved.goals.filter((goal) => goal.state === "active").map((goal) => (
            <SideRow key={goal.id} mark={<ThemeMark icon={shelved.icons.get(goal.id) ?? null} hue={goal.hue} />} name={goal.name} onOpen={() => to.theme(goal)} />
          ))}
        </section>
      </Find>
    </nav>
  );
}
