/** What the home node hands this Mac to say: the figure says it, or a system notification when there is no figure;
 * the Dock's badge, being muted, and reading the home node's state when it changes. */
import { app, Notification } from "electron";
import type { AwayDigest, Notice, StateResponse } from "@zirma/protocol";
import { waitingCount } from "@zirma/ui/inbox";
import { inboxTarget, noticeLines, reminderPage } from "@zirma/words/notice";
import { awayUpdate, welcomeLines } from "@zirma/words/welcome";
import { client, logged, say, state } from "./state.ts";
import { followLocale, updateTray } from "./tray.ts";
import { showMain } from "./windows.ts";

/** Tells the home node this Mac is showing a notice it was handed. False: it is no longer this Mac's to show. */
async function present(notice: Notice): Promise<boolean> {
  try {
    await client.post(`/api/notices/${notice.id}/present`, { client: state.device });
    return true;
  } catch {
    return false;
  }
}

function acknowledge(id: string): void {
  void logged(client.post(`/api/notices/${id}/acknowledge`, {}), "acknowledging a notice");
}

async function greet(notice: Notice, preferredName: string | null): Promise<void> {
  if (state.handled.has(notice.id)) return;
  state.handled.add(notice.id);
  if (!(await present(notice))) return;
  if (speak([notice])) return;
  // No figure to say it: greet with a notification instead.
  const { greeting, summary } = welcomeLines(notice.payload as unknown as AwayDigest, preferredName, state.locale);
  notify(greeting, summary, () => openNotice(notice));
}

/** Zirma says these from the figure. If the user hid the figure, it comes out just to say them and hides again
 * when the page settles. False when there is no figure window to say them. */
function speak(notices: Notice[]): boolean {
  const { presence } = state;
  if (!presence || presence.isDestroyed() || presence.webContents.isLoading()) return false;
  for (const notice of notices) state.spoken.set(notice.id, notice);
  const visiting = !presence.isVisible();
  if (visiting) presence.showInactive();
  presence.webContents.send("say", notices, visiting);
  return true;
}

/** A notice the figure said is off the screen. Closing a result means it was seen; a question or a proposal stays
 * until it is answered or decided. One that timed out stays waiting, as a notification left in the list would. */
export function noticeDone(id: string, outcome: string): void {
  const notice = state.spoken.get(id);
  state.spoken.delete(id);
  if (!notice || outcome === "timeout") return;
  if (outcome === "open") { openNotice(notice); return; }
  if (notice.kind === "welcome" || noticeLines(notice, state.locale).closesOnOpen) acknowledge(id);
}

/** Native card and notification clicks follow the same item as the web and phone. */
function openNotice(notice: Notice): void {
  if (notice.kind === "welcome" && awayUpdate(notice.payload as unknown as AwayDigest, state.locale)) {
    showMain({ inbox: `n:${notice.id}` });
    return;
  }
  const reminded = reminderPage(notice);
  if (reminded) { acknowledge(notice.id); showMain({ page: reminded }); return; }
  const item = inboxTarget(notice);
  if (item) { showMain({ inbox: item }); return; }
  if (notice.kind === "welcome" || noticeLines(notice, state.locale).closesOnOpen) acknowledge(notice.id);
  showMain({ runId: typeof notice.payload.runId === "string" ? notice.payload.runId : undefined });
}

function notify(title: string, body: string, onClick: () => void): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body, silent: false });
  // Keep a reference, or a click after garbage collection is lost.
  state.notifications.add(notification);
  notification.on("click", () => { state.notifications.delete(notification); onClick(); });
  notification.on("close", () => state.notifications.delete(notification));
  notification.show();
}

/** The figure says what the home node handed to this Mac, and nothing else: whether the user is at the Mac, whether
 * a window is showing it already and how long to wait are the home node's to decide (core attention.ts), from what
 * this Mac and the other devices report. */
async function handleNotices(next: StateResponse): Promise<void> {
  const mine = next.notices.filter((notice) => notice.state === "claimed" && notice.claimedBy === state.device && !state.handled.has(notice.id));
  const presented: Notice[] = [];
  for (const notice of mine) {
    if (notice.kind === "welcome") { await greet(notice, next.settings?.preferredName ?? null); continue; }
    state.handled.add(notice.id);
    if (await present(notice)) presented.push(notice);
    else state.handled.delete(notice.id); // not said: if it is handed to this Mac again, it is said then
  }
  if (!presented.length || speak(presented)) return;
  // No figure to say them: system notifications.
  if (presented.length === 1) {
    const [notice] = presented;
    const { title, body } = noticeLines(notice, state.locale);
    notify(title, body, () => openNotice(notice));
  } else {
    notify("Zirma", say("mac.several", { n: presented.length }), () => showMain({ inbox: null }));
  }
}

/** The Dock shows how many things wait for the user (questions, interruptions), like unread messages. */
function dockBadge(next: StateResponse): void {
  const waiting = waitingCount(next);
  app.dock?.setBadge(waiting ? String(waiting) : "");
}

function followVoice(next: StateResponse): void {
  const now = next.settings?.voice?.muted ?? false;
  if (now === state.muted) return;
  state.muted = now;
  updateTray();
}

export function setMuted(next: boolean): void {
  state.muted = next;
  updateTray();
  client.post("/api/settings", { requestId: `mac-mute-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, patch: { voice: { muted: next } } })
    .catch(() => { state.muted = !next; updateTray(); });
}

/** Reads the home node's state and follows it. Something changed while a read was under way: what it read may be
 * from before, so it reads once more. */
export function refresh(): Promise<void> {
  if (state.refreshing) { state.refreshAgain = true; return state.refreshing; }
  // The home node not answering is expected (it restarts, the Mac sleeps): the next change reads again. A failure in
  // what is done with the state is a bug, and is logged.
  state.refreshing = client.state().then(
    (next) => { followLocale(next); followVoice(next); dockBadge(next); return handleNotices(next); },
    () => undefined,
  ).catch((error: unknown) => console.error("[zirma] handling the state failed:", error)).finally(() => {
    state.refreshing = null;
    if (state.refreshAgain) { state.refreshAgain = false; void refresh(); }
  });
  return state.refreshing;
}
