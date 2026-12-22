/** What a run nobody is there for may use (docs/design/unattended-rules.md §3.3). The lists below are written out by
 * hand on purpose, not a snapshot to refresh: a new tool, or a tool renamed, makes this test fail, and whoever adds it
 * to a list sees that an automation will use it, and decides whether it needs the user (`needsUser`). */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { offeredTools } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { goalsModule } from "@zirma/module-goals";
import { linksModule } from "@zirma/module-links";
import { mailModule } from "@zirma/module-mail";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { openHome } from "../src/home.ts";
import { ASSISTANT_PROFILE, AUTOMATION_PROFILE, profiles } from "../src/profiles.ts";

/** Every built-in module, as the home node runs them (cli.ts), on a throwaway world. */
function open(t: TestContext) {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-profiles-"));
  const modules = [todoModule, calendarModule, mailModule, linksModule, createNotesModule({ defaultRoot: join(dataDir, "notes") }), goalsModule];
  const home = openHome({ dataDir, engine: { submit: async () => ({ reply: "ok" }) }, modules });
  t.after(() => { home.close(); rmSync(dataDir, { recursive: true, force: true }); });
  return profiles(home.world, modules);
}
const given = (profile: Parameters<typeof offeredTools>[0]) => offeredTools(profile).map((tool) => tool.name).sort();

/** Asking, the user's automations, areas and preferences, and forgetting about them: only the user decides these. */
const NEEDS_USER = ["area_add", "ask_user", "automation_add", "automation_update", "note_forget", "preference_add", "preference_remove"];

test("an automation's run gets exactly these tools", (t) => {
  const all = open(t);
  assert.deepEqual(given(all[AUTOMATION_PROFILE]!), [
    "area_list", "automation_list", "calendar_list", "chat_read", "chat_search",
    "link_list", "link_pin", "link_save", "link_update", "mail_list", "mail_read",
    "note_add", "note_list", "note_offer", "note_put", "note_read", "note_remember", "note_search",
    "propose", "show_view",
    "todo_add", "todo_complete", "todo_list", "todo_suggest", "todo_take_back", "todo_update",
    "web_fetch", "web_search",
  ]);
});

test("the modules' background jobs get exactly these tools, each its own", (t) => {
  const all = open(t);
  const jobs = Object.fromEntries(Object.entries(all).filter(([name]) => name !== AUTOMATION_PROFILE && all[name]!.unattended).map(([name, profile]) => [name, given(profile)]));
  assert.deepEqual(jobs, {
    "link-file": ["link_file"],
    "note-compile": ["note_about", "note_list", "note_read", "note_search"],
    "note-connect": ["note_connect_write", "note_conversation_read", "note_list", "note_read", "note_search"],
    "note-tidy": ["note_list", "note_material_read", "note_read", "note_search", "note_suggest_move", "note_tidy", "web_fetch"],
  });
});

test("the tools only the user decides say so, and the everyday assistant still has every one of them", (t) => {
  const all = open(t);
  const assistant = all[ASSISTANT_PROFILE]!;
  assert.deepEqual(assistant.tools.filter((tool) => tool.needsUser).map((tool) => tool.name).sort(), NEEDS_USER);
  assert.ok(NEEDS_USER.every((name) => given(assistant).includes(name)));
  // The automation's profile puts them together like the assistant's; the executor is what leaves them out.
  assert.deepEqual(all[AUTOMATION_PROFILE]!.tools.filter((tool) => tool.needsUser).map((tool) => tool.name).sort(), NEEDS_USER);
});
