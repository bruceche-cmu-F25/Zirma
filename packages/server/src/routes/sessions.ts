/** What a development session has besides its conversation: the user's terminal, its changes and branch, committing
 * and publishing them, and background processes. */
import { existsSync } from "node:fs";
import { getConversation, getProject, requireOpenSession, sessionRoot, type Conversation } from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { SessionBranch, SessionChanges, SessionProcesses, SessionPullRequest } from "@zirma/protocol";
import { command, sessionWrites } from "../commands.ts";
import { reviewCommit } from "../commit-review.ts";
import type { Home } from "../home.ts";
import { branchState, pullRequest, workspaceChanges, workspaceDiff } from "../workspace.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, route, STREAMING } from "./table.ts";

const SESSION = "/api/conversations/:id";

/** The conversation the address names, which must be a development session. */
function sessionOf(home: Home, id: string): Conversation & { projectId: string } {
  const found = getConversation(home.world, id);
  if (!found.projectId) throw new HttpError(404, "Not a development session");
  return found as Conversation & { projectId: string };
}

/** The session's folder; a session whose folder is gone has nothing to show or change. */
function rootOf(home: Home, found: Conversation): string | null {
  const root = sessionRoot(home.world, found);
  return root && existsSync(root) ? root : null;
}
const folderGone = () => new HttpError(409, "This session's folder is not there", "git_gone");

const TerminalBody = Type.Object({ cols: Type.Optional(Type.Unknown()), rows: Type.Optional(Type.Unknown()), data: Type.Optional(Type.Unknown()) });
type TerminalSent = { cols?: unknown; rows?: unknown; data?: unknown };

export const SESSION_ROUTES = [
  // The user's own terminal in a development session: a shell with everything their account can do, so only this
  // machine opens one, types into it or watches it. No device scope lets another device in.
  route<TerminalSent>({
    method: "POST", path: `${SESSION}/terminal`, access: "local", body: { json: TerminalBody },
    handle({ home, params, body }) {
      const found = sessionOf(home, params.id);
      requireOpenSession(home.world.db, found.id);
      const project = getProject(home.world, found.projectId);
      if (!project.trustedAt) throw new HttpError(409, "This folder is not trusted yet", "untrusted");
      return json(200, home.terminals.open(found.id, sessionRoot(home.world, found) ?? project.path, body));
    },
  }),
  route({
    method: "GET", path: `${SESSION}/terminal/stream`, access: "local",
    handle({ home, params, query, req, res }) {
      const { id } = sessionOf(home, params.id);
      const from = Number(query.get("from")) || 0;
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      const stop = home.terminals.follow(id, from, (event) => { if (!res.writableEnded) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`); });
      const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
      req.on("close", () => { stop(); clearInterval(keepAlive); });
      return STREAMING;
    },
  }),
  route<TerminalSent>({
    method: "POST", path: `${SESSION}/terminal/input`, access: "local", body: { json: TerminalBody },
    handle({ home, params, body }) {
      const { id } = sessionOf(home, params.id);
      requireOpenSession(home.world.db, id);
      home.terminals.write(id, typeof body.data === "string" ? body.data : "");
      return json(200, {});
    },
  }),
  route<TerminalSent>({
    method: "POST", path: `${SESSION}/terminal/resize`, access: "local", body: { json: TerminalBody },
    handle({ home, params, body }) {
      home.terminals.resize(sessionOf(home, params.id).id, body.cols, body.rows);
      return json(200, {});
    },
  }),
  route<TerminalSent>({
    method: "POST", path: `${SESSION}/terminal/close`, access: "local", body: { json: TerminalBody },
    handle({ home, params }) {
      home.terminals.close(sessionOf(home, params.id).id);
      return json(200, {});
    },
  }),

  // A development session's changes since its snapshot, and one file's diff; where its branch stands (and its pull
  // request, which asks GitHub); committing them, and pushing them with a pull request.
  route({
    method: "GET", path: `${SESSION}/changes`, access: "dev",
    async handle({ home, params }) {
      const found = sessionOf(home, params.id);
      const root = rootOf(home, found);
      if (!root) return json(200, { branch: found.branch, base: found.base, files: [], gone: true } satisfies SessionChanges);
      const writes = sessionWrites(home, found.id);
      const changes = await workspaceChanges(root, found.base, writes);
      const touched = new Set(writes.map((entry) => entry.path));
      const suggested = changes.files.filter((file) => found.worktree || touched.has(file.path)).map((file) => file.path);
      return json(200, { ...changes, suggested } satisfies SessionChanges);
    },
  }),
  route({
    method: "GET", path: `${SESSION}/diff`, access: "dev",
    async handle({ home, params, query }) {
      const found = sessionOf(home, params.id);
      const root = rootOf(home, found) ?? (() => { throw folderGone(); })();
      return json(200, { diff: await workspaceDiff(root, found.base, query.get("path") ?? "") });
    },
  }),
  route({
    method: "GET", path: `${SESSION}/branch`, access: "dev",
    async handle({ home, params }) {
      const root = rootOf(home, sessionOf(home, params.id)) ?? (() => { throw folderGone(); })();
      return json(200, await branchState(root) satisfies SessionBranch);
    },
  }),
  route({
    method: "GET", path: `${SESSION}/pr`, access: "dev",
    async handle({ home, params }) {
      const root = rootOf(home, sessionOf(home, params.id)) ?? (() => { throw folderGone(); })();
      const branch = (await branchState(root)).branch;
      return json(200, { pr: branch ? await pullRequest(root, branch) : null } satisfies SessionPullRequest);
    },
  }),
  route<{ paths: string[] }>({
    method: "POST", path: `${SESSION}/commit-preview`, access: "dev",
    body: { json: Type.Object({ paths: Type.Array(Type.String(), { maxItems: 1000 }) }) },
    async handle({ home, params, body }) {
      const found = sessionOf(home, params.id);
      const root = rootOf(home, found) ?? (() => { throw folderGone(); })();
      const changes = await workspaceChanges(root, found.base, sessionWrites(home, found.id));
      const { token, patch } = await reviewCommit(root, body.paths, changes.files.map((file) => file.path));
      return json(200, { token, patch });
    },
  }),
  ...(["commit", "publish"] as const).map((action) => route<Record<string, unknown>>({
    method: "POST", path: `${SESSION}/${action}`, access: "dev", body: { json: ANY_OBJECT },
    handle: async ({ home, params, body }) => json(200, (await command(home, `session.${action}`, body, { id: sessionOf(home, params.id).id })).result),
  })),

  // Background processes in a development session. Starting one is the user's own command, so only this machine
  // may (like the terminal); seeing, reading and stopping them is a development session's business.
  route({
    method: "GET", path: `${SESSION}/processes`, access: "dev",
    handle: ({ home, params }) => json(200, { processes: home.processes.list(sessionOf(home, params.id).id) } satisfies SessionProcesses),
  }),
  route<{ command: string; name?: unknown }>({
    method: "POST", path: `${SESSION}/processes`, access: "local", body: { json: Type.Object({ command: Type.String(), name: Type.Optional(Type.Unknown()) }) },
    handle({ home, params, body }) {
      const found = sessionOf(home, params.id);
      const root = sessionRoot(home.world, found);
      if (!root) throw new HttpError(400, "command is required");
      requireOpenSession(home.world.db, found.id);
      return json(201, home.processes.start(found.id, { command: body.command, cwd: root, name: typeof body.name === "string" ? body.name : undefined, by: "user" }));
    },
  }),
  route({
    method: "GET", path: `${SESSION}/processes/:process/logs`, access: "dev",
    handle({ home, params, query }) {
      const { id } = sessionOf(home, params.id);
      return json(200, home.processes.logs(id, params.process, Number(query.get("lines")) || 400, query.has("seen") ? Number(query.get("seen")) : undefined));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: `${SESSION}/processes/:process/stop`, access: "dev", body: { json: ANY_OBJECT },
    handle({ home, params }) {
      home.processes.stop(sessionOf(home, params.id).id, params.process);
      return json(200, {});
    },
  }),
];
