/** What the app's own pages may ask of it (preload.cjs): each request is taken only from a page of the home node,
 * and the browser pane's only from the main window. */
import { dialog, ipcMain, type IpcMainEvent } from "electron";
import { sameOrigin, say, state } from "./state.ts";

function fromOurPages(event: IpcMainEvent): boolean {
  return sameOrigin(event.senderFrame?.url ?? "");
}

export function wireIpc(): void {
  // The browser pane: the page says where it is and where to go; only the main window's page may.
  const fromMain = (event: IpcMainEvent) => fromOurPages(event) && !!state.main && event.sender === state.main.webContents;
  ipcMain.on("browser-show", (event, bounds: unknown) => {
    const rect = bounds as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
    if (!fromMain(event) || !rect || ![rect.x, rect.y, rect.width, rect.height].every((value) => typeof value === "number" && Number.isFinite(value))) return;
    // The page measures in its own pixels; with the window zoomed (⌘+ / ⌘−) the window's are that many times larger.
    const zoom = state.main!.webContents.getZoomFactor() || 1;
    state.pane?.show({ x: (rect.x as number) * zoom, y: (rect.y as number) * zoom, width: (rect.width as number) * zoom, height: (rect.height as number) * zoom });
  });
  ipcMain.on("browser-hide", (event) => { if (fromMain(event)) state.pane?.hide(); });
  ipcMain.on("browser-go", (event, url: unknown) => { if (fromMain(event) && typeof url === "string" && url.length <= 2100) state.pane?.go(url); });
  ipcMain.on("browser-nav", (event, action: unknown) => {
    if (!fromMain(event)) return;
    if (action === "back") state.pane?.back(); else if (action === "forward") state.pane?.forward(); else if (action === "reload") state.pane?.reload();
  });
  // Adding a project: the user picks the folder in the system's own dialog, so the path is one they chose.
  ipcMain.handle("pick-folder", async (event) => {
    const { main } = state;
    if (!sameOrigin(event.senderFrame?.url ?? "") || !main || event.sender !== main.webContents) return null;
    const picked = await dialog.showOpenDialog(main, { properties: ["openDirectory", "createDirectory"], message: say("mac.pickProject") });
    return picked.canceled ? null : picked.filePaths[0] ?? null;
  });
}
