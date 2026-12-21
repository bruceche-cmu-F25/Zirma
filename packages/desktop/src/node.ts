/** The home node as this app looks after it: starting, stopping, taking over one started by hand, restarting Zirma,
 * putting the last commit into the installed app (development), and offering to move the app into Applications. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { app, dialog, Notification, shell } from "electron";
import { currentStage } from "@zirma/core/stage";
import { ensureHomeNode, healthy, restartHomeNode, stopHomeNode } from "./home-node.ts";
import { client, config, here, say, state } from "./state.ts";
import { updateTray } from "./tray.ts";
import { installApp, lastCommit, UPDATE_LOG, updateText } from "./update-app.ts";

/** Development only: asks, then installs the last commit into /Applications/Zirma.app, and says how it went. */
export async function updateInstalledApp(): Promise<void> {
  const root = here("../../..");
  let last: { id: string; commit: string; subject: string };
  try { last = lastCommit(root); } catch (error) {
    dialog.showMessageBoxSync({ type: "error", message: updateText(state.locale, "failed", { reason: error instanceof Error ? error.message : String(error) }) });
    return;
  }
  const choice = dialog.showMessageBoxSync({
    type: "question", message: updateText(state.locale, "title", last), detail: updateText(state.locale, "detail", last),
    buttons: [updateText(state.locale, "go"), updateText(state.locale, "cancel")], defaultId: 0, cancelId: 1,
  });
  if (choice !== 0) return;
  state.updating = true;
  updateTray();
  const failure = await installApp(root, last.id);
  state.updating = false;
  updateTray();
  const note = new Notification({
    title: "Zirma Dev",
    body: failure ? updateText(state.locale, "failed", { reason: failure }) : updateText(state.locale, "done", last),
  });
  if (failure) note.on("click", () => void shell.openPath(UPDATE_LOG));
  state.notifications.add(note);
  note.on("close", () => state.notifications.delete(note));
  note.show();
}

/** A node someone started by hand (npm start) went away: run our own under launchd. */
export async function takeOver(): Promise<void> {
  if (state.mode !== "external" || client.connected || (await healthy(config.port))) return;
  try {
    state.mode = await ensureHomeNode(config);
  } catch (error) {
    state.mode = "stopped";
    showStartError(error);
  }
  updateTray();
}

export function toggleHomeNode(): void {
  if (state.mode === "stopped") {
    void ensureHomeNode(config).then((next) => { state.mode = next; updateTray(); }).catch(showStartError);
  } else {
    stopHomeNode(config);
    state.mode = "stopped";
    updateTray();
  }
}

/**
 * Restart Zirma to see a change: when run from the source tree, rebuild the page, restart the home node (when this
 * app runs it), then start the app again. The node keeps working if the build fails; the page tells why.
 */
export async function restartZirma(): Promise<void> {
  if (state.restarting) return;
  state.restarting = true;
  state.tray?.setToolTip(`Zirma · ${say("mac.restart")}…`);
  try {
    if (!app.isPackaged) {
      await new Promise<void>((done, fail) => execFile(process.execPath, [here("../../../node_modules/vite/bin/vite.js"), "build"],
        { cwd: here("../../ui"), env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, maxBuffer: 8 << 20 },
        (error, stdout, stderr) => (error ? fail(new Error(`${stderr || stdout}`.trim().slice(-4000) || error.message)) : done())));
    }
    if (state.mode === "launchd") await restartHomeNode(config);
  } catch (error) {
    state.restarting = false;
    updateTray();
    dialog.showMessageBoxSync({ type: "error", message: say("mac.restartError"), detail: error instanceof Error ? error.message : String(error) });
    return;
  }
  // Paths the app was started with (`electron packages/desktop`) are made absolute, whatever the new process's folder.
  app.relaunch({ args: process.argv.slice(1).map((arg) => (!arg.startsWith("-") && existsSync(arg) ? resolve(arg) : arg)) });
  app.exit(0);
}

export function showStartError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const choice = dialog.showMessageBoxSync({
    type: "error", message: say("mac.startError"), detail: message, buttons: [say("mac.log"), say("mac.ok")], defaultId: 1,
  });
  if (choice === 0 && existsSync(config.logFile)) void shell.openPath(config.logFile);
}

/** launchd starts the home node from wherever this app is. Run from a disk image or a translocated Downloads copy,
 * that place is gone after the next restart, so the production app offers to move itself first (a development run
 * is left where it is). Moving quits and reopens the app from Applications. */
export function offerToMove(): void {
  if (currentStage() !== "production" || app.isInApplicationsFolder()) return;
  const choice = dialog.showMessageBoxSync({
    type: "question", message: say("mac.move.title"), detail: say("mac.move.detail"),
    buttons: [say("mac.move.yes"), say("mac.move.no")], defaultId: 0, cancelId: 1,
  });
  if (choice !== 0) return;
  try { app.moveToApplicationsFolder(); } catch (error) {
    dialog.showMessageBoxSync({ type: "error", message: say("mac.move.title"), detail: error instanceof Error ? error.message : String(error) });
  }
}
