/* The only bridge between Zirma's pages and the Mac app. Sandboxed, so it
 * stays CommonJS and exposes a few narrow calls, nothing of Node or Electron.
 */
const { contextBridge, ipcRenderer } = require("electron");

function arg(name) {
  const prefix = `--alfred-${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : null;
}

function listen(channel, handler) {
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld("alfredDesktop", {
  deviceId: arg("device"),
  onFocusRun: (listener) => listen("focus-run", (_event, runId) => listener(String(runId))),
  onFocusComposer: (listener) => listen("focus-composer", () => listener()),
  onPrint: (listener) => listen("print", () => listener()),
  onAttention: (listener) => listen("attention", (_event, attending) => listener(Boolean(attending))),
  onFullScreen: (listener) => listen("full-screen", (_event, full) => listener(Boolean(full))),
  /** Main window: the system's folder picker; resolves with the chosen folder's path, or null. */
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  /** Main window: the browser pane, laid over the rectangle the page gives (in the page's own pixels). */
  browser: {
    show: (bounds) => ipcRenderer.send("browser-show", { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) }),
    hide: () => ipcRenderer.send("browser-hide"),
    go: (url) => ipcRenderer.send("browser-go", String(url)),
    back: () => ipcRenderer.send("browser-nav", "back"),
    forward: () => ipcRenderer.send("browser-nav", "forward"),
    reload: () => ipcRenderer.send("browser-nav", "reload"),
    onState: (listener) => listen("browser-state", (_event, state) => listener(state)),
  },
});
