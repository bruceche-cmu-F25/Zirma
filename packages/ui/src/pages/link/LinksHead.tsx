/** The head over the Links page's column: where it is in the tree, filing by Zirma, list or cards, and the rest in a menu. */
import { useState } from "react";
import type { AutoFileState } from "@zirma/module-links/types";
import { t } from "../../i18n/index.ts";
import { AutoFileButton } from "./LinkAutoFile.tsx";
import { Menu } from "./LinksTree.tsx";
import { Icon } from "../../shell/icons.tsx";
import type { LinkPlace } from "./useLinkPlace.ts";

export function LinksHead({ place, go, drill, searching, count, autoFile, onImport, treeToggle }: {
  place: Pick<LinkPlace, "crumbs" | "crumbNodes" | "back" | "view" | "setView">;
  go(node: string): void;
  /** A narrow page with the tree folded into it: one name and a way back, not the whole path. */
  drill: boolean;
  searching: boolean;
  count: number | undefined;
  autoFile: { state: AutoFileState | undefined; busy: boolean; press(): void };
  onImport(): void;
  /** Showing or hiding the tree beside the list, where the page has room for one of its own. */
  treeToggle?: { shown: boolean; toggle(): void };
}) {
  const { crumbs, crumbNodes, back, view } = place;
  const [menu, setMenu] = useState(false);
  const chosen = (act: () => void) => () => { setMenu(false); act(); };
  return (
    <div className="lk-head">
      {drill && back && !searching && <button type="button" className="lk-back" onClick={() => go(back)} aria-label={t("links.back")}><Icon name="back" /></button>}
      <h2 className="lk-crumbs">
        {searching ? <span>{t("links.search.title")}</span> : drill ? <span>{crumbs[crumbs.length - 1]}</span> : crumbs.map((name, index) => index < crumbs.length - 1 && crumbNodes[index]
          ? <span key={index}><button type="button" onClick={() => go(crumbNodes[index])}>{name}</button><span className="sep">›</span></span>
          : <span key={index}>{name}</span>)}
        {!searching && <span className="count">{count}</span>}
      </h2>
      <AutoFileButton state={autoFile.state} busy={autoFile.busy} onPress={autoFile.press} />
      <div className="lk-views" role="group" aria-label={t("links.view.label")}>
        <button type="button" aria-pressed={view === "list"} aria-label={t("links.view.list")} title={t("links.view.list")} onClick={() => place.setView("list")}><Icon name="list" /></button>
        <button type="button" aria-pressed={view === "grid"} aria-label={t("links.view.grid")} title={t("links.view.grid")} onClick={() => place.setView("grid")}><Icon name="cards" /></button>
      </div>
      <span className="lk-more-wrap">
        <button type="button" className="lk-icon-btn" aria-label={t("links.more")} title={t("links.more")} aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
        {menu && <Menu onClose={() => setMenu(false)}>
          {autoFile.state && <button type="button" role="menuitem" className="la-menu-item" onClick={chosen(autoFile.press)}>
            {t("links.auto.button")}{autoFile.state.enabled ? ` · ${t("links.auto.onShort")}` : ""}</button>}
          <button type="button" role="menuitem" onClick={chosen(onImport)}>{t("links.import.title")}…</button>
          {treeToggle && <button type="button" role="menuitem" onClick={chosen(treeToggle.toggle)}>{t(treeToggle.shown ? "links.tree.hide" : "links.tree.show")}</button>}
        </Menu>}
      </span>
    </div>
  );
}
