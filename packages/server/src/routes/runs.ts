/** Runs: asking Zirma something, and what is done with a run while and after it works. */
import { againRun, answerRequest, getRun, isSession, runInSession, submitRun, withCoreContext } from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { AgainRunRequest, RespondRequest, SteerRequest, SubmitRunRequest } from "@zirma/protocol";
import { command, profileFor } from "../commands.ts";
import { DEVELOPER_PROFILE } from "../profiles.ts";
import { runSources, sourcesToday } from "../run-sources.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, route, type RouteContext } from "./table.ts";

/** A run's id. */
const RUN = "/api/runs/:id([A-Za-z0-9_-]+)";
const nullableText = Type.Optional(Type.Union([Type.String(), Type.Null()]));

/** A run that is a development session's needs the asker to be let into those. */
const ofRun = ({ home, params, needDev }: RouteContext<unknown>) => { needDev(runInSession(home.world, params.id)); return params.id; };

export const RUN_ROUTES = [
  // A new run replays by its request id in the runs themselves, so it is not one of the harness's commands.
  route<SubmitRunRequest>({
    method: "POST", path: "/api/runs", access: "device",
    body: { json: Type.Object({
      requestId: Type.String(), goal: Type.String(), conversationId: Type.Optional(Type.String()), context: Type.Optional(Type.Unknown()),
      attachments: Type.Optional(Type.Array(Type.String())), model: nullableText, thinking: nullableText, speed: nullableText,
    }) },
    handle({ home, body, needDev }) {
      needDev(isSession(home.world, body.conversationId));
      const profile = profileFor(home.world, body.conversationId);
      // A session is its own page: what page the user had open is not its context.
      const context = profile === DEVELOPER_PROFILE ? undefined : body.context;
      const result = withCoreContext({ actor: "user" }, () => submitRun(home.world, {
        requestId: body.requestId, goal: body.goal, profile, conversationId: body.conversationId, context, attachments: body.attachments,
        model: body.model, thinking: body.thinking, speed: body.speed,
      }));
      home.kick();
      return json(result.replayed ? 200 : 202, result);
    },
  }),
  route({
    method: "GET", path: RUN, access: "device",
    handle: (context) => json(200, getRun(context.home.world, ofRun(context))),
  }),
  // Where the things a finished run read are today (run-sources.ts; each module says of its own).
  route({
    method: "GET", path: `${RUN}/sources`, access: "device",
    async handle(context) {
      const { home } = context;
      const detail = getRun(home.world, ofRun(context));
      const evidence = await runSources(home.world, detail.run, home.modules);
      return json(200, { evidence: evidence && sourcesToday(home.world, home.modules, evidence, detail.run.outcome?.reply ?? "") });
    },
  }),
  route<SteerRequest>({
    method: "POST", path: `${RUN}/steer`, access: "device", body: { json: Type.Object({ text: Type.String({ pattern: "\\S" }) }) },
    async handle(context) {
      const id = ofRun(context);
      if (!(await context.home.steer(id, context.body.text))) throw new HttpError(409, "That run is not working right now; send it as a new message", "not_running");
      return json(200, { delivered: true });
    },
  }),
  // Another version of the last turn: a new run, which replays by its request id like any other (core againRun).
  route<AgainRunRequest>({
    method: "POST", path: `${RUN}/again`, access: "device", body: { json: Type.Object({ requestId: Type.String(), goal: Type.Optional(Type.String()) }) },
    handle(context) {
      const { home, body } = context;
      const result = withCoreContext({ actor: "user" }, () => againRun(home.world, ofRun(context), { requestId: body.requestId, goal: body.goal }));
      home.kick();
      return json(result.replayed ? 200 : 202, result);
    },
  }),
  route<RespondRequest>({
    method: "POST", path: `${RUN}/respond`, access: "device", body: { json: Type.Object({ requestId: Type.String(), answer: Type.String() }) },
    handle(context) {
      const { home, body, peer } = context;
      // Who answered: an `always` (this command, for the rest of the session) ends with the device that gave it.
      return json(200, answerRequest(home.world, ofRun(context), { requestId: body.requestId, answer: body.answer, by: peer.local ? "home" : peer.device?.id }));
    },
  }),
  ...(["cancel", "resume", "use"] as const).map((action) => route<Record<string, unknown>>({
    method: "POST", path: `${RUN}/${action}`, access: "device", body: { json: ANY_OBJECT },
    handle: async (context) => json(200, (await command(context.home, `run.${action}`, context.body, { id: ofRun(context) })).result),
  })),
];
