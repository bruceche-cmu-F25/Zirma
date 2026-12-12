/** What a Zirma session's prompt is made of, beyond its instructions (docs/ARCHITECTURE.md §5.6).
 *
 * - Skills: Zirma's own folder only. Pi would also read the user's personal `~/.agents/skills` and a project's
 *   `.agents/skills`; those belong to their other tools, and the gate (worker.ts) would ask before each read of one.
 * - Rules: Zirma gives the session its own system prompt, and Pi then leaves out its rules section, which carries
 *   each active tool's guidelines ("each edits[].oldText must match exactly", "batch independent calls in codemode").
 *   The tools still work without them, but worse; `zirmaRules` puts them back as a section of their own. */
import type { BuildSystemPromptOptions, ExtensionFactory } from "@earendil-works/pi-coding-agent";

/** Resource-loader options: the skills in `skillsDir`, and no others. */
export function ownSkills(skillsDir: string): { noSkills: true; additionalSkillPaths: string[] } {
  return { noSkills: true, additionalSkillPaths: [skillsDir] };
}

/** The guidelines of the tools the model is shown, and the extensions' own, once each, as Pi's rules list them. */
export function toolRules(options: Pick<BuildSystemPromptOptions, "selectedTools" | "hiddenTools" | "toolGuidelines" | "promptGuidelines">): string {
  const hidden = new Set(options.hiddenTools ?? []);
  const shown = (options.selectedTools ?? []).filter((name) => !hidden.has(name));
  const rules = new Set<string>();
  for (const rule of [...shown.flatMap((name) => options.toolGuidelines?.[name] ?? []), ...(options.promptGuidelines ?? [])]) {
    const trimmed = rule.trim();
    if (trimmed) rules.add(trimmed);
  }
  return [...rules].map((rule) => `- ${rule}`).join("\n");
}

/** Before each run, the rules of the tools active then, as the `rules` section (left out when there are none). */
export function zirmaRules(): ExtensionFactory {
  return (pi) => {
    pi.on("before_agent_start", (event) => {
      const options = event.systemPromptOptions;
      const rules = toolRules(options);
      if (rules) options.sections.rules = rules;
      else delete options.sections.rules;
    });
  };
}
