import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { createAgentSession, createCodemodeExtension, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { ownSkills, toolRules, zirmaRules } from "../src/resources.ts";

const skill = (dir: string, name: string) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: The ${name} skill.\n---\nDo it.\n`);
};

/** A session opened as worker.ts opens one, in a world whose home holds the user's personal skills; the system prompt
 * its model is sent on the first turn. */
async function firstPrompt(options: { personal: boolean }): Promise<string> {
  const base = mkdtempSync(join(tmpdir(), "zirma-resources-"));
  const home = join(base, "home"), data = join(base, "data"), agent = join(base, "agent");
  for (const dir of [home, data, agent]) mkdirSync(dir, { recursive: true });
  skill(join(home, ".agents", "skills"), "personal-skill");
  skill(join(data, "skills"), "zirma-skill");
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    const loader = new DefaultResourceLoader({
      cwd: data, agentDir: agent, noContextFiles: true, noPromptTemplates: true, noThemes: true,
      ...(options.personal ? { additionalSkillPaths: [join(data, "skills")] } : ownSkills(join(data, "skills"))),
      systemPrompt: "You are Zirma.",
      extensionFactories: [{ name: "zirma-rules", factory: zirmaRules(), hidden: true }, createCodemodeExtension()],
    });
    await loader.reload();
    const faux = fauxProvider();
    const runtime = await ModelRuntime.create({ authPath: join(agent, "auth.json"), modelsPath: null, refreshOnCreate: false });
    runtime.registerNativeProvider(faux.provider);
    let sent = "";
    faux.setResponses([(context) => { sent = JSON.stringify(context); return fauxAssistantMessage("ok"); }]);
    const { session } = await createAgentSession({
      cwd: data, agentDir: agent, resourceLoader: loader, sessionManager: SessionManager.inMemory(data),
      settingsManager: SettingsManager.inMemory(), modelRuntime: runtime, model: faux.getModel(), excludeTools: ["bash", "powershell"],
    });
    session.setActiveToolsByName([...session.getActiveToolNames(), "codemode"]);
    await session.bindExtensions({});
    await session.prompt("hi");
    session.dispose();
    return sent;
  } finally {
    process.env.HOME = was;
  }
}

test("a session is told about Zirma's own skills only, not the user's personal ones", async () => {
  const sent = await firstPrompt({ personal: false });
  assert.match(sent, /zirma-skill/);
  assert.doesNotMatch(sent, /personal-skill/);
  // Without ownSkills, Pi reads ~/.agents/skills too: the test reaches the case it guards.
  assert.match(await firstPrompt({ personal: true }), /personal-skill/);
});

test("with Zirma's own prompt, the model still gets each active tool's rules", async () => {
  const sent = await firstPrompt({ personal: false });
  assert.match(sent, /You are Zirma\./);
  assert.match(sent, /<rules>/);
  assert.match(sent, /oldText must exactly and uniquely match/, "edit's rule");
  assert.match(sent, /Use codemode to batch independent tool calls/, "codemode's rule, once it is active");
});

test("rules: the shown tools' guidelines and the extensions' own, once each; hidden tools' left out", () => {
  const rules = toolRules({
    selectedTools: ["read", "edit", "secret"],
    hiddenTools: ["secret"],
    toolGuidelines: { read: ["Use read.", " Be brief. "], edit: ["Be brief."], secret: ["Hidden rule."] },
    promptGuidelines: ["From an extension."],
  });
  assert.equal(rules, "- Use read.\n- Be brief.\n- From an extension.");
  assert.equal(toolRules({ selectedTools: [], toolGuidelines: {}, promptGuidelines: [] }), "");
});
