/** What a page of the workspace is, to the shell: its name and lines, and how it is drawn (`PageDef`), and what it is
 * handed when it is (`PageProps`). A module's interface writes its pages against this (pages/<module>/page.tsx); the
 * shell collects them into one table (pages.tsx). */
import type { Told } from "../workspace/useNotices.ts";
import type { ReactNode } from "react";
import type { Area, CoreEvent, StateResponse, ViewContext } from "@zirma/protocol";
import type { ArchiveConversation } from "./useArchive.tsx";
import type { Key } from "../i18n/index.ts";
import type { ModuleId, ModuleSnapshots } from "../modules.ts";
import type { PageLine } from "./about.ts";
import type { IconName } from "./icons.tsx";

export interface NamePreference { name: string | null; saveName(name: string): Promise<void> }

export interface ChatProps {
  /** The open conversation (the route's `selected`), or null for a new one. */
  selected: string | null;
  /** Opens one here, or a new one (null). */
  onSelect(id: string | null): void;
  /** The user was just taken here to `selected` (⌘K, a link in a reply), and the page says so once it shows it. */
  arriving: boolean;
  onArrived(): void;
  onShowArchive(): void;
  onArchive: ArchiveConversation;
  highlighted: ReadonlySet<string>;
  pageTitle(view: string): string | undefined;
  automationTitle(id: string): string | undefined;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  onView(module: string, view: string): void;
}

export interface DevProps {
  state: StateResponse;
  /** The open session, or null for the new-session screen. */
  session: string | null;
  /** A fresh composer: opened with the + beside a project in the sidebar, or with work an everyday conversation handed
   * over in it (`draft`, the key its words are kept under; with no project when the user is to pick one). */
  newSession: { projectId?: string; draft?: string; key: number } | null;
  onSession(id: string | null): void;
  refresh(): void;
  highlighted: ReadonlySet<string>;
  onEvent(listener: (event: CoreEvent) => void): () => void;
  pageTitle(view: string): string | undefined;
  automationTitle(id: string): string | undefined;
}

export interface PageProps<S = unknown> extends NamePreference {
  /** A module page's own snapshot (see `modulePage`); nothing a core page reads. */
  snapshot: S;
  /** Reload the current snapshot after a user action. */
  refresh(): void;
  /** Subjects (like `todo:abc`) Zirma changed in the last few seconds. */
  fresh: ReadonlySet<string>;
  /** The shared areas of life (core's kernel), for pages that sort by them. */
  areas: Area[];
  /** Core pages only: the whole state, and ways to reach the rest of the workspace. */
  state: StateResponse;
  focus: string | null;
  onFocused(): void;
  openConversation(conversationId: string, runId?: string): void;
  /** To another page, and to one thing on it: an Inbox item (`p:…`), a letter (`<account>|<id>`). */
  go(page: string, item?: string): void;
  /** The thing a page was asked to bring up, and how it says it has. Mail's; Today has `focus`. */
  item: string | null;
  onItem(): void;
  /** The Code page: its open session and what a conversation needs. */
  dev: Omit<DevProps, "state">;
  /** The Chats page: the open conversation and what a conversation needs (docs/design/chat.md). */
  chat: ChatProps;
  /** The bar under the page: where words about a thing picked on this page are written. */
  line: PageLine;
  /** For a page that `says`: what Zirma would have come up to say while it was in front. */
  told: Told;
  /** For a page with `side`: where its own side column goes (the sidebar's place; it slides in and out of view there,
   * and stays the page's while the user looks at the pages list), or null when there is no sidebar (a phone, the
   * sidebar folded). Then the page keeps its column inside itself. */
  side: HTMLElement | null;
  /** On a phone, where a page puts buttons of its own in its head (the page's name and the arrows back and forward),
   * so they are not a second row under it; null where there is no such head (a wider screen has the top bar). The end
   * is the head's right edge, after the arrows, where a page's ··· menu goes. */
  head: PageHeadSlots | null;
  /** On a wider screen, the part of the top bar that is the page's (its name and facts stand there otherwise), for a
   * page that has more to show there; null on a phone, which has no top bar. */
  bar: PageBar | null;
}

/** The page's part of the top bar. A page draws into `host` and says so with `hold(true)`: the page's name and facts
 * step aside, in the page's own colour. `hold(false)` gives the bar back. A page with steps of its own (what a goal's
 * desk showed before) hands them to the bar's ‹ › with `steps`, which go through them before the pages before it;
 * `steps(null)` gives the arrows back to the pages alone. */
export interface PageBar { host: HTMLElement; hold(held: boolean): void; steps(steps: PageSteps | null): void }
/** A page's own ‹ ›: each there while there is a step that way. */
export interface PageSteps { back?(): void; forward?(): void }

/** The page's head on a phone, for a page's own buttons: before its name, and after the arrows at its right end. */
export interface PageHeadSlots { start: HTMLElement; end: HTMLElement }

/** What a module's part of Settings is handed. `local`: this device is the Mac the home node runs on. */
export interface SettingsPartProps { state: StateResponse; local: boolean }

export interface PageDef<S = unknown> {
  /** `<module>.<view>`, as the home node names the view. */
  key: string;
  title: string;
  icon: IconName;
  /** Category colour slot (tokens.css `data-k`). */
  k: string;
  /** Sidebar group. Today ("today") has its own row at the top of daily navigation. "dev" and "goals" are
   * workspaces of their own, switched to from the top bar. */
  group: "today" | "work" | "modules" | "dev" | "goals" | "system";
  /** The page draws its own top (no title and summary above it), and Zirma's panel steps aside for it. */
  bare?: boolean;
  /** A bare page that is not itself a conversation keeps Zirma where the other pages have it (Notes): the ask bar
   * under the page, and the panel beside it when opened. */
  ask?: boolean;
  /** The page brings its own side column (Notes: its page tree). While it is open the sidebar's pages list slides
   * away and the page's column takes its place, with a row back to the list at its top. Not a mode: leaving the page
   * brings the list back. */
  side?: boolean;
  /** A number for the sidebar, or nothing. */
  badge?(snapshot: S, state: StateResponse): number | undefined;
  /** The badge counts things waiting on you (amber on the phone's dock); without it, it is only how many there are. */
  badgeWaits?: boolean;
  /** The page says what Zirma would come up to say, where the thing lives on it (Today): while it is in front no card
   * comes up over it, and the notices reach it as `PageProps.told` (workspace/useNotices.ts). */
  says?: boolean;
  /** A small mark beside the name: something new waits to be read there (Chats: a reply not yet read). */
  dot?(snapshot: S, state: StateResponse): boolean;
  /** One plain line under the page title: the facts. It also tells Zirma what you were looking at when you ask.
   * `item`: what the address names on the page, for a page whose facts follow it (Goals: the folder that is open). */
  summary?(snapshot: S, state: StateResponse, item?: string | null): string;
  /** What the quiet line beside the page's name says when it is not the summary: 今天 shows the date, since its
   * facts are the page itself. */
  topline?(state: StateResponse): string;
  /** Zirma's line about the page, shown under its name while nothing is going on. A few words: how many things,
   * not a sentence about them. */
  headline?(snapshot: S, state: StateResponse): string;
  /** What is open on the page, when it shows one thing among many (Notes: the page being read). A question asked
   * from here carries it, so "this page" needs no name. */
  open?(snapshot: S, item: string | null, state: StateResponse): { id: string; title?: string } | undefined;
  /** The module whose things this page shows, when they are not its own (Goals: a thing's pages are pages of the
   * notes). A question asked here says so (ViewContext.things): the thing keeps one list of conversations wherever it
   * is open, and its module's tools take "this page" as theirs. */
  things?: ModuleId;
  /** The web pages in sight on it, by the names of their browser panes (ViewContext.panes). */
  panes?(state: StateResponse, item: string | null): ViewContext["panes"];
  /** What the line under the page says while it is empty: the page's job, drawn in Zirma's colour, then the rest
   * (「**加一件待办**，或说一句…」, docs/design/one-line.md 7.4). None: the line's own 「问 Zirma」.
   * `item`: what the address names on the page (Notes: the page being read). */
  hint?(snapshot: S, state: StateResponse, item?: string | null): readonly [job: Key, rest: Key] | undefined;
  /** What can be said from this page, over the line while it is empty: one thing to put in, one to keep right, one
   * to understand (one-line.md 7.2). Tapped, one is put in the field to be changed or sent. */
  suggestions?(snapshot: S, state: StateResponse, item?: string | null): Key[];
  render(props: PageProps<S>): ReactNode;
  /** The module's own part of Settings, drawn in the tab of its name (Notes: the folder its pages are in, the ways to
   * start a page), so Settings holds no module's code. */
  settings?(props: SettingsPartProps): ReactNode;
}

/** What each of a page's lines gives when it throws: nothing to show. */
const quiet = { badge: undefined, dot: false, summary: "", headline: "", open: undefined, hint: undefined, suggestions: [] } as const;

/** A module's page: its lines and its body get that module's snapshot, typed. The registry keeps every page as a plain
 * `PageDef`; the shell hands each page `state.modules[moduleOf(page)]`, which the key makes this module's.
 *
 * The lines are drawn outside the page (the sidebar's count, the top bar, Today, the chips), where a snapshot the code
 * did not expect would take the whole window down. So each one that throws says nothing instead, and the error is
 * logged once; the page's body, drawn inside the page's own guard (shell/Crash.tsx), is where the failure shows. */
export function modulePage<K extends ModuleId>(_module: K, page: PageDef<ModuleSnapshots[K] | undefined> & { key: `${K}.${string}` }): PageDef {
  const lines = page as unknown as Record<keyof typeof quiet, ((...args: unknown[]) => unknown) | undefined>;
  for (const name of Object.keys(quiet) as (keyof typeof quiet)[]) {
    const line = lines[name];
    if (!line) continue;
    let logged = false;
    // In place, not a copy: a page's `title` is a getter that follows the language.
    lines[name] = (...args) => {
      try {
        return line(...args);
      } catch (error) {
        if (!logged) { logged = true; console.error(`[zirma] ${page.key}: its ${name} failed`, error); }
        return quiet[name];
      }
    };
  }
  return page as unknown as PageDef;
}
