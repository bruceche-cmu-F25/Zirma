/** Settings, one tab per kind of thing (docs/design/settings-and-connections.md §3.7; the tabs after pi-web's
 * settings panel, github.com/agegr/pi-web, MIT): General, Models, Skills, Connectors, Web, Voice, Accounts, Devices.
 *
 * Paired devices can view subscription usage. Credentials, skills and connectors are managed on the home node. A tab
 * that was opened stays mounted while the page is, so a sign-in that is waiting for the browser is not lost by
 * looking at another tab. The tab last looked at is where the page opens next time, on this device.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { RemoteResponse, StateResponse } from "@zirma/protocol";
import { ApiError } from "../../api.ts";
import { DEVICES } from "../../coreReads.ts";
import { useRead } from "../../useRead.ts";
import { snapshotOf } from "../../modules.ts";
import { Accounts } from "./Accounts.tsx";
import { BrowserSites } from "./BrowserSites.tsx";
import { Connectors } from "./Connectors.tsx";
import { Devices } from "./Devices.tsx";
import { General, type GeneralProps } from "./General.tsx";
import { Areas } from "./Areas.tsx";
import { Preferences } from "./Preferences.tsx";
import { Reminders } from "./Reminders.tsx";
import { PagesSetting } from "./PagesSetting.tsx";
import { ModelSettings } from "./ModelSettings.tsx";
import { SubscriptionUsage } from "./SubscriptionUsage.tsx";
import { Skills } from "./Skills.tsx";
import { VoiceSettings } from "./VoiceSettings.tsx";
import { WebSettings } from "./WebSettings.tsx";
import { t, useLocale, type Key } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { SETTINGS_TAB_EVENT, takeSettingsTab, type SettingsTab } from "../../shell/settingsTab.ts";
import type { SettingsParts } from "../../shell/pages.tsx";
import "./settings.css";

type Tab = SettingsTab;
/** `home`: only where Zirma runs. In the order they are used, most often first: the model and its usage are
 * looked at often; skills and connectors change now and then; the voice, the accounts and the devices are set up
 * once and seldom touched again (muting is in the figure's menu and the menu bar). */
const TABS: Array<{ id: Tab; icon: IconName; home?: true }> = [
  { id: "general", icon: "gear" },
  // Everything about the notes in one place (notes-interaction.md §5), where the notes module is on.
  { id: "notes", icon: "page" },
  { id: "models", icon: "model" },
  { id: "skills", icon: "layers", home: true },
  { id: "connectors", icon: "plug", home: true },
  { id: "web", icon: "globe", home: true },
  { id: "voice", icon: "speaker" },
  { id: "accounts", icon: "person", home: true },
  { id: "devices", icon: "phone" },
];

/** `parts`: the modules' own parts of Settings (shell/pages.tsx), each drawn in its tab: the notes module's in 笔记. */
/** Which sides of a row that scrolls sideways go on past its edge: `start`, `end`, `both`, or null while everything is
 * in sight. The row's styles fade that side, so a name the edge cuts reads as more to scroll to. Read again when the
 * row is scrolled, when it or one of its `items` changes size (the window, the language), and when there are more or
 * fewer of them. */
function useMoreSides(row: RefObject<HTMLElement | null>, items: number): "start" | "end" | "both" | null {
  const [more, setMore] = useState<"start" | "end" | "both" | null>(null);
  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const read = () => {
      const start = element.scrollLeft > 1, end = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      setMore(start && end ? "both" : start ? "start" : end ? "end" : null);
    };
    read();
    element.addEventListener("scroll", read, { passive: true });
    const sizes = new ResizeObserver(read);
    sizes.observe(element);
    for (const item of element.children) sizes.observe(item);
    return () => { element.removeEventListener("scroll", read); sizes.disconnect(); };
  }, [row, items]);
  return more;
}

export function Settings({ name, saveName, dockOptions, state, parts }: GeneralProps & { state: StateResponse; parts: SettingsParts }) {
  useLocale();
  // This device and the others (coreReads.ts), read again on each device's event. Null until known; an older home
  // node without remote access answers 404, which is treated as the Mac; another failure leaves what was known.
  const devices = useRead(DEVICES);
  const remote: RemoteResponse | null | "old" | "unavailable" = devices.data
    ?? (devices.failed ? (devices.failed instanceof ApiError && devices.failed.status === 404 ? "old" : "unavailable") : null);
  const [tab, setTab] = useState<Tab>(takeSettingsTab);
  const [opened, setOpened] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  const list = useRef<HTMLDivElement>(null);

  const device = typeof remote === "object" ? remote : null;
  const local = remote === "old" || device?.local === true;
  const notes = snapshotOf(state, "note") ? parts.note : undefined;
  const tabs = TABS.filter((item) => (local || !item.home) && (item.id !== "devices" || remote !== "old") && (item.id !== "notes" || !!notes));
  // A tab that is the Mac's (asked for from a link) is not this device's to show.
  const shown = tabs.some((item) => item.id === tab) ? tab : "general";
  const more = useMoreSides(list, tabs.length);
  // In a narrow column the row of tabs scrolls sideways: the one that is open is brought into sight.
  useEffect(() => { list.current?.querySelector(`#set-tab-${shown}`)?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [shown, tabs.length]);
  const open = (next: Tab) => {
    setTab(next);
    setOpened((current) => new Set(current).add(next));
  };
  // Sent from elsewhere ("connect a model" on a failed turn): this page may already be open.
  useEffect(() => {
    const go = (event: Event) => { const next = (event as CustomEvent<Tab>).detail; takeSettingsTab(); setTab(next); setOpened((current) => new Set(current).add(next)); };
    window.addEventListener(SETTINGS_TAB_EVENT, go);
    return () => window.removeEventListener(SETTINGS_TAB_EVENT, go);
  }, []);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.findIndex((item) => item.id === shown) + step + tabs.length) % tabs.length].id;
    open(next);
    list.current?.querySelector<HTMLButtonElement>(`#set-tab-${next}`)?.focus();
  };
  const pane = (id: Tab, content: ReactNode) => (opened.has(id) || shown === id) && tabs.some((item) => item.id === id) && (
    <div className="set-pane" role="tabpanel" id={`set-pane-${id}`} aria-labelledby={`set-tab-${id}`} hidden={shown !== id}>{content}</div>
  );

  return (
    <div className="settings">
      <div className="set-tabs" role="tablist" aria-label={t("page.settings")} data-more={more ?? undefined} ref={list} onKeyDown={onKey}>
        {tabs.map((item) => (
          <button type="button" key={item.id} id={`set-tab-${item.id}`} className="set-tab" role="tab" aria-selected={shown === item.id} aria-controls={`set-pane-${item.id}`}
            tabIndex={shown === item.id ? 0 : -1} onClick={() => open(item.id)}>
            <Icon name={item.icon} />{t(`settings.tab.${item.id}` as Key)}
          </button>
        ))}
      </div>
      {pane("general", <><General name={name} saveName={saveName} dockOptions={dockOptions} /><Preferences state={state} /><Reminders state={state} /><Areas state={state} /><PagesSetting state={state} /></>)}
      {pane("notes", notes?.({ state, local }))}
      {pane("voice", <VoiceSettings local={local} assistantName={state.settings.assistantName ?? null} />)}
      {pane("models", local ? <ModelSettings settings={state.settings} /> : remote === null
        ? <p className="quiet" role="status">{t("models.usage.checking")}</p>
        : <SubscriptionUsage />)}
      {pane("accounts", <><Accounts mailboxes={state.settings.mailboxes} /><BrowserSites /></>)}
      {pane("skills", <Skills />)}
      {pane("connectors", <Connectors />)}
      {pane("web", <WebSettings />)}
      {pane("devices", <Devices remote={device} onChange={devices.again} />)}
    </div>
  );
}
