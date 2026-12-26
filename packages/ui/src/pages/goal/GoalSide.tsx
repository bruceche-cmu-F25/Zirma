/** The side of an open goal (docs/design/desk.md §17.1), the same whatever is open: the way back to every goal, its
 * overview, its main thread, its notes, its links. The notes are its folder in the notes' own tree (NoteTree.tsx
 * `FolderTree`), and after them the pages taken from elsewhere, which are only pointed to; the links are one line each, in
 * the order the user drags them to. What is open is lit, the one in use the darker of two. A row pressed fills the middle;
 * dragged over the page, it goes beside what is there (MiddleSheets.tsx). */
import { useEffect, useEffectEvent, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import type { FolderSide } from "../note/Notes.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { movedBeside } from "./benchBook.ts";
import { carried, dropped, edgeOf, heldItem, holdItem, useDropPlaces } from "./drag.ts";
import { ActMenu } from "./Float.tsx";
import { groupRow, useFolds } from "./folds.ts";
import { itemName, ItemMark, type ItemKind } from "./names.tsx";
import { besideOf, inUse, isWeb, THREAD_ITEM, itemFrom } from "./middle.ts";
import { Side, SideGroup, SideRow } from "./Side.tsx";
import { isTheirs, keptActs, nearby, type OpenGoal } from "./openGoal.ts";
import { ItemPick } from "./ItemPick.tsx";

const PAGES = ["page"] as const, WEBS = ["web"] as const;

export function GoalSide({ opened, folder, fresh, settings, onOverview, onAll }: {
  opened: OpenGoal;
  folder: FolderSide;
  /** Something new was said in the main thread, not read yet. */
  fresh: boolean;
  settings: ReactNode;
  onOverview(): void;
  onAll(): void;
}) {
  const { goal, pool, making, middle, lists } = opened, { info } = pool, { tuck } = folder;
  const used = inUse(middle), beside = besideOf(middle);
  const [adding, setAdding] = useState<{ kind: ItemKind; by: HTMLElement } | null>(null);
  const [menu, setMenu] = useState<{ item: string; by: HTMLElement } | null>(null);
  const place = useDropPlaces<"before" | "after" | "inside">();
  const links = useMemo(() => lists.kept.filter((one) => one.kind === "web"), [lists]);
  const lent = useMemo(() => lists.kept.filter((one) => one.kind === "page"), [lists]);
  const urls = links.map(itemFrom);
  const folds = useFolds(), notes = folds(groupRow(goal.id, "page"), true), webs = folds(groupRow(goal.id, "web"), true);
  const within = used !== null && used !== THREAD_ITEM && isTheirs(opened, used) ? (isWeb(used) ? "links" : "notes") : null;

  // Folded into a drawer, it goes as soon as something else is out, whatever put it there.
  const tucked = useEffectEvent(tuck);
  useEffect(() => tucked(), [used, beside]);
  const open = (item: string) => { opened.open(item); tuck(); };
  const near = useMemo(() => (adding ? nearby({ pool, goal, lists }, adding.kind) : []), [adding, pool, goal, lists]);
  const add = (kind: ItemKind) => (by: HTMLElement) => setAdding((was) => (was?.by === by ? null : { kind, by }));
  const letGo = (event: DragEvent<HTMLElement>, before?: string) => void dropped(event, making).then((come) => { if (come.length) opened.keep(come, before); });
  /** Let go on a link: one of the links moves there, an address from elsewhere is put there. */
  const letGoAt = (event: DragEvent<HTMLElement>, link: string, edge: "before" | "after") => {
    const held = heldItem();
    if (held) opened.sort("kept", movedBeside(urls, held, link, edge));
    else letGo(event, edge === "before" ? link : urls[urls.indexOf(link) + 1]);
  };
  const row = (entry: (typeof lists.kept)[number]) => {
    const item = itemFrom(entry), name = itemName(entry, item, info, middle.web), web = isWeb(item), gone = !web && !opened.there(item);
    return (
      <SideRow key={item} depth={0} mark={<ItemMark item={item} info={info} />} name={name} title={gone ? t("bench.links.gone") : web ? `${name}\n${hostOf(item)}` : `${name}\n${item}`}
        current={used === item} lit={beside === item} gone={gone} onOpen={() => open(item)} onDrag={gone ? undefined : (event) => holdItem(event, item, name)}
        onMenu={(by) => setMenu((was) => (was?.by === by ? null : { item, by }))}
        drop={web ? place(item, (event) => (carried(event.dataTransfer) === "address" || (heldItem() && heldItem() !== item && urls.includes(heldItem()!)) ? edgeOf(event) : null), (event, edge) => letGoAt(event, item, edge)) : undefined} />
    );
  };
  return (
    <Side label={goal.name} back={t("shelf.all")} onBack={onAll} end={settings}>
      <SideRow mark={<span className="gl-mark" data-k={goal.hue}><Icon name="home" /></span>} name={t("thing.home")} current={used === null} onOpen={() => { onOverview(); tuck(); }} />
      <SideRow mark={<ItemMark item={THREAD_ITEM} info={info} />} name={t("theme.main")} current={used === THREAD_ITEM} lit={beside === THREAD_ITEM} onOpen={() => open(THREAD_ITEM)}
        onDrag={(event) => holdItem(event, THREAD_ITEM, t("theme.main"))} end={fresh && <span className="gl-new" role="img" aria-label={t("theme.main.new")} />} />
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
        <ItemPick key={adding.kind} by={adding.by} label={t(adding.kind === "web" ? "desk.add.link" : "desk.add.page")} kinds={adding.kind === "web" ? WEBS : PAGES}
          near={near} nearName={t(adding.kind === "web" ? "theme.add.fromLinks" : "theme.add.fromNotes")} has={(item) => isTheirs(opened, item)} pool={pool} making={making} blank
          onPick={(come) => opened.keep(come)} onMade={open} onClose={() => setAdding(null)} />
      )}
      {menu && <ActMenu key={menu.item} by={menu.by} label={info.name(menu.item)} acts={keptActs(opened, menu.item)} onClose={() => setMenu(null)} />}
    </Side>
  );
}
