/** The user's own things: their settings, areas and preferences, their automations, their answers to what Zirma
 * proposes, and the notices shown to them. Each change is one of the harness's commands (commands.ts). */
import { acknowledgeNotice, claimNotice, getAutomation, isSession, listAreas, listAutomationRuns, listAutomations, listPreferences, presentNotice, type World } from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { ProposalResponse } from "@zirma/protocol";
import { command } from "../commands.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, route, type RouteContext } from "./table.ts";

type Sent = RouteContext<Record<string, unknown>>;
/** One of the harness's commands: the body's fields are its input, with what the address names. */
const ask = async ({ home, body }: Sent, name: string, where?: Record<string, unknown>) => command(home, name, body, where);
const changes = { json: ANY_OBJECT };

/** An automation as devices see it (with its next time and last run). */
const automationView = (world: World, id: string) => listAutomations(world).find((candidate) => candidate.id === id);

/** A command that answers with the whole list it changed, in order. */
const listing = (path: string, name: (context: Sent) => string, list: (world: World) => Record<string, unknown>) => route<Record<string, unknown>>({
  method: "POST", path, access: "device", body: changes,
  async handle(context) {
    await ask(context, name(context), context.params.id ? { id: context.params.id } : undefined);
    return json(200, list(context.home.world));
  },
});
const areas = (world: World) => ({ areas: listAreas(world) });
const preferences = (world: World) => ({ preferences: listPreferences(world) });

export const USER_ROUTES = [
  route<Record<string, unknown>>({
    method: "POST", path: "/api/settings", access: "device", body: changes,
    handle: async (context) => json(200, (await ask(context, "settings.update")).result),
  }),

  listing("/api/areas", () => "area.create", areas),
  listing("/api/areas/:id", () => "area.update", areas),
  listing("/api/areas/:id/move", () => "area.move", areas),
  listing("/api/areas/:id/delete", () => "area.delete", areas),
  listing("/api/preferences", () => "preference.create", preferences),
  listing("/api/preferences/:id", () => "preference.update", preferences),
  listing("/api/preferences/:id/delete", () => "preference.delete", preferences),

  // Automations answer as devices see one (with its next time and its last run).
  route<Record<string, unknown>>({
    method: "POST", path: "/api/automations", access: "device", body: changes,
    async handle(context) {
      const made = (await ask(context, "automation.create")).result as { id: string };
      return json(200, automationView(context.home.world, made.id) ?? made);
    },
  }),
  route({
    method: "GET", path: "/api/automations/:id/runs", access: "device",
    handle({ home, params, query, needDev }) {
      const rule = getAutomation(home.world, params.id);
      if (rule.conversationId) needDev(isSession(home.world, rule.conversationId));
      const before = query.get("before");
      if (before !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(before)) throw new HttpError(400, "Invalid history cursor");
      return json(200, listAutomationRuns(home.world, rule.id, before));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/automations/:id", access: "device", body: changes,
    async handle(context) {
      const changed = (await ask(context, "automation.update", { id: context.params.id })).result;
      return json(200, automationView(context.home.world, context.params.id) ?? changed);
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/automations/:id/run", access: "device", body: changes,
    handle: async (context) => json(202, (await ask(context, "automation.run", { id: context.params.id })).result),
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/automations/:id/delete", access: "device", body: changes,
    handle: async (context) => json(200, (await ask(context, "automation.delete", { id: context.params.id })).result),
  }),

  // The user's decisions on proposals.
  ...(["accept", "decline", "revise"] as const).map((decision) => route<Record<string, unknown>>({
    method: "POST", path: `/api/proposals/:id/${decision}`, access: "device", body: changes,
    async handle(context) {
      const decided = await ask(context, `proposal.${decision}`, { id: context.params.id });
      return json(200, { ...(decided.result as Omit<ProposalResponse, "replayed">), replayed: decided.replayed } satisfies ProposalResponse);
    },
  })),

  // A notice a device took to show, showed, or the user put away.
  ...(["claim", "present"] as const).map((step) => route<{ client: string }>({
    method: "POST", path: `/api/notices/:id([A-Za-z0-9_-]+)/${step}`, access: "device", body: { json: Type.Object({ client: Type.String() }) },
    handle: ({ home, params, body }) => json(200, step === "claim" ? claimNotice(home.world, params.id, body.client) : presentNotice(home.world, params.id, body.client)),
  })),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/notices/:id([A-Za-z0-9_-]+)/acknowledge", access: "device", body: changes,
    handle: ({ home, params }) => json(200, acknowledgeNotice(home.world, params.id)),
  }),
];
