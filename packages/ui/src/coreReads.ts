/** The core's own reads outside the snapshot (docs/design/reads.md §3.1): how each is read, and what makes it old.
 *
 * Nothing tells when these change: a model signed in, a key, a skill or a connector added, possibly in another window
 * or by another app on this Mac. So each is read again when the window or the stream comes back (`looked`), and by
 * the page that changed it (`again`). Once the home node tells of such a change in an event, its read gets an `after`
 * here, and nothing else changes (§9.3). */
import type { ConnectionsResponse, McpConnectorsResponse, ModelAccountsResponse, ModelsResponse, SkillsResponse, WebResponse } from "@zirma/protocol";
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
