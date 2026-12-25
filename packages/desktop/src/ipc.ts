/** What the app's own pages may ask of it (preload.cjs): each request is taken only from a page of the home node,
 * and the browser panes' only from the main window. */
import { dialog, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { sameOrigin, say, state } from "./state.ts";

function fromOurPages(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return sameOrigin(event.senderFrame?.url ?? "");
}

export function wireIpc(): void {
  // The browser panes: the page says which one (by an id of its own), where it is and where to go; only the main
  // window's page may.
  const fromMain = (event: IpcMainEvent | IpcMainInvokeEvent) => fromOurPages(event) && !!state.main && event.sender === state.main.webContents;
  const isId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 300;
  const panes = (event: IpcMainEvent | IpcMainInvokeEvent) => (fromMain(event) ? state.browser?.panes : undefined);
  ipcMain.on("browser-show", (event, id: unknown, bounds: unknown) => {
    const rect = bounds as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
    if (!isId(id) || !rect || ![rect.x, rect.y, rect.width, rect.height].every((value) => typeof value === "number" && Number.isFinite(value))) return;
    // The page measures in its own pixels; with the window zoomed (⌘+ / ⌘−) the window's are that many times larger.
    const zoom = event.sender.getZoomFactor() || 1;
    panes(event)?.show(id, { x: (rect.x as number) * zoom, y: (rect.y as number) * zoom, width: (rect.width as number) * zoom, height: (rect.height as number) * zoom });
  });
  ipcMain.on("browser-go", (event, id: unknown, url: unknown) => { if (isId(id) && typeof url === "string" && url.length <= 2100) panes(event)?.go(id, url); });
  ipcMain.on("browser-do", (event, id: unknown, action: unknown) => {
    if (isId(id) && (action === "hide" || action === "back" || action === "forward" || action === "reload" || action === "close")) panes(event)?.[action](id);
  });
  ipcMain.handle("browser-picture", (event, id: unknown) => (isId(id) ? panes(event)?.picture(id) : undefined) ?? null);
  // Settings: the names of the sites signed in to there, and signing out of one (null: of all).
  ipcMain.handle("browser-sites", (event) => (fromMain(event) ? state.browser?.sites() : undefined) ?? []);
  ipcMain.handle("browser-sign-out", async (event, site: unknown) => {
    if (fromMain(event) && (site === null || (typeof site === "string" && site.length <= 253))) await state.browser?.signOut(site);
  });
  // Adding a project: the user picks the folder in the system's own dialog, so the path is one they chose.
  ipcMain.handle("pick-folder", async (event) => {
    const { main } = state;
    if (!sameOrigin(event.senderFrame?.url ?? "") || !main || event.sender !== main.webContents) return null;
    const picked = await dialog.showOpenDialog(main, { properties: ["openDirectory", "createDirectory"], message: say("mac.pickProject") });
    return picked.canceled ? null : picked.filePaths[0] ?? null;
  });
}
