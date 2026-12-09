/** This Mac as a place where Zirma can tell the user something (docs/design/attention.md): what it tells the home
 * node about itself, whether its screen can be seen and how long it was left alone, so the home node can decide
 * whether a notice is this Mac's to show (notices.ts shows it as a system notification). */
import { powerMonitor } from "electron";
import type { PresenceResponse } from "@zirma/protocol";
import { refresh } from "./notices.ts";
import { client, screenLocked, state } from "./state.ts";
import { sayAttention } from "./windows.ts";

const HEARTBEAT_MS = 60_000;
const IDLE_AFTER_S = 300;
/** How often this Mac says how long it has been left alone (the home node forgets an outlet after three of these).
 * Whether that still counts as being at the Mac is the home node's to say, not this file's. */
const OUTLET_REPORT_MS = 30_000;
/** How often it looks whether the user has come back to the keyboard, to say so at once. */
const OUTLET_CHECK_MS = 5_000;
/** Untouched for this long at the last report, and touched since: the user came back. */
const BACK_AFTER_S = 30;

function reportPresence(kind: "active" | "away"): void {
  client.post<PresenceResponse>("/api/presence", { client: state.device, kind })
    .then((result) => { if (result.returned) void refresh(); })
    .catch(() => { /* the node is down; the next report catches up */ });
}

/** What this Mac sees: whether its screen can be seen (not locked, no screen saver), and how long since it was
 * touched. The home node decides from that whether a notice is this Mac's to show (docs/design/attention.md).
 *
 * `locked`: what a lock or an unlock has just said. Otherwise the system is asked each time, and nothing is
 * remembered here: a Mac that wakes to its lock screen says nothing more until it is unlocked. */
function reportMachine(locked: boolean = screenLocked()): void {
  const idle = powerMonitor.getSystemIdleTime();
  state.reported = { at: Date.now(), idle };
  client.post("/api/outlets", { client: state.device, kind: "machine", attending: !locked, idleMs: idle * 1000 })
    .catch(() => { /* the node is down; the next report catches up */ });
}

/** Says it again every so often, and at once when the user comes back to the keyboard: what waited for them is
 * handed to this Mac then. */
function checkMachine(): void {
  // Left alone, the time since the last touch only grows: less than was last said means something was touched.
  const back = state.reported.idle >= BACK_AFTER_S && powerMonitor.getSystemIdleTime() < state.reported.idle;
  if (back || Date.now() - state.reported.at >= OUTLET_REPORT_MS) reportMachine();
}

export function watchPresence(): void {
  powerMonitor.on("lock-screen", () => { reportPresence("away"); reportMachine(true); sayAttention(state.main, true); });
  powerMonitor.on("suspend", () => reportPresence("away"));
  powerMonitor.on("unlock-screen", () => { reportPresence("active"); reportMachine(false); sayAttention(state.main, false); });
  powerMonitor.on("resume", () => { reportMachine(); sayAttention(); });
  setInterval(checkMachine, OUTLET_CHECK_MS).unref();
  reportMachine();
  setInterval(() => {
    if (powerMonitor.getSystemIdleState(IDLE_AFTER_S) === "active") reportPresence("active");
  }, HEARTBEAT_MS).unref();
  reportPresence("active");
}
