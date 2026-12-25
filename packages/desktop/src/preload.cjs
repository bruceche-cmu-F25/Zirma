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
  /** Main window: the browser panes, each named by an id its page gives and laid over the rectangle that page gives
   * (in the page's own pixels). The id comes last: an app from before there were several takes no notice of it. */
  browser: {
    show: (bounds, id) => ipcRenderer.send("browser-show", String(id), { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) }),
    hide: (id) => ipcRenderer.send("browser-do", String(id), "hide"),
    go: (url, id) => ipcRenderer.send("browser-go", String(id), String(url)),
    back: (id) => ipcRenderer.send("browser-do", String(id), "back"),
    forward: (id) => ipcRenderer.send("browser-do", String(id), "forward"),
    reload: (id) => ipcRenderer.send("browser-do", String(id), "reload"),
    /** The pane is not needed any more: its page is closed and forgotten. */
    close: (id) => ipcRenderer.send("browser-do", String(id), "close"),
    /** What the pane looks like now, as a data: address, or null. */
    picture: (id) => ipcRenderer.invoke("browser-picture", String(id)),
    onState: (listener) => listen("browser-state", (_event, state) => listener(state)),
    /** The user pressed in the pane of this id: the page sees no press there itself. */
    onPress: (listener) => listen("browser-press", (_event, id) => listener(String(id))),
    /** The names of the sites signed in to in the panes, and signing out of one (null: of every one). */
    sites: () => ipcRenderer.invoke("browser-sites"),
    signOut: (site) => ipcRenderer.invoke("browser-sign-out", site === null ? null : String(site)),
  },
});
