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

/** The modules, by the id their pages are kept under (pages/<id>/): the package and the modules it depends on. */
const MODULES = fileURLToPath(new URL("../../../modules/", import.meta.url));
const moduleById = new Map(readdirSync(MODULES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
  const pkg = JSON.parse(readFileSync(join(MODULES, entry.name, "package.json"), "utf8")) as { name: string; dependencies?: Record<string, string> };
  const src = join(MODULES, entry.name, "src");
  // Its id as its index says it: the word itself, or a constant of the module's (`NOTE_MODULE`).
  const said = /\bid: (?:"([a-z]+)"|([A-Z_]+_MODULE)\b)/.exec(readFileSync(join(src, "index.ts"), "utf8"))!;
  const id = said[1] ?? readdirSync(src).filter((file) => file.endsWith(".ts"))
    .map((file) => new RegExp(`const ${said[2]} = "([a-z]+)"`).exec(readFileSync(join(src, file), "utf8"))?.[1]).find((one) => one)!;
  return [id, { name: pkg.name, uses: new Set(Object.keys(pkg.dependencies ?? {})) }] as const;
}));

/** One module's page uses another's parts only where the module itself depends on that module (its package.json), as
 * the goals module is built on the notes (a goal's pages are notes pages, written in the notes' editor). Anything
 * else two pages need moves out of the page that had it. */
test("a module's page reaches into another module's page only where its module depends on that module", () => {
  const pageOf = (path: string) => /^pages\/([^/]+)\//.exec(path)?.[1];
  const found: string[] = [];
  for (const path of sources(SRC)) {
    const from = name(path), mine = pageOf(from);
    if (!mine) continue;
    for (const match of readFileSync(path, "utf8").matchAll(IMPORT)) {
      const to = name(resolve(dirname(path), match[1]!)), theirs = pageOf(to);
      if (!theirs || theirs === mine) continue;
      const module = moduleById.get(mine), other = moduleById.get(theirs);
      if (!module || !other || !module.uses.has(other.name)) found.push(`${from} -> ${to}`);
    }
  }
  assert.deepEqual(found, [], "A page reaches into another module's page its module does not depend on.");
});
