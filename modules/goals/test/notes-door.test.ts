import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

/** Goals write the notes only through the notes' door, NotesPages (docs/design/notes-pages-api.md): from the notes'
 * entry it takes types, how a library rule's no is said as a module's (`asRefused`), and its rule for a page name; the pure Markdown
 * helpers come from `@zirma/module-notes/markdown`. Anything else would be the notes' own steps done by hand. */
const ALLOWED = new Set(["asRefused", "safeName"]);

test("goals take only types, asRefused and safeName from the notes' entry", () => {
  const dir = fileURLToPath(new URL("../src/", import.meta.url));
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".ts"))) {
    const text = readFileSync(join(dir, name), "utf8");
    for (const found of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"@zirma\/module-notes"/g)) {
      if (found[1]) continue;
      for (const part of found[2].split(",").map((one) => one.trim()).filter(Boolean)) {
        if (part.startsWith("type ")) continue;
        assert.ok(ALLOWED.has(part), `${name} imports ${part} from @zirma/module-notes; use the NotesPages door instead`);
      }
    }
  }
});
