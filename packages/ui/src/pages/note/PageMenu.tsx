/** The open page's ··· menu, top right: a page under it, moving it (into a long-term thing's folder too), its icon, its history, 规整 with the pages under it,
 * printing, showing it in Finder (on the Mac the home node runs on), keeping one of Zirma's pages, the editor's help,
 * deleting it. Its icon and where to move it are chosen in a menu of their own. A press outside it, or Escape, shuts
 * whichever is open. */
import { useRef, useState } from "react";
import { PAGE_ICONS } from "@zirma/module-notes/types";
import type { NotePage, PageDetail } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { usePressAway } from "../../shell/useMenu.ts";
import { PageGlyph } from "./pageIcons.tsx";

export type PageMenuOpen = "more" | "icon" | "move" | "thing" | null;

/** On the Mac the home node runs on, things can be shown in its Finder. */
const onThisMac = typeof location !== "undefined" && ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);

export function PageMenu({ menu, setMenu, page, detail, yours, historyOpen, things, order, acts }: {
  menu: PageMenuOpen; setMenu(menu: PageMenuOpen): void;
  page: NotePage | null; detail: PageDetail | null;
  /** The user's pages: where this one can be moved. */
  yours: NotePage[];
  historyOpen: boolean;
  /** The long-term things this page can be put into (docs/design/workbench.md §3); none for a page that is in one. */
  things?: ReadonlyArray<{ id: string; name: string; folder: string }>;
  /** How the pages under this one are put in order, when there are several. Beside them on a wide page; where they are
   * one row to swipe (a phone, a narrow window) the choice is here, at the menu's foot (`.nt-menu-order`). */
  order?: { value: string; options: readonly { value: string; label: string }[]; set(value: string): void };
  acts: {
    newSub(): void; history(): void; print(): void; reveal(): void; help(): void; remove(): void;
    icon(name: string | null): void; move(parent: string | null): void; adopt(): void;
    /** 规整 this page with the pages under it; none without the bar under the page. */
    connect?(): void;
    intoThing?(thing: { name: string; folder: string }): void;
  };
}) {
  const [filter, setFilter] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  usePressAway(menu !== null, wrap, () => setMenu(null));
  /** The page when it is the user's own (not one Zirma keeps). */
  const mine = page && !page.zirma ? page : null;
  return (
    <div className="nt-menu-wrap" ref={wrap}>
      <button type="button" className="nt-ib" onClick={() => setMenu(menu === "more" ? null : "more")} aria-label={t("notes.more")} aria-expanded={menu === "more"}><Icon name="more" /></button>
      {menu === "more" && <div className="nt-menu" role="menu">
        {mine && <button type="button" role="menuitem" onClick={() => { setMenu(null); acts.newSub(); }}>{t("notes.newSub")}</button>}
        {mine && <button type="button" role="menuitem" onClick={() => { setFilter(""); setMenu("move"); }}>{t("notes.moveTo")}</button>}
        {mine && !!things?.length && acts.intoThing && <button type="button" role="menuitem" onClick={() => setMenu("thing")}>{t("notes.thing.into")}</button>}
        {mine?.file && <button type="button" role="menuitem" onClick={() => setMenu("icon")}>{detail?.icon ? t("notes.icon.change") : t("notes.icon.add")}</button>}
        <button type="button" role="menuitem" aria-pressed={historyOpen} onClick={() => { setMenu(null); acts.history(); }}>{t("notes.history")}</button>
        {mine?.file && acts.connect && <button type="button" role="menuitem" onClick={() => { setMenu(null); acts.connect!(); }}>{t("notes.connect.withKids")}</button>}
        {page?.file && <button type="button" role="menuitem" onClick={() => { setMenu(null); acts.print(); }}>{t("notes.print")}</button>}
        {onThisMac && <button type="button" role="menuitem" onClick={() => { setMenu(null); acts.reveal(); }}>{t("notes.reveal")}</button>}
        {page?.zirma && page.file && <button type="button" role="menuitem" onClick={acts.adopt}>{t("notes.kept.adopt")}</button>}
        {mine && <button type="button" role="menuitem" onClick={() => { setMenu(null); acts.help(); }}>{t("notes.help.open")}</button>}
        {page?.file !== false && page && <button type="button" role="menuitem" className="nt-bad" onClick={acts.remove}>{t("notes.delete")}</button>}
        {order && <div className="nt-menu-order">
          <p>{t("notes.order.label")}</p>
          {order.options.map((one) => (
            <button type="button" key={one.value} role="menuitemradio" aria-checked={one.value === order.value} onClick={() => { setMenu(null); order.set(one.value); }}>
              <span>{one.label}</span>{one.value === order.value && <Icon name="check" />}
            </button>
          ))}
        </div>}
      </div>}
      {menu === "icon" && detail && (
        <div className="nt-menu nt-icons" role="menu" aria-label={t("notes.icon.change")}>
          {PAGE_ICONS.map((name) => <button type="button" key={name} role="menuitemradio" aria-checked={detail.icon === name} aria-label={name} title={name} onClick={() => acts.icon(name)}><PageGlyph name={name} size={18} /></button>)}
          {detail.icon && <button type="button" className="nt-icons-off" onClick={() => acts.icon(null)}>{t("notes.icon.remove")}</button>}
        </div>
      )}
      {menu === "thing" && page && things && (
        <div className="nt-menu nt-move" role="menu" aria-label={t("notes.thing.into")}>
          <div className="nt-move-list">
            {things.map((one) => <button type="button" key={one.id} role="menuitem" onClick={() => acts.intoThing?.(one)}><Icon name="folder" /><span>{one.name}</span></button>)}
          </div>
        </div>
      )}
      {menu === "move" && page && (
        <div className="nt-menu nt-move" role="dialog" aria-label={t("notes.moveTo")}>
          <input autoFocus value={filter} placeholder={t("notes.moveFilter")} aria-label={t("notes.moveFilter")} onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") setMenu(null); }} />
          <div className="nt-move-list">
            {page.parent !== null && !filter && <button type="button" onClick={() => acts.move(null)}><Icon name="home" /><span>{t("notes.moveTop")}</span></button>}
            {yours.filter((one) => one.id !== page.id && !one.id.startsWith(`${page.id}/`) && one.id !== page.parent && one.id.toLowerCase().includes(filter.trim().toLowerCase()))
              .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 50).map((one) => (
                <button type="button" key={one.id} onClick={() => acts.move(one.id)}><PageGlyph name={one.icon} /><span>{one.id}</span></button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
