/** What the Mac app's parts share: the home node's config and client, the settings it keeps, and what it holds while
 * it runs, in one object (`state`) so no part reads another's variables. Loaded after boot.ts (main.ts). */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, powerMonitor, shell, type BrowserWindow, type Notification, type Tray } from "electron";
import type { Notice } from "@zirma/protocol";
import { detectLocale, translate, type Key, type Locale } from "@zirma/words/dict";
import type { BrowserPane } from "./browser.ts";
import { HomeClient } from "./client.ts";
import { homeNodeConfig, type HomeNodeMode } from "./home-node.ts";

export const HOTKEY = "Alt+Space";
/** Quick talk (docs/design/voice.md §1.1): press to start talking to Zirma, press again to send. Not ⌥Space, which
 * opens the window here and is a dictation app's default too. */
export const TALK_HOTKEY = "Alt+Shift+Space";
/** Room for the figure to hop and grow and for its speech card; the transparent rest lets clicks through. */
export const PRESENCE_SIZE = { width: 440, height: 280 };

export const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const preload = here("./preload.cjs");
export const config = homeNodeConfig({ runtime: process.execPath, cli: here("../../server/src/cli.ts"), env: process.env });
export const client = new HomeClient(config.port);

/** Where the user left the figure: the window's position and the corner it sits toward. */
export interface FigurePlace { x: number; y: number; h: "left" | "right"; v: "top" | "bottom" }

export const state = {
  /** The main window, made the first time it is shown. */
  main: null as BrowserWindow | null,
  /** The browser pane of the main window (browser.ts); made with the window. */
  pane: null as BrowserPane | null,
  /** The figure's window. */
  presence: null as BrowserWindow | null,
  tray: null as Tray | null,
  /** The app is quitting: closing the main window closes it instead of hiding it. */
  quitting: false,
  /** Who runs the home node: this app under launchd, someone by hand, or no one. */
  mode: "stopped" as HomeNodeMode | "stopped",
  /** The app's own settings (settings.json beside its device id). */
  settings: { showFigure: true } as { showFigure: boolean; figure?: FigurePlace },
  /** This Mac's device id. */
  device: "",
  /** The user's language: their setting on the home node once it is known, the system's until then. */
  locale: detectLocale(app.getLocale()) as Locale,
  /** The assistant's name, as the menus say it. */
  assistant: "",
  /** Whether Zirma is muted, as the home node last said: the menus show it and turn it on and off. */
  muted: false,
  /** Where the figure is, and where a drag of it started. */
  figurePlace: null as FigurePlace | null,
  dragFrom: null as { window: { x: number; y: number }; cursor: { x: number; y: number } } | null,
  /** The read of the home node's state under way, and whether something changed while it was. */
  refreshing: null as Promise<void> | null,
  refreshAgain: false,
  /** When the figure last said how long this Mac was left alone, and what it said. */
  reported: { at: 0, idle: 0 },
  /** The installed app is being updated from the source tree (development only). */
  updating: false,
  /** Zirma is restarting. */
  restarting: false,
  /** System notifications on screen: a reference is kept, or a click after garbage collection is lost. */
  notifications: new Set<Notification>(),
  /** Notices this Mac has taken care of. */
  handled: new Set<string>(),
  /** Notices the figure is saying, by id, to know how to close each when it is done. */
  spoken: new Map<string, Notice>(),
};

export const say = (key: Key, vars?: Record<string, string | number>) => translate(state.locale, key, vars);

/** This Mac's device id, kept with the app's settings. */
export function deviceId(): string {
  const file = join(app.getPath("userData"), "device.json");
  try {
    const stored = JSON.parse(readFileSync(file, "utf8")) as { id?: string };
    if (stored.id && /^[A-Za-z0-9._:-]{1,40}$/.test(stored.id)) return stored.id;
  } catch { /* first run */ }
  const id = `mac-${randomBytes(5).toString("hex")}`;
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(file, JSON.stringify({ id }));
  return id;
}

export function loadSettings(): void {
  try { state.settings = { ...state.settings, ...JSON.parse(readFileSync(join(app.getPath("userData"), "settings.json"), "utf8")) }; } catch { /* defaults */ }
}
export function saveSettings(): void {
  writeFileSync(join(app.getPath("userData"), "settings.json"), JSON.stringify(state.settings));
}

/** Lets `work` fail with a line in the log, for a request whose failure the user has nothing to do about here (a
 * receipt, an answer the home node will ask for again). */
export function logged(work: Promise<unknown>, what: string): Promise<void> {
  return work.then(() => undefined, (error: unknown) => console.warn(`[zirma] ${what} failed:`, error instanceof Error ? error.message : error));
}

export function sameOrigin(url: string): boolean {
  try { return new URL(url).origin === client.base; } catch { return false; }
}

export function openExternal(url: string): void {
  try {
    if (["http:", "https:", "mailto:"].includes(new URL(url).protocol)) void shell.openExternal(url);
  } catch { /* not a URL */ }
}

/** A locked screen, or one behind its screen saver: nothing on it can be seen. */
export const screenLocked = (): boolean => powerMonitor.getSystemIdleState(1) === "locked";
