/** The side of an open theme (docs/design/desk.md §17.1), the same whatever is open: the way back to every theme, its
 * overview, its main thread, its notes, its links. The notes are its folder in the notes' own tree (NoteTree.tsx
 * `FolderTree`), and after them the pages taken from elsewhere, which are only pointed to; the links are one line each, in
 * the order the user drags them to. What is open is lit, the one in use the darker of two. A row pressed fills the middle;
 * dragged over the page, it goes beside what is there (Desk.tsx). */
import { useEffect, useEffectEvent, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import type { FolderSide } from "../note/Notes.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { movedBeside } from "./benchBook.ts";
import { carried, dropped, edgeOf, heldThing, holdThing, useDropPlaces } from "./drag.ts";
import { ActMenu } from "./Float.tsx";
import { groupRow, useFolds } from "./folds.ts";
import { itemName, ThingMark, type ThingKind } from "./names.tsx";
import { besideOf, inUse, isWeb, MAIN_TALK, thingOf } from "./onDesk.ts";
import { Side, SideGroup, SideRow } from "./Side.tsx";
import { isTheirs, keptActs, nearby, type Theme } from "./theme.ts";
import { ThingPick } from "./ThingPick.tsx";

const PAGES = ["page"] as const, WEBS = ["web"] as const;

export function ThemeSide({ theme, folder, fresh, settings, onHome, onAll }: {
  theme: Theme;
  folder: FolderSide;
  /** Something new was said in the main thread, not read yet. */
  fresh: boolean;
  settings: ReactNode;
  onHome(): void;
  onAll(): void;
}) {
  const { goal, pool, making, desk, lists } = theme, { things } = pool, { tuck } = folder;
  const used = inUse(desk), beside = besideOf(desk);
  const [adding, setAdding] = useState<{ kind: ThingKind; by: HTMLElement } | null>(null);
  const [menu, setMenu] = useState<{ thing: string; by: HTMLElement } | null>(null);
  const place = useDropPlaces<"before" | "after" | "inside">();
  const links = useMemo(() => lists.kept.filter((one) => one.kind === "web"), [lists]);
  const lent = useMemo(() => lists.kept.filter((one) => one.kind === "page"), [lists]);
  const urls = links.map(thingOf);
  const folds = useFolds(), notes = folds(groupRow(goal.id, "page"), true), webs = folds(groupRow(goal.id, "web"), true);
  const within = used !== null && used !== MAIN_TALK && isTheirs(theme, used) ? (isWeb(used) ? "links" : "notes") : null;

  // Folded into a drawer, it goes as soon as something else is out, whatever put it there.
  const tucked = useEffectEvent(tuck);
  useEffect(() => tucked(), [used, beside]);
  const open = (thing: string) => { theme.open(thing); tuck(); };
  const near = useMemo(() => (adding ? nearby({ pool, goal, lists }, adding.kind) : []), [adding, pool, goal, lists]);
  const add = (kind: ThingKind) => (by: HTMLElement) => setAdding((was) => (was?.by === by ? null : { kind, by }));
  const letGo = (event: DragEvent<HTMLElement>, before?: string) => void dropped(event, making).then((come) => { if (come.length) theme.keep(come, before); });
  /** Let go on a link: one of the links moves there, an address from elsewhere is put there. */
  const letGoAt = (event: DragEvent<HTMLElement>, link: string, edge: "before" | "after") => {
    const held = heldThing();
    if (held) theme.sort("kept", movedBeside(urls, held, link, edge));
    else letGo(event, edge === "before" ? link : urls[urls.indexOf(link) + 1]);
  };
  const row = (item: (typeof lists.kept)[number]) => {
    const thing = thingOf(item), name = itemName(item, thing, things, desk.web), web = isWeb(thing), gone = !web && !theme.there(thing);
    return (
      <SideRow key={thing} depth={0} mark={<ThingMark thing={thing} things={things} />} name={name} title={gone ? t("bench.links.gone") : web ? `${name}\n${hostOf(thing)}` : `${name}\n${thing}`}
        current={used === thing} lit={beside === thing} gone={gone} onOpen={() => open(thing)} onDrag={gone ? undefined : (event) => holdThing(event, thing, name)}
        onMenu={(by) => setMenu((was) => (was?.by === by ? null : { thing, by }))}
        drop={web ? place(thing, (event) => (carried(event.dataTransfer) === "address" || (heldThing() && heldThing() !== thing && urls.includes(heldThing()!)) ? edgeOf(event) : null), (event, edge) => letGoAt(event, thing, edge)) : undefined} />
    );
  };
  return (
    <Side label={goal.name} back={t("shelf.all")} onBack={onAll} end={settings}>
      <SideRow mark={<span className="gl-mark" data-k={goal.hue}><Icon name="home" /></span>} name={t("thing.home")} current={used === null} onOpen={() => { onHome(); tuck(); }} />
      <SideRow mark={<ThingMark thing={MAIN_TALK} things={things} />} name={t("theme.main")} current={used === MAIN_TALK} lit={beside === MAIN_TALK} onOpen={() => open(MAIN_TALK)}
        onDrag={(event) => holdThing(event, MAIN_TALK, t("theme.main"))} end={fresh && <span className="gl-new" role="img" aria-label={t("theme.main.new")} />} />
      <SideGroup icon="write" hue="yellow" name={t("desk.notes")} add={t("desk.add.page")} onAdd={add("page")} acts={folder.order} fold={notes} has={folder.has || lent.length > 0} lit={within === "notes"}
        drop={place("notes", (event) => (carried(event.dataTransfer) === "files" ? "inside" : null), (event) => letGo(event))}>
        <div className="gl-tree" data-k="yellow">{folder.tree}</div>
        {lent.map(row)}
      </SideGroup>
      <SideGroup icon="link" hue="pink" name={t("desk.links")} add={t("desk.add.link")} onAdd={add("web")} fold={webs} has={links.length > 0} lit={within === "links"}
        drop={place("links", (event) => (carried(event.dataTransfer) === "address" ? "inside" : null), (event) => letGo(event))}>
        {links.map(row)}
      </SideGroup>
      {adding && (
        <ThingPick key={adding.kind} by={adding.by} label={t(adding.kind === "web" ? "desk.add.link" : "desk.add.page")} kinds={adding.kind === "web" ? WEBS : PAGES}
          near={near} nearName={t(adding.kind === "web" ? "theme.add.fromLinks" : "theme.add.fromNotes")} has={(thing) => isTheirs(theme, thing)} pool={pool} making={making} blank
          onPick={(come) => theme.keep(come)} onMade={open} onClose={() => setAdding(null)} />
      )}
      {menu && <ActMenu key={menu.thing} by={menu.by} label={things.name(menu.thing)} acts={keptActs(theme, menu.thing)} onClose={() => setMenu(null)} />}
    </Side>
  );
}
