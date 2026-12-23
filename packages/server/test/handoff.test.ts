import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { addProject, removeProject, trustProject, type RunTool, type RunToolContext } from "@zirma/core";
import { openHome } from "../src/home.ts";
import { ASSISTANT_PROFILE, AUTOMATION_PROFILE, DEVELOPER_PROFILE, profiles } from "../src/profiles.ts";

function open(t: TestContext) {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-handoff-"));
  const home = openHome({ dataDir, modules: [], engine: { submit: async () => ({ reply: "ok" }) } });
  t.after(() => { home.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const all = profiles(home.world, []);
  /** A project in a folder of its own; trusted unless said otherwise. */
  const project = (folder: string, name: string, trusted = true): string => {
    const path = join(dataDir, folder);
    mkdirSync(path);
    const { id } = addProject(home.world, { path, name });
    if (trusted) trustProject(home.world, id);
    return id;
  };
  const tool = (): RunTool => all[ASSISTANT_PROFILE]!.tools.find((one) => one.name === "session_handoff")!;
  const notes: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  const context: RunToolContext = { ask: () => assert.fail("asks nothing"), note: (kind, payload) => { notes.push({ kind, payload }); } };
  const hand = (params: Record<string, unknown>) => tool().execute(params, new AbortController().signal, context) as string;
  return { world: home.world, all, project, tool, notes, hand };
}
const choices = (tool: RunTool) => (tool.parameters as { properties: { project?: { enum: string[] } } }).properties.project?.enum;

test("only an everyday conversation can hand work to a development session", (t) => {
  const { all } = open(t);
  const has = (profile: string) => all[profile]!.tools.some((tool) => tool.name === "session_handoff");
  assert.ok(has(ASSISTANT_PROFILE));
  assert.ok(!has(AUTOMATION_PROFILE) && !has(DEVELOPER_PROFILE));
});

test("a brief is left under the reply for the project named, and says that nothing has started", (t) => {
  const { project, tool, notes, hand } = open(t);
  const shop = project("shop", "Shop");
  project("new", "Unread", false);
  assert.deepEqual(choices(tool()), ["Shop"], "a folder not trusted yet can hold no session");

  assert.match(hand({ project: "Shop", brief: "  修导出\n逗号要转义。 " }), /opens a new session in Shop .*Nothing has started/);
  assert.deepEqual(notes, [{ kind: "handoff", payload: { project: shop, name: "Shop", brief: "修导出\n逗号要转义。" } }]);
});

test("with no project named the user picks it; one that is not there, or no brief, leaves nothing", (t) => {
  const { world, project, tool, notes, hand } = open(t);
  assert.equal(choices(tool()), undefined, "no project yet: nothing to choose from");
  assert.match(hand({ project: "Shop", brief: "x" }), /^The user has no project yet/);
  const shop = project("shop", "Shop");
  assert.match(hand({ project: "Shpo", brief: "x" }), /^No such project\. Use one of: Shop;/);
  assert.match(hand({ project: "Shop", brief: "  " }), /^Write the brief/);
  assert.deepEqual(notes, []);
  hand({ brief: "做一个记账的小网站" });
  assert.deepEqual(notes, [{ kind: "handoff", payload: { project: null, name: null, brief: "做一个记账的小网站" } }]);
  removeProject(world, shop);
  assert.equal(choices(tool()), undefined, "a project removed is not offered");
});

test("two projects of one name are told apart by their folders", (t) => {
  const { project, tool, notes, hand } = open(t);
  const one = project("a", "site"), two = project("b", "site");
  const names = choices(tool())!;
  assert.equal(names.length, 2);
  assert.ok(names.every((name) => /^site \(.+\)$/.test(name)), names.join());
  hand({ project: names.find((name) => name.endsWith("/a)")), brief: "x" });
  hand({ project: names.find((name) => name.endsWith("/b)")), brief: "y" });
  assert.deepEqual(notes.map((note) => note.payload.project), [one, two]);
});
