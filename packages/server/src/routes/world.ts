/** The world as a device sees it: the state, what happens in it as it happens, the models it can choose, and who is
 * looking (attention.ts). */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  getSettings, isSession, latestEventSeq, listAreas, listAutomations, listConversations, listDevices, listEvents, listNotices, listOpenProposals,
  listPreferences, listProjects, listRunReceipts, listRuns, reportPresence, sessionEvent, sessionIds, type LiveUpdate,
} from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { CoreEvent, LiveUpdate as WireLiveUpdate, ModelsResponse, ModuleSnapshotPatch, OutletsResponse, OutletReport, StateResponse } from "@zirma/protocol";
import { PROTOCOL_VERSION } from "@zirma/protocol";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cookieToken } from "../cookies.ts";
import type { Home } from "../home.ts";
import { WEB_SESSION_COOKIE } from "../web-lock.ts";
import { HttpError } from "../wire.ts";
import { json, route, STREAMING, type Peer } from "./table.ts";

/** Whether whoever asks may go into development sessions: this machine, or a device the user gave `dev`. */
export const mayDev = (peer: Peer) => peer.local || !!peer.device?.scopes.includes("dev");

/** What a device says it already holds of the modules' snapshots: `have=todo.<revision>,mail.<revision>` (the
 * revisions are the ones the last state came with), or `modules=0` from a caller that reads none of them. */
function held(query: URLSearchParams) {
  const revisions = new Map<string, string>();
  for (const part of (query.get("have") ?? "").split(",").slice(0, 64)) {
    const dot = part.indexOf(".");
    if (dot > 0) revisions.set(part.slice(0, dot), part.slice(dot + 1));
  }
  const patches = new Set((query.get("patch") ?? "").split(",").slice(0, 64));
  return { none: query.get("modules") === "0", revisions, patches };
}

export function state(home: Home, peer: Peer, has = held(new URLSearchParams())): StateResponse {
  // One synchronous read: no commit can land between these statements.
  // The snapshots are most of the state (a calendar, an inbox) and seldom what changed. Each goes out with a
  // revision, a digest of what it says; a device that names the one it holds is not sent the same thing again.
  const modules: Record<string, unknown> = {};
  const revisions: Record<string, string> = {};
  const modulePatches: Record<string, ModuleSnapshotPatch> = {};
  if (!has.none) for (const module of home.modules) {
    const kept = home.snapshot(module.id);
    if (!kept) continue;
    revisions[module.id] = kept.revision;
    const from = has.revisions.get(module.id);
    if (from === kept.revision) continue;
    if (kept.patch && kept.patch.from === from && has.patches.has(module.id)) modulePatches[module.id] = kept.patch;
    else modules[module.id] = kept.snapshot;
  }
  // A device without `dev` gets a development session's title and whether it is busy, and nothing it said or did.
  const devAccess = mayDev(peer) ? "allowed" : !peer.local && peer.device?.devAccessRequested ? "pending" : "off";
  const hidden = devAccess === "allowed" ? null : sessionIds(home.world);
  const requests = peer.local ? listDevices(home.world).filter((device) => device.devAccessRequested).map(({ id, name }) => ({ id, name })) : [];
  const hiddenConversations = hidden ? [...hidden] : [];
  const runs = listRuns(home.world, { limit: 50, includeWaiting: true, hiddenConversations });
  const views: StateResponse["views"] = {};
  for (const module of home.modules) if (module.views?.length) views[module.id] = module.views.map((view) => ({ id: view.id, title: view.title }));
  return {
    protocol: PROTOCOL_VERSION,
    devAccess,
    ...(requests.length ? { devAccessRequests: requests } : {}),
    cursor: latestEventSeq(home.world),
    conversations: listConversations(home.world).map((conversation) => (hidden?.has(conversation.id) ? { ...conversation, lastGoal: null, firstGoal: null, commands: [], unreadReplyId: null } : conversation)),
    runs,
    receipts: listRunReceipts(home.world, runs.map((run) => run.id)),
    // Presented ones too: the device that showed one keeps showing it until acknowledged.
    notices: listNotices(home.world, { states: ["pending", "claimed", "presented"], includeNeedsYou: true, hiddenConversations }),
    modules,
    revisions,
    ...(Object.keys(modulePatches).length ? { modulePatches } : {}),
    views,
    areas: listAreas(home.world),
    preferences: listPreferences(home.world),
    proposals: listOpenProposals(home.world),
    settings: getSettings(home.world),
    automations: listAutomations(home.world),
    projects: listProjects(home.world).map((project) => ({ ...project, gitRoot: !!project.trustedAt && existsSync(join(project.path, ".git")) })),
  };
}

const RUN_ENDED = new Set(["run.completed", "run.failed", "run.cancelled", "run.interrupted"]);

/** Server-Sent Events: replay after the cursor, then follow commits. Live
 * updates (a reply being written) go out as they happen and are never replayed.
 */
function events(home: Home, peer: Peer, req: IncomingMessage, res: ServerResponse, query: URLSearchParams, canStream: () => boolean): void {
  // A device without `dev` still hears that something happened in a development session (so its lists stay right),
  // but not what: such an event goes out with an empty payload, and what a session is writing does not go out.
  const open = mayDev(peer);
  const fromHeader = Number(req.headers["last-event-id"]);
  const fromQuery = Number(query.get("after"));
  let cursor = Number.isInteger(fromHeader) && fromHeader >= 0 ? fromHeader : Number.isInteger(fromQuery) && fromQuery >= 0 ? fromQuery : latestEventSeq(home.world);
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write(`retry: 2000\n\n`);
  /** What this device has been sent of each reply being written, by run; and of the thought each run is in. */
  const written = query.get("delta") === "1" ? new Map<string, string>() : null;
  const thought = query.get("delta") === "1" ? new Map<string, { thought: number; text: string }>() : null;
  const flush = () => {
    if (!canStream()) { res.end(); return; }
    for (;;) {
      const page = listEvents(home.world, { after: cursor, limit: 500 });
      for (const event of page.events as CoreEvent[]) {
        if (event.runId && RUN_ENDED.has(event.kind)) { written?.delete(event.runId); thought?.delete(event.runId); }
        if (event.kind === "device.dev_requested" && !peer.local && event.subject !== `device:${peer.device?.id}`) continue;
        const sent = open || !sessionEvent(home.world, event) ? event : { ...event, payload: {} };
        res.write(`id: ${event.seq}\nevent: core\ndata: ${JSON.stringify(sent)}\n\n`);
      }
      cursor = page.cursor;
      if (page.events.length < 500) return;
    }
  };
  flush();
  const unsubscribe = home.world.onCommit(() => setImmediate(() => { if (!res.writableEnded) flush(); }));
  const onLive = (update: LiveUpdate) => {
    if (res.writableEnded || !canStream() || (!open && isSession(home.world, update.conversationId))) return;
    // What the model is doing before its words: sent as it is, and the reply's words are not touched.
    if ("doing" in update) { res.write(`event: live\ndata: ${JSON.stringify(update)}\n\n`); return; }
    // A thought being written goes the way the reply does, apart from it: whole once, then what was written since;
    // whole again for the next thought, or when the words do not simply go on.
    if ("thinking" in update) {
      const { thought: number, text } = update.thinking;
      const had = thought?.get(update.runId);
      thought?.set(update.runId, update.thinking);
      const goesOn = had !== undefined && had.thought === number && text.length >= had.text.length && text.startsWith(had.text);
      const sent: WireLiveUpdate = { runId: update.runId, conversationId: update.conversationId,
        thinking: goesOn ? { thought: number, at: had.text.length, add: text.slice(had.text.length) } : { thought: number, text } };
      res.write(`event: live\ndata: ${JSON.stringify(sent)}\n\n`);
      return;
    }
    // The engine says the whole reply so far each time. A device is sent it once, then only what was written since;
    // the whole again whenever the text does not simply go on from what this device has.
    const had = written?.get(update.runId);
    written?.set(update.runId, update.text);
    const sent: WireLiveUpdate = had !== undefined && update.text.length >= had.length && update.text.startsWith(had)
      ? { runId: update.runId, conversationId: update.conversationId, at: had.length, add: update.text.slice(had.length) }
      : update;
    res.write(`event: live\ndata: ${JSON.stringify(sent)}\n\n`);
  };
  home.live.on("update", onLive);
  const keepAlive = setInterval(() => res.write(`: keep-alive\n\n`), 25_000);
  req.on("close", () => { unsubscribe(); home.live.off("update", onLive); clearInterval(keepAlive); });
}


const OUTLET_CLIENT = "^[A-Za-z0-9._:-]{1,80}$";

export const WORLD_ROUTES = [
  route({
    method: "GET", path: "/api/state", access: "device",
    handle: ({ home, peer, query }) => json(200, state(home, peer, held(query))),
  }),
  route({
    method: "GET", path: "/api/events", access: "device",
    handle({ home, options, peer, req, res, query }) {
      if (peer.local) { events(home, peer, req, res, query, () => true); return STREAMING; }
      if (!options.remote || !peer.device) throw new HttpError(404, "Not found");
      // The reconnect checks the device's current scopes and rejects a revoked device.
      const id = peer.device.id;
      const remote = options.remote;
      const token = cookieToken(req, WEB_SESSION_COOKIE);
      const unlocked = () => !remote.webLock.status(id, token).locked;
      const endStream = (changed: string | null) => { if (changed === null || changed === id) res.end(); };
      remote.events.on("revoked", endStream);
      remote.events.on("scopeChanged", endStream);
      remote.events.on("lockChanged", endStream);
      req.on("close", () => {
        remote.events.off("revoked", endStream);
        remote.events.off("scopeChanged", endStream);
        remote.events.off("lockChanged", endStream);
      });
      events(home, peer, req, res, query, unlocked);
      return STREAMING;
    },
  }),
  route({
    method: "GET", path: "/api/models", access: "device",
    handle: async ({ home }) => json(200, { models: await home.models() } satisfies ModelsResponse),
  }),
  // A window or the Mac says what it sees, and anyone who may talk to Zirma may ask who is looking. None of
  // it is recorded: the home node only keeps the latest from each outlet (attention.ts).
  route({
    method: "GET", path: "/api/outlets", access: "device",
    handle({ home }) {
      const now = Date.now();
      return json(200, {
        outlets: home.outlets.list(now).map((outlet) => ({
          client: outlet.id, kind: outlet.kind as OutletReport["kind"], device: outlet.device, attending: outlet.attending,
          idleSeconds: outlet.activeAt === undefined ? null : Math.max(0, Math.round((now - outlet.activeAt) / 1000)),
          reportedSecondsAgo: Math.round((now - outlet.reportedAt) / 1000),
        })),
      } satisfies OutletsResponse);
    },
  }),
  route<OutletReport>({
    method: "POST", path: "/api/outlets", access: "device",
    body: { json: Type.Object({ client: Type.String({ pattern: OUTLET_CLIENT }), kind: Type.Union([Type.Literal("window"), Type.Literal("machine")]), attending: Type.Boolean(), idleMs: Type.Optional(Type.Number({ minimum: 0 })) }) },
    handle({ home, peer, body }) {
      // It is taken as coming from whoever sent it: a paired device, or this machine.
      const device = peer.local ? "home" : peer.device!.id;
      home.outlets.report(device, { client: body.client, kind: body.kind, attending: body.attending, ...(body.idleMs === undefined ? {} : { idleMs: body.idleMs }) });
      return json(200, {});
    },
  }),
  route<{ client: string; kind: "active" | "away" }>({
    method: "POST", path: "/api/presence", access: "device",
    body: { json: Type.Object({ client: Type.String(), kind: Type.Union([Type.Literal("active"), Type.Literal("away")]) }) },
    handle: ({ home, body }) => json(200, reportPresence(home.world, { clientId: body.client, kind: body.kind, ...home.presence })),
  }),
];
