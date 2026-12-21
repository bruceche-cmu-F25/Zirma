import type { ReactElement } from "react";
import { t } from "../i18n/index.ts";
import { origin, setAppearance, useAppearance, type Appearance } from "../scheme.ts";
import type { FindCommand } from "./find.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MOD } from "./platform.ts";
import { useMenu } from "./useMenu.ts";

export type Mode = "daily" | "dev" | "goals";
const MODE_ICON: Record<Mode, IconName> = { daily: "layers", dev: "code", goals: "scope" };

export interface TopbarProps {
  pageHistory: ReactElement;
  navOpen: boolean;
  /** Folds the sidebar away and brings it back. Absent where there is no sidebar to fold: then the switch stands
   * alone. */
  onNav?: () => void;
  mode: Mode;
  /** The workspaces this device can switch between, in order (daily, Code, Goals). */
  modes: readonly Mode[];
  /** Absent when there is only the daily workspace: then there is nothing to switch. */
  onMode?: (mode: Mode) => void;
  /** The page in view: its name is the bar's title, its facts the quiet line beside it. Absent when no page is in sight. */
  heading?: { title: string; icon: IconName; k: string; summary?: string };
  /** What the ··· at the right holds. */
  more: MoreItems;
  /** Zirma's panel beside the page, and the button that opens and closes it. `toggle` is absent on a page that is
   * itself a conversation and has no panel: the button is dimmed, so what stands beside it keeps its place. */
  zirma: { open: boolean; toggle?: () => void };
  /** Where the page draws in the bar itself (PageProps.bar), and whether it holds the bar: then the page's own things
   * stand in place of its name and facts. */
  own(element: HTMLElement | null): void;
  held: boolean;
}

/**
 * The bar across the top of the window, in two parts divided by the line that runs on down the sidebar's edge.
 * The lead is as wide as the sidebar under it: in the Mac app the window buttons, then the sidebar button, and the
 * switch between the daily workspace, Code and Goals at its right end. The switch belongs with the sidebar it changes, so
 * it goes away with it: while the sidebar is folded the lead is only the sidebar button. (A page that has the whole
 * window has no sidebar to fold: there the lead is only the switch, the way to the other workspaces.) The rest is the page's: its name and its facts,
 * so the page under the bar starts with its contents; at the far right, what is useful on any page: a ··· (search,
 * something new, light/dark), then the button for Zirma's panel beside the page. Settings is at the sidebar's foot
 * (Nav.tsx SettingsRow), and in the ··· while the sidebar is folded away.
 * A page with more to show here than its name (a goal's desk: the things out on it, as folder tabs) draws in the
 * bar's own part, after the arrows, and holds the bar while it does (PageProps.bar).
 * The bar drags the window.
 */
export function Topbar({ pageHistory, navOpen, onNav, mode, modes, onMode, heading, more, zirma, own, held }: TopbarProps) {
  const fold = t(navOpen ? "nav.fold" : "nav.unfold");
  const panel = t(zirma.open ? "cmd.closeZirma" : "cmd.openZirma");
  return (
    <header className="topbar" data-held={held ? "" : undefined}>
      <div className="topbar-lead">
        {onNav && (
          <button type="button" className="icon-btn" onClick={onNav} aria-label={fold} aria-pressed={navOpen} title={`${fold} (${MOD}\\)`}>
            <Icon name="rail" />
          </button>
        )}
        {onMode && (navOpen || !onNav) && (
          <div className="mode-switch" role="group" aria-label={t("top.mode")}>
            {modes.map((id) => (
              <button type="button" key={id} aria-pressed={mode === id} aria-label={t(`top.${id}`)} title={t(`top.${id}`)} onClick={() => onMode(id)}>
                <Icon name={MODE_ICON[id]} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="topbar-main">
        {pageHistory}
        <div className="topbar-own" ref={own} />
        {heading && !held && <h1 className="topbar-title" data-k={heading.k}><Icon name={heading.icon} /><span>{heading.title}</span></h1>}
        {heading?.summary && !held && <p className="topbar-sub">{heading.summary}</p>}
        <div className="topbar-room" />
        <MoreMenu {...more} />
        <button type="button" className="icon-btn" disabled={!zirma.toggle} onClick={zirma.toggle} aria-label={panel} aria-pressed={zirma.open} title={`${panel} (${MOD}.)`}>
          <Icon name="panel" />
        </button>
      </div>
    </header>
  );
}

/** Following the system: a circle, half filled. */
const SystemIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14z" /><path className="fill" d="M10 3a7 7 0 0 0 0 14z" /></svg>
);
const LOOKS: Array<[Appearance, () => ReactElement]> = [
  ["light", () => <Icon name="sun" />],
  ["dark", () => <Icon name="moon" />],
  ["system", SystemIcon],
];

export interface MoreItems {
  onSearch(): void;
  /** Something new, from any page: a conversation, a page of notes, a link. */
  fresh: readonly FindCommand[];
  /** Opens Settings. Only while the sidebar, which has it at its foot, is folded away. */
  onSettings?: () => void;
}

/** The ··· at the right end of the bar: what is useful whatever page is open. A page's own things are in the page. */
function MoreMenu({ onSearch, fresh, onSettings }: MoreItems) {
  const { open, at, toggle, shut } = useMenu();
  const appearance = useAppearance();
  const item = (id: string, icon: IconName, label: string, run: () => void, key?: string) => (
    <button type="button" key={id} role="menuitem" className="top-menu-go" onClick={() => { shut(); run(); }}>
      <Icon name={icon} /><span>{label}</span>{key && <kbd>{key}</kbd>}
    </button>
  );
  return (
    <span className="top-menu" ref={at}>
      <button type="button" className="icon-btn" onClick={toggle} aria-label={t("top.more")} title={t("top.more")} aria-haspopup="menu" aria-expanded={open}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="top-menu-card" role="menu" aria-label={t("top.more")}>
          {item("search", "search", t("pal.label"), onSearch, `${MOD}K`)}
          <hr />
          {fresh.map((one) => item(one.id, one.icon, one.label, one.run))}
          <hr />
          <div className="top-menu-row">
            <span>{t("settings.appearance")}</span>
            <span className="seg" role="radiogroup" aria-label={t("settings.appearance")}>
              {LOOKS.map(([id, Glyph]) => (
                <button type="button" key={id} role="radio" aria-checked={appearance === id} title={t(`settings.appearance.${id}`)}
                  aria-label={t(`settings.appearance.${id}`)} onClick={(event) => setAppearance(id, origin(event))}><Glyph /></button>
              ))}
            </span>
          </div>
          {onSettings && item("settings", "gear", t("page.settings"), onSettings, `${MOD},`)}
        </div>
      )}
    </span>
  );
}
