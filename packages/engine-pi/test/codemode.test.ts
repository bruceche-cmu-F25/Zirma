import assert from "node:assert/strict";
import { test } from "node:test";
import { createCodemodeExtension, type ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { zirmaCodemode } from "../src/codemode.ts";

type Tool = { name: string; description: string; execute: (...args: unknown[]) => Promise<{ content: { type: string; text?: string }[] }> };

/** The codemode tool an extension registers, with just enough of Pi around it to load. */
function toolOf(factory: ExtensionFactory): Tool {
  let tool: Tool | undefined;
  const pi = {
    registerTool: (definition: Tool) => { tool = definition; },
    on: () => {},
    getSettings: () => ({}),
    getAllTools: () => [],
    getActiveTools: () => [],
    getPendingNamespaces: () => [],
    appendEntry: () => {},
  };
  (factory as unknown as (pi: unknown) => void)(pi);
  assert.ok(tool);
  return tool;
}

/** Runs a script as a session would; a model the script reaches is recorded instead of run. */
async function run(tool: Tool, code: string): Promise<{ text: string; reached: string[] }> {
  const reached: string[] = [];
  const registry = new Proxy({}, { get: (_target, name) => (..._args: unknown[]) => { reached.push(String(name)); return undefined; } });
  const ctx = { tools: [], modelRegistry: registry, sessionManager: { getSessionId: () => "s", getBranch: () => [] }, executeTool: async () => { throw new Error("no tools here"); } };
  const result = await tool.execute("call-1", { code }, undefined, undefined, ctx);
  return { text: result.content.map((part) => part.text ?? "").join(""), reached };
}

test("a script cannot reach models.*, which Pi would run past the gate", async () => {
  const tool = toolOf(zirmaCodemode());
  assert.doesNotMatch(tool.description, /`models`/, "the model is not told about them");
  const { text, reached } = await run(tool, "return typeof models;");
  assert.match(text, /undefined/);
  assert.deepEqual(reached, []);
});

test("Pi's own default would hand a script models.*", async () => {
  const { text } = await run(toolOf(createCodemodeExtension()), "return typeof models;");
  assert.match(text, /object/, "if this fails, Pi changed its default and zirmaCodemode may no longer be needed");
});
