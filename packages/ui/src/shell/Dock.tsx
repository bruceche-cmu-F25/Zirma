import { useRef, type CSSProperties, type ReactNode } from "react";
import type { QuickTalk } from "../voice/useQuickTalk.ts";
import type { StateResponse } from "@zirma/protocol";
import type { FigureState } from "../entity/tesseract.js";
import { Figure } from "./Figure.tsx";
import { t, getAssistant } from "../i18n/index.ts";
import { useDockShortcut } from "../prefs.ts";
import { Icon } from "./icons.tsx";
import { dockOrder, moduleOf, type PageDef } from "./pages.tsx";

export interface DockProps {
  state: StateResponse;
  pages: PageDef[];
  page: string;
  figure: FigureState;
  onPage(key: string): void;
  onZirma(): void;
  /** Open the sidebar's sheet: every page, the conversations, the settings. */
  onMenu(): void;
  /** Back from the ask bar to the tabs. */
  onTabs(): void;
  /** The ask bar, while it has the tabs' place: Zirma's circle has opened into it, and the pill is down to its three
   * lines. */
  ask?: ReactNode;
  /** Zirma's sheet is growing over it: nothing in it can be used. */
  covered?: boolean;
  /** Quick talk: holding Zirma is talking to it; letting go sends. */
  talk?: QuickTalk;
}

/** Held this long, a press on Zirma is talking, not a tap. */
const HOLD_MS = 350;

/** The phone's dock, two bubbles floating over the foot of the page. At the left one pill, icons alone: three
 * lines for the sidebar's sheet (it comes in from that side, and holds every page), then 今天 and the daily pages,
 * this device's optional shortcut, and Chats beside Zirma. At the right Zirma, in a circle of its own.
 * Each button's name is its label for a screen reader; the page in view says its name at its top.
 * Opening a page, or tapping Zirma, swaps the two bubbles' widths: the pill draws in to its three lines, and Zirma's
 * circle opens leftwards into the ask bar with Zirma at its head. The three lines then bring the pill back, and are
 * the menu again once it is out. With the bar open, tapping Zirma opens the whole conversation. Holding Zirma is
 * quick talk (docs/design/voice.md §1.1): it listens while held, and what was said is sent on letting go. */
export function Dock({ state, pages, page, figure, onPage, onZirma, onMenu, onTabs, ask, covered, talk }: DockProps) {
  const hold = useRef<{ timer: number; talking: boolean } | null>(null);
  const listening = talk?.state === "recording" || talk?.state === "starting";
  // Drawn again with the ask bar in it (Zirma's sheet going back into it): the bar is there, it does not open anew.
  const kept = useRef(!!ask);
  if (!ask) kept.current = false;
  const shortcut = useDockShortcut();
  const tabs = dockOrder(pages, shortcut);
  // The Chats button counts the everyday conversations waiting on you; the menu counts the rest (development sessions,
  // listed in the sheet), so nothing is counted twice or lost when Chats is hidden.
  const chats = tabs.find((item) => item.key === "core.chat");
  const shown = chats?.badge?.(state.modules[moduleOf(chats)], state) ?? 0;
  const waiting = state.conversations.reduce((sum, conversation) => sum + conversation.attention, 0) - shown;
  // Drawn in to the three lines, the pill has only their count to say that Chats has something waiting.
  const count = ask ? waiting + shown : waiting;
  const menu = t(ask ? "nav.tabs" : "nav.menu");
  const button = (item: PageDef) => {
    const count = item.badge?.(state.modules[moduleOf(item)], state);
    return (
      <button type="button" key={item.key} inert={!!ask} data-k={item.k} data-page={item.key} aria-label={count ? `${item.title} (${count})` : item.title} title={item.title} aria-current={page === item.key ? "page" : undefined} onClick={() => onPage(item.key)}>
        <Icon name={item.icon} />{count ? <span className="count" data-waits={item.badgeWaits || undefined}>{count}</span> : null}
      </button>
    );
  };
  return (
    <nav className="dock" aria-label={t("nav.label")} data-asking={ask ? "" : undefined} data-kept={kept.current || undefined} inert={covered} style={{ "--tabs": tabs.length + 1 } as CSSProperties}>
      <div className="dock-tabs">
        <button type="button" onClick={ask ? onTabs : onMenu} aria-label={menu} title={menu}>
          <Icon name="menu" />{count ? <span className="count" data-waits>{count}</span> : null}
        </button>
        {tabs.map(button)}
      </div>
      {listening && <span className="dock-listening" role="status" style={{ "--level": talk!.dictation.level.toFixed(2) } as CSSProperties}>{t("voice.quick.listening")}</span>}
      <div className="dock-line">
        <button type="button" className="dock-zirma" aria-label={getAssistant()} data-listening={listening || undefined}
          onPointerDown={(event) => {
            if (!talk || event.button !== 0) return;
            const held = { timer: 0, talking: false };
            held.timer = window.setTimeout(() => { held.talking = true; talk.start(); }, HOLD_MS);
            hold.current = held;
          }}
          onPointerUp={() => {
            const held = hold.current;
            hold.current = null;
            if (held) window.clearTimeout(held.timer);
            if (held?.talking) talk?.finish();
          }}
          onPointerCancel={() => { const held = hold.current; hold.current = null; if (held) { window.clearTimeout(held.timer); if (held.talking) talk?.cancel(); } }}
          onContextMenu={(event) => event.preventDefault()}
          // A hold ends in a click too: that one is not a tap.
          onClick={(event) => { if (talk && talk.state !== "idle") { event.preventDefault(); return; } onZirma(); }}
        ><Figure state={figure} size={40} anchor centered /></button>
        {ask}
      </div>
    </nav>
  );
}
