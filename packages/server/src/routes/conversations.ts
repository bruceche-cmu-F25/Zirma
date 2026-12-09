/** Conversations (development sessions among them), project folders, and the Mac app's own channel. */
import {
  againable, conversationRuns, conversationsAbout, defaultProjectParent, getConversation, getProject, isSession, listArchivedConversations, listRunActivity, listRunFiles, listRunReceipts,
  markConversationReplyRead, versionsOf,
} from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { ConversationDetail, RefsResponse } from "@zirma/protocol";
import { command } from "../commands.ts";
import type { Home } from "../home.ts";
import { projectBranches } from "../workspace.ts";
import { HttpError, parseObject } from "../wire.ts";
import { ANY_OBJECT, json, route, type RouteContext } from "./table.ts";

/** One of the harness's commands (commands.ts): the body's fields are its input, with what the address names. */
const ask = async ({ home, body }: RouteContext<Record<string, unknown>>, name: string, where?: Record<string, unknown>) => (await command(home, name, body, where)).result;

function conversationDetail(home: Home, id: string, query: URLSearchParams): ConversationDetail {
  const conversation = getConversation(home.world, id);
  const before = query.get("before") ?? undefined;
  const changed = query.has("runs") ? (query.get("runs") || "").split(",").filter(Boolean) : undefined;
  const validId = /^[A-Za-z0-9_-]{1,64}$/;
  if ((before !== undefined && (!validId.test(before) || changed)) || (changed && (changed.length > 64 || changed.some((key) => !validId.test(key))))) {
    throw new HttpError(400, "Invalid history query");
  }
  // A changed run brings its turn's other versions: a new version sets the old one aside without an event of its own.
  const page = conversationRuns(home.world, id, { before, changed: changed && versionsOf(home.world, changed).slice(0, 64) });
  const ids = page.runs.map((run) => run.id);
  return {
    conversation, ...page, receipts: listRunReceipts(home.world, ids), activity: listRunActivity(home.world, ids), files: listRunFiles(home.world, ids),
    again: againable(home.world, id),
  };
}

export const CONVERSATION_ROUTES = [
  route<Record<string, unknown>>({
    method: "POST", path: "/api/conversations", access: "dev", body: { json: ANY_OBJECT },
    handle: async (context) => json(201, await ask(context, "conversation.start")),
  }),
  // The conversations that began on one of a module's things, a note page say: its own list at the page's foot
  // (core refs.ts, docs/design/notes-agent.md §3.1). Ones that only brought it in or wrote it are not listed there.
  route({
    method: "GET", path: "/api/refs", access: "device",
    handle({ home, query }) {
      const module = query.get("module") ?? "", id = query.get("id") ?? "";
      if (!/^[a-z][a-z0-9_-]{0,63}$/.test(module) || !id || id.length > 1000) throw new HttpError(400, "Invalid ref");
      const answer: RefsResponse = { conversations: conversationsAbout(home.world, module, id, { hows: ["asked"] }) };
      return json(200, answer);
    },
  }),
  route({
    method: "GET", path: "/api/conversations/archived", access: "device",
    handle: ({ home, dev }) => json(200, { conversations: listArchivedConversations(home.world, { includeSessions: dev }) }),
  }),
  route({
    method: "GET", path: "/api/conversations/:id", access: "device",
    handle({ home, params, query, needDev }) {
      needDev(isSession(home.world, params.id));
      return json(200, conversationDetail(home, params.id, query));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/conversations/:id", access: "device", body: { json: ANY_OBJECT },
    async handle(context) {
      context.needDev(isSession(context.home.world, context.params.id));
      return json(200, await ask(context, "conversation.update", { id: context.params.id }));
    },
  }),
  route<{ runId: string }>({
    method: "POST", path: "/api/conversations/:id/read", access: "device", body: { json: Type.Object({ runId: Type.String({ pattern: "^[A-Za-z0-9_-]{1,64}$" }) }) },
    handle({ home, params, body, needDev }) {
      needDev(isSession(home.world, params.id));
      markConversationReplyRead(home.world, params.id, body.runId);
      return json(200, {});
    },
  }),

  // Project folders mean something only on this machine, and trusting one lets Zirma read it.
  route({
    method: "GET", path: "/api/projects/:id/branches", access: "dev",
    async handle({ home, params }) {
      const project = getProject(home.world, params.id);
      if (!project.trustedAt) throw new HttpError(409, "This folder is not trusted yet", "untrusted");
      return json(200, await projectBranches(project.path));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/projects", access: "local", body: { json: ANY_OBJECT },
    handle: async (context) => json(200, await ask(context, "project.add")),
  }),
  // A new project: where it goes unless the user names another place, and making it (a folder with `git init`).
  route({
    method: "GET", path: "/api/projects/new", access: "local",
    handle: ({ home }) => json(200, { parent: defaultProjectParent(home.world) }),
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/projects/new", access: "local", body: { json: ANY_OBJECT },
    handle: async (context) => json(200, await ask(context, "project.create")),
  }),
  ...(["trust", "remove"] as const).map((action) => route<Record<string, unknown>>({
    method: "POST", path: `/api/projects/:id/${action}`, access: "local", body: { json: ANY_OBJECT },
    handle: async (context) => json(200, await ask(context, `project.${action}`, { id: context.params.id })),
  })),

  // The Mac app comes for what only it can do (desk.ts): it waits here for a request and posts back its answer.
  // Anyone may ask whether it is there (it is running and comes for requests).
  route({
    method: "GET", path: "/api/desktop", access: "device",
    handle: ({ home }) => json(200, { present: home.desk.present }),
  }),
  route({
    method: "GET", path: "/api/desktop/requests", access: "local",
    async handle({ home, req }) {
      const gone = new AbortController();
      req.on("close", () => gone.abort());
      return json(200, { request: await home.desk.next(25_000, gone.signal) });
    },
  }),
  // A page's text is longer than a command's body may be.
  route<Buffer>({
    method: "POST", path: "/api/desktop/requests/:id([A-Za-z0-9_-]{1,32})", access: "local", body: { bytes: { max: 512 * 1024, tooBig: "Request too large" } },
    handle({ home, params, body: bytes }) {
      const body = parseObject<{ ok?: unknown; result?: unknown; error?: unknown }>(bytes.toString("utf8"));
      const known = home.desk.answer(params.id, body.ok === true ? { ok: true, result: body.result } : { ok: false, error: typeof body.error === "string" ? body.error : "failed" });
      return json(known ? 200 : 404, known ? {} : { error: "That request is no longer waited for" });
    },
  }),
];
