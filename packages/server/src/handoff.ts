/** `session_handoff`: hands work on a project's code from an everyday conversation to a development session
 * (docs/design/dev-mode.md §4.6). An everyday run has no tool that changes a project's files, and gets none here: it
 * writes what is to be done, and a card under its reply (packages/ui/src/conversation/HandOff.tsx) lets the user open a
 * new session with those words in its input. Nothing is started or sent by it. */
import { listProjects, type Project, type RunTool, type World } from "@zirma/core";
import { MAX_HANDOFF } from "@zirma/protocol";

/** The projects a session can be started in, by the name the model gives: with its folder where two share a name. */
function named(projects: readonly Project[]): Map<string, Project> {
  const trusted = projects.filter((project) => project.trustedAt !== null);
  const shared = (name: string) => trusted.filter((project) => project.name === name).length > 1;
  return new Map(trusted.map((project) => [shared(project.name) ? `${project.name} (${project.path})` : project.name, project]));
}

export function handoffTool(world: World): RunTool {
  const projects = named(listProjects(world));
  return {
    name: "session_handoff",
    label: "Hand to a session",
    needsUser: true,
    description: [
      "Hand work on the code or files of one of the user's projects to a development session, where you can read and change the project's files and run commands. Here you cannot.",
      "Use it when the user asks for a change to code, a site, an app or a script they have or want made, or to find out how their code does something.",
      "Not for a question you can answer here, nor for a few lines of code they only want to read in your reply. When they ask what you think of a change, answer that, and hand it over once they say to go ahead.",
      "It starts nothing: it puts a card under your reply, and the user opens a new session there with your brief in its input, to read, change and send themselves.",
      "So say in one sentence that this is work for a development session and the brief is on the card below; do not repeat the brief, and never say the work is started or done. One brief for one request.",
      "When it carries on from a session they had, name that one: they can open it and go on there instead.",
    ].join(" "),
    parameters: {
      type: "object", required: ["brief"], additionalProperties: false,
      properties: {
        ...(projects.size ? { project: { type: "string", enum: [...projects.keys()], description: "The project this is about. Left out when none of them fits or you cannot tell which: the user picks it, or makes a new one, on opening the card" } } : {}),
        brief: {
          type: "string", minLength: 1, maxLength: MAX_HANDOFF,
          description: "What to do, as the user would ask it there, in their language. The session sees nothing of this conversation, so everything it needs is here. The first line is the task in a few words, on its own; then what is wanted, what was settled here and why, what to leave alone, and how to tell it is done. Only what the user said or you read, and a guess marked as one: you have not seen the code, so do not say how it is written or where",
        },
      },
    },
    describe: (params) => String(params.project ?? "").slice(0, 80),
    execute(params, _signal, context) {
      const brief = String(params.brief ?? "").trim().slice(0, MAX_HANDOFF);
      if (!brief) return "Write the brief: what is to be done.";
      const said = String(params.project ?? "").trim();
      const project = projects.get(said) ?? null;
      if (said && !project) return projects.size ? `No such project. Use one of: ${[...projects.keys()].join(", ")}; or leave project out, and the user picks it.` : "The user has no project yet. Leave project out: they pick or make one on opening the card.";
      context?.note("handoff", { project: project?.id ?? null, name: project?.name ?? null, brief });
      return `A card under your reply opens a new session${project ? ` in ${project.name}` : ""} with this brief in its input. Nothing has started, and nothing will until the user sends it.`;
    },
  };
}
