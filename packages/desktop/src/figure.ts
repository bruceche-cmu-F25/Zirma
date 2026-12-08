/** The figure on the desktop: where it sits (and the corner it opens toward), dragging it, its menu, quick talk, and
 * what it tells the home node about this Mac: whether its screen can be seen and how long it was left alone
 * (docs/design/attention.md). */
import { Menu, powerMonitor, screen } from "electron";
import type { PresenceResponse } from "@zirma/protocol";
import { refresh, setMuted } from "./notices.ts";
import { client, PRESENCE_SIZE, saveSettings, say, screenLocked, state, type FigurePlace } from "./state.ts";
import { updateTray } from "./tray.ts";
import { sayAttention, showMain } from "./windows.ts";

const HEARTBEAT_MS = 60_000;
const IDLE_AFTER_S = 300;
/** How often the figure says how long this Mac has been left alone (the home node forgets an outlet after three of
 * these). Whether that still counts as being at the Mac is the home node's to say, not this file's. */
const OUTLET_REPORT_MS = 30_000;
/** How often it looks whether the user has come back to the keyboard, to say so at once. */
const OUTLET_CHECK_MS = 5_000;
/** Untouched for this long at the last report, and touched since: the user came back. */
const BACK_AFTER_S = 30;

/** The figure's centre from the window's edges, on the side it sits toward (padding + half the 76 px plate). */
const FIGURE_INSET = { x: 16 + 38, y: 14 + 38 };

function homePlace(): FigurePlace {
  const { workArea } = screen.getPrimaryDisplay();
  return { x: workArea.x + workArea.width - PRESENCE_SIZE.width - 8, y: workArea.y + workArea.height - PRESENCE_SIZE.height - 8, h: "right", v: "bottom" };
}

/** Where the saved place puts the figure, if that is still on a screen (displays come and go). */
export function savedPlace(): FigurePlace {
  const saved = state.settings.figure;
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return homePlace();
  const centre = figureCentre(saved);
  const onScreen = screen.getAllDisplays().some(({ workArea: area }) =>
    centre.x >= area.x && centre.x < area.x + area.width && centre.y >= area.y && centre.y < area.y + area.height);
  return onScreen ? place(centre) : homePlace();
}

function figureCentre({ x, y, h, v }: FigurePlace): { x: number; y: number } {
  return {
    x: h === "right" ? x + PRESENCE_SIZE.width - FIGURE_INSET.x : x + FIGURE_INSET.x,
    y: v === "bottom" ? y + PRESENCE_SIZE.height - FIGURE_INSET.y : y + FIGURE_INSET.y,
  };
}

/** The window's place for a figure centred at `centre`: toward the nearest corner of its screen, so the card
 * opens toward the middle, and the whole window kept on that screen. */
function place(centre: { x: number; y: number }): FigurePlace {
  const area = screen.getDisplayNearestPoint({ x: Math.round(centre.x), y: Math.round(centre.y) }).workArea;
  const h = centre.x < area.x + area.width / 2 ? "left" : "right";
  const v = centre.y < area.y + area.height / 2 ? "top" : "bottom";
  const x = h === "right" ? centre.x - (PRESENCE_SIZE.width - FIGURE_INSET.x) : centre.x - FIGURE_INSET.x;
  const y = v === "bottom" ? centre.y - (PRESENCE_SIZE.height - FIGURE_INSET.y) : centre.y - FIGURE_INSET.y;
  const clamp = (value: number, low: number, high: number) => Math.round(Math.min(high, Math.max(low, value)));
  return { h, v, x: clamp(x, area.x, area.x + area.width - PRESENCE_SIZE.width), y: clamp(y, area.y, area.y + area.height - PRESENCE_SIZE.height) };
}

function putFigure(next: FigurePlace, save: boolean): void {
  state.figurePlace = next;
  const { presence } = state;
  if (presence && !presence.isDestroyed()) {
    presence.setPosition(next.x, next.y);
    presence.webContents.send("presence-side", { h: next.h, v: next.v });
  }
  if (save) { state.settings.figure = next; saveSettings(); }
}

export function dragFigure(phase: string): void {
  const { presence, figurePlace } = state;
  if (!presence || presence.isDestroyed() || !figurePlace) return;
  if (phase === "start") {
    const [x, y] = presence.getPosition();
    state.dragFrom = { window: { x, y }, cursor: screen.getCursorScreenPoint() };
  } else if (phase === "move" && state.dragFrom) {
    const cursor = screen.getCursorScreenPoint();
    presence.setPosition(state.dragFrom.window.x + cursor.x - state.dragFrom.cursor.x, state.dragFrom.window.y + cursor.y - state.dragFrom.cursor.y);
  } else if (phase === "end" && state.dragFrom) {
    const [x, y] = presence.getPosition();
    state.dragFrom = null;
    putFigure(place(figureCentre({ ...figurePlace, x, y })), true);
  } else {
    state.dragFrom = null;
  }
}

/** The quick-talk hotkey: the figure listens (shown for it if the user hid it), and a second press sends. */
export function quickTalk(): void {
  const { presence } = state;
  if (!presence || presence.isDestroyed() || presence.webContents.isLoading()) return;
  const visiting = !presence.isVisible();
  if (visiting) presence.showInactive();
  presence.webContents.send("quick-talk", visiting);
}

export function figureMenu(): void {
  const { presence } = state;
  if (!presence || presence.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: say("mac.open"), click: () => showMain({ composer: true }) },
    { label: say("mac.figureHome"), click: () => { delete state.settings.figure; saveSettings(); putFigure(homePlace(), false); } },
    { type: "separator" },
    { label: say("mac.mute"), type: "checkbox", checked: state.muted, click: (item) => setMuted(item.checked) },
    { label: say("mac.hideFigure"), click: () => { state.settings.showFigure = false; saveSettings(); state.presence?.hide(); updateTray(); } },
  ]).popup({ window: presence });
}

function reportPresence(kind: "active" | "away"): void {
  client.post<PresenceResponse>("/api/presence", { client: state.device, kind })
    .then((result) => { if (result.returned) void refresh(); })
    .catch(() => { /* the node is down; the next report catches up */ });
}

/** The figure, as a place where Zirma can tell the user something. It says what this Mac sees: whether its screen
 * can be seen (not locked, no screen saver), and how long since it was touched. The home node decides from that
 * whether a notice is the figure's to say (docs/design/attention.md).
 *
 * `locked`: what a lock or an unlock has just said. Otherwise the system is asked each time, and nothing is
 * remembered here: a Mac that wakes to its lock screen says nothing more until it is unlocked. */
function reportFigure(locked: boolean = screenLocked()): void {
  const idle = powerMonitor.getSystemIdleTime();
  state.reported = { at: Date.now(), idle };
  client.post("/api/outlets", { client: state.device, kind: "figure", attending: !locked, idleMs: idle * 1000 })
    .catch(() => { /* the node is down; the next report catches up */ });
}

/** Says it again every so often, and at once when the user comes back to the keyboard: what waited for them is
 * handed to the figure then. */
function checkFigure(): void {
  // Left alone, the time since the last touch only grows: less than was last said means something was touched.
  const back = state.reported.idle >= BACK_AFTER_S && powerMonitor.getSystemIdleTime() < state.reported.idle;
  if (back || Date.now() - state.reported.at >= OUTLET_REPORT_MS) reportFigure();
}

export function watchPresence(): void {
  powerMonitor.on("lock-screen", () => { reportPresence("away"); reportFigure(true); sayAttention(state.main, true); });
  powerMonitor.on("suspend", () => reportPresence("away"));
  powerMonitor.on("unlock-screen", () => { reportPresence("active"); reportFigure(false); sayAttention(state.main, false); });
  powerMonitor.on("resume", () => { reportFigure(); sayAttention(); });
  setInterval(checkFigure, OUTLET_CHECK_MS).unref();
  reportFigure();
  setInterval(() => {
    if (powerMonitor.getSystemIdleState(IDLE_AFTER_S) === "active") reportPresence("active");
  }, HEARTBEAT_MS).unref();
  reportPresence("active");
}
