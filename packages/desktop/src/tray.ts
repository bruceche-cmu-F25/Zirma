/** The menu bar item and the app menu, in the user's language and calling the assistant by its name. */
import { app, Menu, shell, type MenuItemConstructorOptions } from "electron";
import { existsSync } from "node:fs";
import type { StateResponse } from "@zirma/protocol";
import { assistantNameFor, setAssistant } from "@zirma/words/dict";
import { restartHomeNode } from "./home-node.ts";
import { quickTalk } from "./figure.ts";
import { restartZirma, toggleHomeNode, updateInstalledApp } from "./node.ts";
import { setMuted } from "./notices.ts";
import { client, config, HOTKEY, saveSettings, say, state, TALK_HOTKEY } from "./state.ts";
import { updateText } from "./update-app.ts";
import { showMain } from "./windows.ts";

function statusLabel(): string {
  if (state.mode === "stopped") return say("mac.node.stopped");
  if (!client.connected) return say("mac.node.connecting");
  return say(state.mode === "external" ? "mac.node.external" : "mac.node.live");
}

export function updateTray(): void {
  if (!state.tray) return;
  const items: MenuItemConstructorOptions[] = [
    { label: statusLabel(), enabled: false },
    { label: say("mac.open"), accelerator: HOTKEY, click: () => showMain({ composer: true }) },
    { label: say("mac.talk"), accelerator: TALK_HOTKEY, click: () => quickTalk() },
    {
      label: say("mac.showFigure"), type: "checkbox", checked: state.settings.showFigure, click: (item) => {
        state.settings.showFigure = item.checked;
        saveSettings();
        if (item.checked) state.presence?.showInactive(); else state.presence?.hide();
      },
    },
    { label: say("mac.mute"), type: "checkbox", checked: state.muted, click: (item) => setMuted(item.checked) },
    { type: "separator" },
    {
      label: say("mac.node"), submenu: [
        { label: say("mac.node.restart"), enabled: state.mode === "launchd", click: () => void restartHomeNode(config).then(() => { state.mode = "launchd"; updateTray(); }) },
        { label: say(state.mode === "stopped" ? "mac.node.start" : "mac.node.stop"), enabled: state.mode !== "external", click: () => toggleHomeNode() },
        { label: say("mac.log"), enabled: existsSync(config.logFile), click: () => void shell.openPath(config.logFile) },
      ],
    },
    { label: say("mac.restart"), enabled: !state.restarting, click: () => void restartZirma() },
    // Run from the source tree: put the last commit into the installed app (update-app.ts).
    ...(app.isPackaged ? [] : [{ label: updateText(state.locale, state.updating ? "running" : "menu"), enabled: !state.updating, click: () => void updateInstalledApp() }]),
    {
      label: say("mac.loginItem"), type: "checkbox", checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { type: "separator" },
    { label: say("mac.quit"), click: () => app.quit() },
  ];
  state.tray.setContextMenu(Menu.buildFromTemplate(items));
  state.tray.setToolTip(`Zirma · ${statusLabel()}`);
}

export function appMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" },
    {
      // ⌘P: the page prints what it shows (a note prints the note alone, notes/print.ts), through the system's dialog,
      // which also saves a PDF.
      label: say("mac.file"), submenu: [
        { label: say("mac.print"), accelerator: "CmdOrCtrl+P", click: () => { if (state.main && !state.main.isDestroyed()) state.main.webContents.send("print"); } },
      ],
    },
    { role: "editMenu" },
    {
      label: say("mac.view"), submenu: [
        { role: "reload" }, { label: say("mac.restart"), accelerator: "CmdOrCtrl+Shift+R", click: () => void restartZirma() },
        { role: "toggleDevTools" }, { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ]));
}

/** The menus speak the user's language and call the assistant by its name: rebuilt when either changes. */
export function followLocale(next: StateResponse): void {
  const name = assistantNameFor(next.settings);
  const locale = next.settings?.locale;
  if (name === state.assistant && (!locale || locale === state.locale)) return;
  state.assistant = name;
  setAssistant(name);
  if (locale) state.locale = locale;
  appMenu();
  updateTray();
}
