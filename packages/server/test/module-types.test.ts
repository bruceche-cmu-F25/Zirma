import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { CORE_MIGRATIONS, openWorld } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { CALENDAR_OPS } from "@zirma/module-calendar/types";
import { linksModule } from "@zirma/module-links";
import { LINK_OPS } from "@zirma/module-links/types";
import { mailModule } from "@zirma/module-mail";
import { MAIL_OPS } from "@zirma/module-mail/types";
import { createNotesModule } from "@zirma/module-notes";
import { NOTE_OPS } from "@zirma/module-notes/types";
import { todoModule } from "@zirma/module-todo";
import { createGoalsModule } from "@zirma/module-goals";
import { GOAL_OPS } from "@zirma/module-goals/types";
import { TODO_OPS } from "@zirma/module-todo/types";
import { ASSISTANT_ACTOR, ACTORS } from "@zirma/protocol";

/** Devices name a module's operations from its `types` (they cannot load the module itself). Those lists must be the
 * module's own: an operation renamed or added on one side only would fail at the click, not at the build. */
test("each module's operation list for devices is the module's own", () => {
  const notes = createNotesModule({ defaultRoot: "/nonexistent" });
  for (const [module, listed] of [[todoModule, TODO_OPS], [calendarModule, CALENDAR_OPS], [mailModule, MAIL_OPS], [linksModule, LINK_OPS], [notes, NOTE_OPS], [createGoalsModule({ notes }), GOAL_OPS]] as const) {
    assert.deepEqual(module.ops.map((op) => op.name).sort(), [...listed].sort(), module.id);
    assert.ok(listed.every((name) => name.startsWith(`${module.id}.`)), module.id);
  }
});

/** A module reaches the core only through module-kit, which says what of it a module may use. */
test("modules import nothing from @zirma/core directly", () => {
  const modules = fileURLToPath(new URL("../../../modules/", import.meta.url));
  const offenders: string[] = [];
  for (const module of readdirSync(modules)) {
    const src = join(modules, module, "src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      if (/from\s+["']@zirma\/core(\/[^"']*)?["']/.test(readFileSync(join(src, file), "utf8"))) offenders.push(`${module}/src/${file}`);
    }
  }
  assert.deepEqual(offenders, []);
});

/** Migrations that changed a core table once, before the rule below; a migration that has shipped is never edited
 * (docs/design/module-host.md §9). */
const SHIPPED_MIGRATIONS: Record<string, string> = { "calendar/src/index.ts": "calendar:6" };

/** The core's tables are the core's: a module asks module-kit (`getTicket`, `savedLocale`, `listOutbound`…) instead of
 * querying them, so the core can change its tables without a module silently reading them wrong (module-host §9). */
test("modules never query the core's tables", () => {
  const modules = fileURLToPath(new URL("../../../modules/", import.meta.url));
  const offenders: string[] = [];
  for (const module of readdirSync(modules)) {
    const src = join(modules, module, "src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      const path = `${module}/src/${file}`;
      let text = readFileSync(join(src, file), "utf8");
      const shipped = SHIPPED_MIGRATIONS[path];
      if (shipped) {
        const start = text.indexOf(`id: "${shipped}"`);
        assert.ok(start >= 0, `${shipped} is still in ${path}`);
        const sql = text.indexOf("`", start);
        text = text.slice(0, start) + text.slice(text.indexOf("`", sql + 1) + 1);
      }
      if (/\bcore_[a-z_]+/.test(text)) offenders.push(path);
    }
  }
  assert.deepEqual(offenders, []);
});

/** Columns of a module's tables that name a run and are not about how a job stands: which run wrote a line, shown with
 * its conversation as where the line came from. And goal mode's tidying, which moves onto a job ticket on feat/goals
 * before goal mode is merged back (docs/design/goals-branch.md). */
const NOT_A_JOB = new Set(["note_history.run_id", "note_marks.run_id", "goal_tidy.run"]);

/** How a module's background job stands is its job ticket's to say (docs/design/job-runs.md): a module never asks how
 * a run stands, nor keeps a run's id to ask it later. */
test("modules leave how their jobs' runs stand to the job tickets", () => {
  const modules = fileURLToPath(new URL("../../../modules/", import.meta.url));
  const asking: string[] = [];
  for (const module of readdirSync(modules)) {
    const src = join(modules, module, "src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (/\.tsx?$/.test(file) && /\b(runState|isRunUnfinished)\(/.test(readFileSync(join(src, file), "utf8"))) asking.push(`${module}/src/${file}`);
    }
  }
  assert.deepEqual(asking, []);
  const notes = createNotesModule({ defaultRoot: "/nonexistent" });
  const all = [calendarModule, createGoalsModule({ notes }), linksModule, mailModule, notes, todoModule];
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...all.flatMap((module) => module.migrations)]);
  const tables = world.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'core%' AND name NOT LIKE 'sqlite%'").all();
  const kept = tables.flatMap((table) => world.db.prepare(`PRAGMA table_info(${String(table.name)})`).all().map((column) => `${String(table.name)}.${String(column.name)}`))
    .filter((column) => /\.run(_id)?$/.test(column) && !NOT_A_JOB.has(column));
  assert.ok(tables.length > 20, "the modules' tables are there to look at");
  assert.deepEqual(kept, []);
});

/** Which module may build on which (ARCHITECTURE §5.8): goals are folders of notes pages. Every other link between
 * two modules is a bridge the home node wires up (docs/design/module-host.md §3), not an import. */
const BUILT_ON: Record<string, string[]> = { "module-goals": ["module-notes"] };

test("a module imports another module only where it is built on it, and says so in its package.json", () => {
  const modules = fileURLToPath(new URL("../../../modules/", import.meta.url));
  const found: Record<string, string[]> = {};
  const declared: Record<string, string[]> = {};
  for (const module of readdirSync(modules)) {
    const manifest = JSON.parse(readFileSync(join(modules, module, "package.json"), "utf8")) as { name: string; dependencies?: Record<string, string> };
    const name = manifest.name.replace("@zirma/", "");
    const deps = Object.keys(manifest.dependencies ?? {}).filter((dep) => dep.startsWith("@zirma/module-") && dep !== "@zirma/module-kit");
    if (deps.length) declared[name] = deps.map((dep) => dep.replace("@zirma/", "")).sort();
    const src = join(modules, module, "src");
    const used = new Set<string>();
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      for (const match of readFileSync(join(src, file), "utf8").matchAll(/from\s+["']@zirma\/(module-(?!kit["'/])[a-z-]+)/g)) used.add(match[1]!);
    }
    if (used.size) found[name] = [...used].sort();
  }
  assert.deepEqual(found, BUILT_ON);
  assert.deepEqual(declared, BUILT_ON);
});

test("Zirma's actor is the stored value", () => {
  // Stored in every world's rows and CHECK constraints since the first migration: never renamed (docs/design/rename-zirma.md).
  assert.equal(ASSISTANT_ACTOR, "alfred");
  assert.ok((ACTORS as readonly string[]).includes(ASSISTANT_ACTOR));
});
