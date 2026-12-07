/** What must happen before anything else in the Mac app reads the environment or opens a file: main.ts imports this
 * first, so it runs before state.ts makes the home node's config and client (an ES module's imports run in order,
 * each before the file that imports it). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { adoptLegacyEnv } from "@zirma/core/legacy";
import { currentStage, dataDirFor } from "@zirma/core/stage";
import { moveRenamedFolders } from "@zirma/server/rename";
import { homeNodeConfig, retireLegacyAgent } from "./home-node.ts";

// An install from before a rename (Isocline, Alfred): its settings still apply.
adoptLegacyEnv();
// Production is the installed app on its own world; run from the source tree, or on a world given by
// ZIRMA_DATA_DIR, it is development (core stage.ts): its own world, port, agent and keychain.
process.env.ZIRMA_ENV ??= app.isPackaged && !process.env.ZIRMA_DATA_DIR ? "production" : "development";
const production = currentStage() === "production";
// The commit this app was built from (package-mac.ts). It goes into the home node's agent, so installing another
// build changes the agent and the node restarts on the new code (home-node.ts ensureHomeNode).
if (app.isPackaged) {
  try { process.env.ZIRMA_BUILD ??= (JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8")) as { commit?: string }).commit; } catch { /* an older build */ }
}
// Its home node's agents under the earlier names are retired and its folders move to the new names, before anything
// below opens a file. Both stages: development had its own folder and agent under Isocline too (server rename.ts).
retireLegacyAgent(homeNodeConfig({ runtime: process.execPath, cli: "", env: process.env }));
moveRenamedFolders(undefined, (message) => console.log(`[zirma] ${message}`));

app.setName(production ? "Zirma" : "Zirma Dev");
// The app's own files (window state, device id) live beside the world, never inside it:
// ~/Library/Application Support/Zirma/Desktop in production, <data dir>/desktop otherwise.
app.setPath("userData", production ? join(app.getPath("appData"), "Zirma", "Desktop") : join(dataDirFor(), "desktop"));
if (!app.requestSingleInstanceLock()) app.quit();
