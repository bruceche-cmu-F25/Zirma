/** The workspace's pages, as one table. A module's page is one of its views: the home node says which exist
 * (StateResponse.views), and the module's own folder says how to draw them (pages/<module>/page.tsx). Adding a module's
 * interface is adding its folder and one line to the table below. The pages that belong to the shell (`core.*`:
 * today, the inbox, automations, chats, coding, settings) are written here and read the core's state.
 */
import type { StateResponse, ViewContext } from "@zirma/protocol";
import { Automations } from "../views/automations/Automations.tsx";
import { automationTitle, whenText } from "./automationText.ts";
import { Chats, dailyConversations } from "../views/chats/Chats.tsx";
import { intlLocale, t } from "../i18n/index.ts";
import { calendarPages } from "../pages/calendar/page.tsx";
import { goalPages } from "../pages/goal/page.tsx";
import { linkPages } from "../pages/link/page.tsx";
import { mailPages } from "../pages/mail/page.tsx";
import { notePages } from "../pages/note/page.tsx";
import { todoPages } from "../pages/todo/page.tsx";
import { sessionsOf } from "../views/dev/sessions.ts";
import { Today } from "../views/today/Today.tsx";
import { waitingCount } from "./inbox.ts";
import { lazyPage } from "./lazyPage.tsx";
import type { IconName } from "./icons.tsx";
import type { PageDef } from "./page.ts";
import { todayModel, todaySummary } from "./today.ts";

export type { PageDef, PageProps, SettingsPartProps } from "./page.ts";

// Loaded when first opened (lazyPage.tsx): the two pages with the most code of their own that a window may never show.
const Dev = lazyPage(() => import("../views/dev/Dev.tsx").then((module) => module.Dev));
const Settings = lazyPage(() => import("../views/settings/Settings.tsx").then((module) => module.Settings));

/** The automation that fires next, if any is on. */
function soonest(state: StateResponse) {
  return (state.automations ?? []).filter((automation) => automation.enabled && automation.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0];
}

/** In the order the sidebar lists them until the user says otherwise (Settings → General → Pages). */
const PAGES: PageDef[] = [
  // First, so it is where the app opens: what is next and where to go in (docs/design/today-and-inbox.md).
  {
    key: "core.today", get title() { return t("page.today"); }, icon: "home", k: "zirma", group: "today",
    // What waits on the user is decided here now (docs/design/status-and-speech.md §6): its count is on this page.
    badge: (_, state) => waitingCount(state),
    badgeWaits: true,
    says: true,
    summary: (_, state) => todaySummary(state),
    topline: (state) => {
      const [y, m, d] = todayModel(state).date.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString(intlLocale(), { month: "long", day: "numeric", weekday: "short" });
    },
    headline: (_, state) => todaySummary(state),
    // Anything that comes to mind: Zirma tells a todo from an event (one-line.md 7.2).
    hint: () => ["line.today.job", "line.today.rest"],
    suggestions: () => ["sug.today.event", "sug.todo.add", "sug.todos.first"],
    render: ({ state, name, go, openConversation, line, focus, onFocused, told }) => <Today state={state} name={name} go={go} onOpenConversation={openConversation} line={line} focus={focus} onFocused={onFocused} told={told} />,
  },
  ...calendarPages,
  ...todoPages,
  // Notes leads the modules: the one used most.
  ...notePages,
  ...mailPages,
  ...linkPages,
  {
    key: "core.automations", get title() { return t("page.automations"); }, icon: "clock", k: "green", group: "modules", side: true,
    summary: (_, state) => {
      const all = state.automations ?? [], next = soonest(state);
      if (!all.length) return t("auto.sum.empty");
      return next ? t("auto.sum.next", { on: all.filter((automation) => automation.enabled).length, when: whenText(next.nextAt!) }) : t("auto.sum.off", { n: all.length });
    },
    headline: (_, state) => {
      const next = soonest(state);
      if (!state.automations?.length) return t("head.auto.empty");
      return next ? t("head.auto.next", { name: automationTitle(next), when: whenText(next.nextAt!) }) : t("head.auto.off");
    },
    suggestions: () => ["sug.auto.weekly", "sug.auto.which"],
    render: ({ state, side, openConversation }) => <Automations state={state} side={side} onOpenConversation={openConversation} />,
  },
  {
    key: "core.chat", get title() { return t("page.chat"); }, icon: "chat", k: "zirma", group: "modules", bare: true, side: true,
    badge: (_, state) => dailyConversations(state).reduce((sum, conversation) => sum + conversation.attention, 0) || undefined,
    badgeWaits: true,
    dot: (_, state) => dailyConversations(state).some((conversation) => !!conversation.unreadReplyId),
    summary: (_, state) => t("chat.sum", { n: dailyConversations(state).length }),
    render: ({ state, chat, side, go }) => <Chats state={state} side={side} go={go} {...chat} />,
  },
  {
    key: "core.dev", get title() { return t("page.dev"); }, icon: "code", k: "violet", group: "dev", bare: true,
    badge: (_, state) => sessionsOf(state).reduce((sum, conversation) => sum + conversation.attention, 0) || undefined,
    badgeWaits: true,
    summary: (_, state) => state.projects?.length ? t("page.dev.summary", { n: state.projects.length }) : t("page.dev.none"),
    render: ({ state, dev }) => <Dev state={state} {...dev} />,
  },
  ...goalPages,
  {
    key: "core.settings", get title() { return t("page.settings"); }, icon: "gear", k: "gray", group: "system",
    summary: () => t("page.settings.summary"),
    render: ({ name, saveName, state }) => <Settings name={name} saveName={saveName} state={state} dockOptions={dockPages(listedPages(state)).options} parts={settingsParts(state)} />,
  },
];

/** The pages this home node actually has: the core's, then each module view it offers, in the order the user put
 * them in (Settings → General → Pages), else in registry order. A page keeps its group; the order is within it. */
export function availablePages(state: StateResponse): PageDef[] {
  const offered = new Set(Object.entries(state.views ?? {}).flatMap(([module, views]) => views.map((view) => `${module}.${view.id}`)));
  const order = state.settings?.pages?.order ?? [];
  const rank = (page: PageDef) => { const index = order.indexOf(page.key); return index < 0 ? order.length + PAGES.indexOf(page) : index; };
  return PAGES.filter((page) => page.key.startsWith("core.") || offered.has(page.key)).sort((a, b) => rank(a) - rank(b));
}

/** The modules' own parts of Settings, by module, from the pages this home node has. */
export function settingsParts(state: StateResponse): SettingsParts {
  return Object.fromEntries(availablePages(state).flatMap((page) => page.settings ? [[moduleOf(page), page.settings]] : []));
}
export type SettingsParts = Partial<Record<string, NonNullable<PageDef["settings"]>>>;

/** Which pages the user may take out of the sidebar: everything in the daily workspace. The Today page (where what
 * waits on the user is), coding and Settings stay. */
export const canHide = (page: PageDef): boolean => page.group === "work" || page.group === "modules";

/** The pages the sidebar and the dock list: the available ones the user has not hidden. A hidden page can still be
 * opened from a link to it. */
export function listedPages(state: StateResponse, pages: PageDef[] = availablePages(state)): PageDef[] {
  const hidden = new Set(state.settings?.pages?.hidden ?? []);
  return pages.filter((page) => !(hidden.has(page.key) && canHide(page)));
}

/** Keep the first three daily pages and the Chats page in the dock (docs/design/chat.md §4.4) and offer the remaining
 * pages for the extra shortcut. A Chats page the user has hidden stays out. */
export function dockPages(pages: PageDef[]) {
  const daily = pages.filter((page) => page.group === "today" || page.group === "work").slice(0, 3);
  const chats = pages.find((page) => page.key === "core.chat");
  const fixed = chats ? [...daily, chats] : daily;
  // The Goals workspace has no phone layout yet (docs/design/goals.md 4.13): it is not offered as a shortcut.
  return { daily, chats, fixed, options: pages.filter((page) => !fixed.includes(page) && page.group !== "goals") };
}

/** The dock's pages from left to right: the daily ones, this device's shortcut, then Chats beside Zirma. In the
 * sidebar's order, so a swipe from the edge (swipe.ts) moves through them as the sidebar lists them. */
export function dockOrder(pages: PageDef[], shortcut: string): PageDef[] {
  const { daily, chats, options } = dockPages(pages);
  const extra = options.find((item) => item.key === shortcut);
  return [...daily, ...(extra ? [extra] : []), ...(chats ? [chats] : [])];
}

export const moduleOf = (page: PageDef) => page.key.split(".")[0];

/** The page as Zirma hears about it with a question: which page, its title and its facts. Context, not a request. */
export interface PageView {
  context: ViewContext;
  title: string;
  /** The page's own icon: before its name where a conversation opened beside it says so (conversation/TalkHead.tsx). */
  icon: IconName;
  headline?: string;
  /** What the line under the page says while it is empty: the page's job, then the rest. */
  hint?: { job: string; rest: string };
  suggestions: string[];
}
export function pageView(page: PageDef | undefined, state: StateResponse, item: string | null = null): PageView | undefined {
  if (!page) return undefined;
  const snapshot = state.modules[moduleOf(page)];
  const summary = page.summary?.(snapshot, state, item);
  const open = page.open?.(snapshot, item, state), panes = page.panes?.(state, item);
  const hint = page.hint?.(snapshot, state, item);
  return {
    context: { view: page.key, title: page.title, ...(summary ? { summary } : {}), ...(open ? { open } : {}), ...(page.things ? { things: page.things } : {}), ...(panes ? { panes } : {}) },
    title: page.title,
    icon: page.icon,
    headline: page.headline?.(snapshot, state),
    ...(hint ? { hint: { job: t(hint[0]), rest: t(hint[1]) } } : {}),
    suggestions: (page.suggestions?.(snapshot, state, item) ?? []).map((key) => t(key)),
  };
}
