/** What the user allowed beyond one call, so the same question is not asked again (docs/design/engine-seam.md
 * §3.1.2): folders a conversation may read without asking (「这次对话都允许」), and the connectors' tools that never
 * ask again (「以后都允许」) until taken back in Settings → Connectors. The commands a development session may run
 * are in shell.ts. Each keeps who said so (`home`, or a paired device's id): a removed device's word goes with it.
 *
 * Also what a conversation may read back without asking: the files outside its project its runs changed, with the
 * user's yes. The gate's rule (gate.ts `decideCall`) reads all of these through the run's situation.
 */
import { isAbsolute } from "node:path";
import { ConversationError } from "./conversations.ts";
import { appendEvent } from "./events.ts";
import type { World } from "./world.ts";

const MAX_FOLDERS = 50;
/** A connector's name, as `mcp.json` keys it (the middle of `mcp__<name>__<tool>`). */
const SERVER = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TOOL = 200;
const MAX_BY = 64;

export class GrantError extends Error {
  override readonly name = "GrantError";
}

export interface FolderGrant {
  /** Absolute and resolved: this folder and everything in it. */
  folder: string;
  by: string;
  at: string;
}

export interface ToolGrant {
  server: string;
  tool: string;
  by: string;
  at: string;
}

/** How a tool grant is named in a permission request and in the run's situation: `server/tool`. A server's name has
 * no slash, so the first one splits it. */
export function toolKey(server: string, tool: string): string {
  return `${server}/${tool}`;
}

function splitToolKey(key: string): { server: string; tool: string } {
  const at = key.indexOf("/");
  return { server: key.slice(0, Math.max(at, 0)), tool: at < 0 ? "" : key.slice(at + 1) };
}

function readFolders(world: World, conversationId: string): FolderGrant[] {
  const row = world.db.prepare("SELECT folders FROM core_conversations WHERE id = ?").get(conversationId);
  if (!row) throw new ConversationError("missing");
  return JSON.parse(row.folders as string) as FolderGrant[];
}

/** The folders the user let this conversation read, oldest first. */
export function listFolderGrants(world: World, conversationId: string): FolderGrant[] {
  return readFolders(world, conversationId);
}

/** The user let this conversation read this folder and what is in it; granting twice is a no-op. The gate decides
 * which folder a question offers (never the root, the home folder or above it); this only keeps the answer. */
export function grantFolder(world: World, conversationId: string, folder: string, by: string, now: number = world.now()): FolderGrant[] {
  if (!isAbsolute(folder) || folder.length > 1000) throw new GrantError("A folder grant is an absolute path");
  return world.tx((db) => {
    const grants = readFolders(world, conversationId);
    if (grants.some((grant) => grant.folder === folder)) return grants;
    const next = [...grants, { folder, by: by.slice(0, MAX_BY), at: new Date(now).toISOString() }].slice(-MAX_FOLDERS);
    db.prepare("UPDATE core_conversations SET folders = ? WHERE id = ?").run(JSON.stringify(next), conversationId);
    appendEvent(db, { kind: "conversation.folder_allowed", subject: `conversation:${conversationId}`, payload: { folder, by }, runId: null, now });
    return next;
  });
}

/** The connectors' tools the user always allows, by server then tool. */
export function listToolGrants(world: World): ToolGrant[] {
  return world.db.prepare("SELECT server, tool, by, at FROM core_tool_grants ORDER BY server, tool").all()
    .map((row) => ({ server: row.server as string, tool: row.tool as string, by: row.by as string, at: row.at as string }));
}

/** The user always allows this tool of a connector they connected (a grant named `server/tool`). */
export function grantTool(world: World, key: string, by: string, now: number = world.now()): void {
  const { server, tool } = splitToolKey(key);
  if (!SERVER.test(server) || !tool || tool.length > MAX_TOOL) throw new GrantError("A tool grant names a connector and one of its tools");
  world.tx((db) => {
    const done = db.prepare("INSERT INTO core_tool_grants (server, tool, by, at) VALUES (?, ?, ?, ?) ON CONFLICT (server, tool) DO NOTHING")
      .run(server, tool, by.slice(0, MAX_BY), new Date(now).toISOString());
    if (done.changes) appendEvent(db, { kind: "connector.tool_allowed", subject: `connector:${server}`, payload: { server, tool, by }, runId: null, now });
  });
}

/** The user took "always" back for one tool: it asks again. */
export function revokeTool(world: World, server: string, tool: string, now: number = world.now()): void {
  world.tx((db) => {
    const done = db.prepare("DELETE FROM core_tool_grants WHERE server = ? AND tool = ?").run(server, tool);
    if (done.changes) appendEvent(db, { kind: "connector.tool_revoked", subject: `connector:${server}`, payload: { server, tool }, runId: null, now });
  });
}

/** A connector was removed: what the user allowed of it goes too, so a new one under the same name starts asking. */
export function forgetConnectorTools(world: World, server: string): number {
  return world.tx((db) => Number(db.prepare("DELETE FROM core_tool_grants WHERE server = ?").run(server).changes));
}

/** A device was removed: the folders and tools it allowed ask again. Only inside a world transaction. Returns how
 * many grants were dropped. (Its session commands: shell.ts `dropGrantsBy`.) */
export function dropAllowancesBy(world: World, device: string, now: number = world.now()): number {
  let dropped = 0;
  for (const row of world.db.prepare("SELECT id, folders FROM core_conversations WHERE folders != '[]'").all()) {
    const grants = JSON.parse(row.folders as string) as FolderGrant[];
    const next = grants.filter((grant) => grant.by !== device);
    if (next.length === grants.length) continue;
    world.db.prepare("UPDATE core_conversations SET folders = ? WHERE id = ?").run(JSON.stringify(next), row.id as string);
    for (const grant of grants) {
      if (grant.by !== device) continue;
      dropped++;
      appendEvent(world.db, { kind: "conversation.folder_revoked", subject: `conversation:${row.id as string}`, payload: { folder: grant.folder, device }, runId: null, now });
    }
  }
  for (const row of world.db.prepare("SELECT server, tool FROM core_tool_grants WHERE by = ?").all(device)) {
    world.db.prepare("DELETE FROM core_tool_grants WHERE server = ? AND tool = ?").run(row.server as string, row.tool as string);
    dropped++;
    appendEvent(world.db, { kind: "connector.tool_revoked", subject: `connector:${row.server as string}`, payload: { server: row.server, tool: row.tool, device }, runId: null, now });
  }
  return dropped;
}

/** The files outside its project this conversation's runs changed (their receipts keep the full path): it may read
 * them back without asking. */
export function filesChangedIn(world: World, conversationId: string): string[] {
  return world.db.prepare(`SELECT DISTINCT json_extract(e.payload, '$.path') AS path FROM core_events e JOIN core_runs r ON r.id = e.run_id
    WHERE e.kind = 'file.changed' AND r.conversation_id = ?`).all(conversationId)
    .map((row) => String(row.path ?? "")).filter((path) => isAbsolute(path));
}
