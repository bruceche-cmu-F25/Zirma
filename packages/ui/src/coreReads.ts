/** The core's own reads outside the snapshot (docs/design/reads.md §3.1): how each is read, and what makes it old.
 *
 * Nothing tells when these change: a model signed in, a key, a skill or a connector added, possibly in another window
 * or by another app on this Mac. So each is read again when the window or the stream comes back (`looked`), and by
 * the page that changed it (`again`). Once the home node tells of such a change in an event, its read gets an `after`
 * here, and nothing else changes (§9.3). */
import type { ArchivedConversation, ConnectionsResponse, CoreEvent, McpConnectorsResponse, ModelAccountsResponse, ModelsResponse, NewProjectDefaults, ProjectBranches, RemoteResponse, Run, RunSources, SessionBranch, SessionChanges, SessionPullRequest, SkillsResponse, VoiceStatus, WebResponse } from "@zirma/protocol";
import type { Read } from "./reads.ts";

const looked = <T>(key: string, run: Read<T>["run"]): Read<T> => ({ key: `core ${key}`, run, looked: true });

/** The models Zirma can think with now: settings, the model picker and Today read the same one. */
export const MODELS = looked<ModelsResponse>("models", (api) => api.models());
/** Who Zirma can sign in to for models, and how each is signed in (Settings → Models). */
export const MODEL_ACCOUNTS = looked<ModelAccountsResponse>("model-accounts", (api) => api.request("/api/connections/models"));
export const SKILLS = looked<SkillsResponse>("skills", (api) => api.request("/api/skills"));
/** The Google accounts and what each may do (Settings → Accounts). */
export const ACCOUNTS = looked<ConnectionsResponse>("accounts", (api) => api.request("/api/connections"));
export const CONNECTORS = looked<McpConnectorsResponse>("connectors", (api) => api.request("/api/connections/mcp"));
/** Searching and reading the web, and the services for each (Settings → Web). */
export const WEB = looked<WebResponse>("web", (api) => api.request("/api/web"));
/** This device and the others that may reach the home node (Settings → Devices): each device's event says it changed. */
export const DEVICES: Read<RemoteResponse> = { key: "core devices", run: (api) => api.remote(), after: (event) => event.kind.startsWith("device.") };

/** A development session's work changes with its runs and the files they write; what changes outside Zirma (a commit
 * in the user's own terminal) shows when the window comes back. */
const working = (event: CoreEvent) => event.kind === "file.changed" || event.kind === "run.completed" || event.kind === "run.failed";
const ran = (event: CoreEvent) => event.kind === "run.completed" || event.kind === "run.failed";
/** Its changed files. */
export const sessionChanges = (id: string): Read<SessionChanges> => ({ key: `core changes ${id}`, run: (api) => api.changes(id), after: working, looked: true });
/** Where its branch stands (git on the home node). */
export const sessionBranch = (id: string): Read<SessionBranch> => ({ key: `core branch ${id}`, run: (api) => api.branch(id), after: working, looked: true });
/** Its branch's pull request. This asks GitHub, so only when a run ends (it may have pushed, or opened one) and when
 * the window comes back (it may have been merged). */
export const sessionPullRequest = (id: string, branch: string): Read<SessionPullRequest> => ({ key: `core pr ${id} ${branch}`, run: (api) => api.pullRequest(id), after: ran, looked: true });
/** What a commit of these files would be, with the token that commits exactly that: read once, never followed, so the
 * card commits what it shows. */
export const commitPreview = (id: string, paths: readonly string[]): Read<{ token: string; patch: string }> => ({ key: `core commit ${id} ${JSON.stringify(paths)}`, run: (api) => api.commitPreview(id, [...paths]) });
/** A project's branches, to start a session on one. */
export const projectBranches = (id: string): Read<ProjectBranches> => ({ key: `core branches ${id}`, run: (api) => api.projectBranches(id), looked: true });
/** The voices there are and how each speaks (Settings → Voice): read again when another voice is chosen, since that
 * says which is current, and when the window comes back (a voice may have been installed meanwhile). */
export const VOICE: Read<VoiceStatus> = { key: "core voice", run: (api) => api.voice(), follows: (state) => state.settings?.voice?.voice, looked: true };
/** Where a new project goes unless the user says otherwise. */
export const PROJECT_DEFAULTS: Read<NewProjectDefaults> = { key: "core project defaults", run: (api) => api.newProjectDefaults() };
/** One run, whole, when what was handed in was cut short: a finished run does not change. */
export const runRead = (id: string): Read<{ run: Run }> => ({ key: `core run ${id}`, run: (api) => api.run(id) });
/** What a run read, by kind (a morning brief's sources): recorded once, when it ran. */
export const runSources = (id: string): Read<{ evidence: RunSources | null }> => ({ key: `core sources ${id}`, run: (api) => api.runSources(id) });
/** The archived conversations: archiving one or bringing one back says it changed. */
export const ARCHIVED: Read<{ conversations: ArchivedConversation[] }> = {
  key: "core archived", run: (api) => api.archivedConversations(), after: (event) => event.kind === "conversation.archived" || event.kind === "conversation.restored",
};
