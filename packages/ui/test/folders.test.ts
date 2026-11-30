import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
/** Every relative import or dynamic import: `from "./x"`, `import("./x")`, `import "./x.css"`. */
const IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;

/** The files that put the pages together: the root (App.tsx, main.tsx) and the page table. */
const WIRING = new Set(["shell/pages.tsx", "shell/page.ts"]);
/** Shared code that uses a page's own part on purpose, and why. */
const ALLOWED: Record<string, string> = {
  // The first-run walkthrough shows the same panels as Settings → Models and Settings → Accounts.
  "shell/FirstRun.tsx -> views/settings/Accounts.tsx": "first run reuses a settings tab",
  "shell/FirstRun.tsx -> views/settings/ModelSettings.tsx": "first run reuses a settings tab",
  // Pairing is a form like the settings' ones, so it takes their styles.
  "access/Pair.tsx -> views/settings/settings.css": "pairing uses the settings' form styles",
};

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? sources(path) : /\.(ts|tsx|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
});
const name = (path: string) => relative(SRC, path).split("\\").join("/");
const isPage = (path: string) => /^(pages|views)\//.test(path);

/** ARCHITECTURE §10: pages/<module> and views/<name> may use what is shared; what is shared never reaches into a
 * page. Something two places need moves out of the page that had it (to shell/, conversation/, markdown/ …). */
test("shared folders import nothing from a page, except the wiring and the listed reuses", () => {
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const from = name(path);
    if (isPage(from) || !from.includes("/") || WIRING.has(from)) continue;
    for (const match of readFileSync(path, "utf8").matchAll(IMPORT)) {
      const to = name(resolve(dirname(path), match[1]!));
      if (isPage(to) && !ALLOWED[`${from} -> ${to}`]) found.push(`${from} -> ${to}`);
    }
  }
  assert.deepEqual(found, [], "Shared code reaches into a page. Move what both need out of the page (ARCHITECTURE §10).");
});
