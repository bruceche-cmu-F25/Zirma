/** What a run nobody is there for may use, and what a development session has of the modules (docs/design/unattended-rules.md §3.3). The lists below are written out by
 * hand on purpose, not a snapshot to refresh: a new tool, or a tool renamed, makes this test fail, and whoever adds it
 * to a list sees that an automation will use it, and decides whether it needs the user (`needsUser`). */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { addProject, offeredTools, startSession, submitRun, trustProject, updateConversation } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { createGoalsModule } from "@zirma/module-goals";
import { linksModule } from "@zirma/module-links";
import { mailModule } from "@zirma/module-mail";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { openHome } from "../src/home.ts";
import { ASSISTANT_PROFILE, AUTOMATION_PROFILE, DEVELOPER_PROFILE, profiles } from "../src/profiles.ts";

/** Every built-in module, as the home node runs them (cli.ts), on a throwaway world. */
function open(t: TestContext) {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-profiles-"));
  const notes = createNotesModule({ defaultRoot: join(dataDir, "notes") });
  const modules = [todoModule, calendarModule, mailModule, linksModule, notes, createGoalsModule({ notes })];
  const home = openHome({ dataDir, engine: { submit: async () => ({ reply: "ok" }) }, modules });
  t.after(() => { home.close(); rmSync(dataDir, { recursive: true, force: true }); });
  return profiles(home.world, modules);
}
const given = (profile: Parameters<typeof offeredTools>[0]) => offeredTools(profile).map((tool) => tool.name).sort();

/** Asking, the user's automations, areas and preferences, what is settled with them in a goal's
 * main thread, forgetting about them, and handing work to a development session: only the user decides these. */
const NEEDS_USER = ["area_add", "ask_user", "automation_add", "automation_update", "goal_draft", "goal_look", "goal_next", "goal_offer", "goal_purpose", "note_forget", "preference_add", "preference_remove", "session_handoff"];

test("an automation's run gets exactly these tools", (t) => {
  const all = open(t);
  assert.deepEqual(given(all[AUTOMATION_PROFILE]!), [
    "area_list", "automation_list", "calendar_list", "chat_read", "chat_search",
    "goal_attach", "goal_desk", "goal_detach", "goal_hands", "goal_list", "goal_tidy", "goal_web",
    "link_list", "link_pin", "link_save", "link_update", "mail_list", "mail_read",
    "note_add", "note_list", "note_offer", "note_put", "note_read", "note_remember", "note_search",
    "propose", "session_list", "show_view",
    "todo_add", "todo_complete", "todo_list", "todo_suggest", "todo_take_back", "todo_update",
    "web_fetch", "web_search",
  ]);
});

test("the modules' background jobs get exactly these tools, each its own", (t) => {
  const all = open(t);
  const jobs = Object.fromEntries(Object.entries(all).filter(([name]) => name !== AUTOMATION_PROFILE && all[name]!.unattended).map(([name, profile]) => [name, given(profile)]));
  assert.deepEqual(jobs, {
    "goal-tidy": ["goal_note", "goal_page"],
    "link-file": ["link_area", "link_file"],
    "note-compile": ["note_about", "note_list", "note_read", "note_search"],
    "note-connect": ["note_connect_write", "note_conversation_read", "note_list", "note_read", "note_search"],
    "note-tidy": ["note_list", "note_material_read", "note_read", "note_search", "note_suggest_move", "note_tidy", "web_fetch"],
  });
});

test("a development session has the web, asking, and of the modules only finding, reading and writing notes", (t) => {
  const session = open(t)[DEVELOPER_PROFILE]!;
  assert.deepEqual(given(session), ["ask_user", "note_add", "note_list", "note_put", "note_read", "note_search", "web_fetch", "web_search"]);
  assert.match(session.instructions, /never ask the user where a page is/);
  assert.match(session.instructions, /<note_rules>/, "how a page is shaped");
  assert.doesNotMatch(session.instructions, /<about_user>|note_remember|note_edit/, "nothing about the user, and no tool it does not have");
});

test("a note is written from a session in any mode but plan, read at each call; reading works in all", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-session-notes-"));
  const project = realpathSync(mkdtempSync(join(tmpdir(), "zirma-session-shop-")));
  const modules = [createNotesModule({ defaultRoot: join(dataDir, "notes") })];
  const said: string[] = [];
  const steps: Array<[string, Record<string, unknown>]> = [
    ["note_add", { title: "Research", text: "What we found." }], ["note_list", {}],
  ];
  const home = openHome({ dataDir, modules, engine: { async submit(request) {
    for (const [name, params] of steps) said.push(String(await request.tools.find((tool) => tool.name === name)!.execute(params, new AbortController().signal)));
    return { reply: "ok" };
  } } });
  t.after(() => { home.close(); rmSync(dataDir, { recursive: true, force: true }); rmSync(project, { recursive: true, force: true }); });
  const { id: projectId } = trustProject(home.world, addProject(home.world, { path: project, name: "Shop" }).id);
  const session = startSession(home.world, { projectId, title: "Research", mode: "plan" });
  const say = async (requestId: string) => { submitRun(home.world, { requestId, goal: "save this as a note", profile: DEVELOPER_PROFILE, conversationId: session.id }); home.kick(); await home.idle(); return said.splice(0); };

  const [planned, listed] = await say("plan");
  assert.match(planned!, /^Not done: this session is in plan mode/);
  assert.doesNotMatch(listed!, /Research/);
  updateConversation(home.world, session.id, { mode: "ask" });
  const [added, after] = await say("ask");
  assert.equal(added, "Added the page [[Research]].");
  assert.match(after!, /\[\[Research\]\]: What we found\./);
});

test("the tools only the user decides say so, and the everyday assistant still has every one of them", (t) => {
  const all = open(t);
  const assistant = all[ASSISTANT_PROFILE]!;
  assert.deepEqual(assistant.tools.filter((tool) => tool.needsUser).map((tool) => tool.name).sort(), NEEDS_USER);
  assert.ok(NEEDS_USER.every((name) => given(assistant).includes(name)));
  // The automation's profile puts them together like the assistant's; the executor is what leaves them out. Handing
  // work to a development session is the assistant's alone (handoff.ts).
  assert.deepEqual(all[AUTOMATION_PROFILE]!.tools.filter((tool) => tool.needsUser).map((tool) => tool.name).sort(), NEEDS_USER.filter((name) => name !== "session_handoff"));
});
