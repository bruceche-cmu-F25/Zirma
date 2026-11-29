/** What every module has through the home node: its operations and queries, the small images it keeps, and a fresh
 * read of the outside service it mirrors. (What a module answers itself is its own `routes`, in the same table.) */
import { invokeOp, runQuery, Type } from "@zirma/module-kit";
import type { OpRequest } from "@zirma/protocol";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, route } from "./table.ts";

/** `<module>.<name>`, as operations and queries are named. */
const NAME = ":name([a-z][a-z0-9]*\\.[a-z][a-z_]*)";

export const MODULE_ROUTES = [
  route<OpRequest>({
    method: "POST", path: `/api/ops/${NAME}`, access: "device", body: { json: Type.Object({ requestId: Type.String(), input: Type.Optional(Type.Unknown()) }) },
    handle({ home, params, body }) {
      const answer = invokeOp(home.world, home.modules, { op: params.name, requestId: body.requestId, input: body.input });
      home.deliver();
      return json(200, answer);
    },
  }),
  // A module's read that is too big for the state (one mail's body). Changes nothing, so it is not a command.
  route<{ input?: unknown }>({
    method: "POST", path: `/api/queries/${NAME}`, access: "device", body: { json: Type.Object({ input: Type.Optional(Type.Unknown()) }) },
    handle: ({ home, params, body }) => json(200, { result: runQuery(home.modules, home.world, params.name, body.input) }),
  }),
  // A small image a module keeps (a site's icon). It came from the web, so it is served as an image and nothing
  // else: its type is one of a few, never sniffed by the browser, and it may load and run nothing.
  route({
    method: "GET", path: "/api/modules/:module([a-z][a-z0-9]*)/files/:name([A-Za-z0-9._-]{1,255})", access: "device",
    handle({ home, params, peer }) {
      const found = home.modules.find((module) => module.id === params.module)?.file?.(home.world, params.name);
      if (!found || !/^image\/(png|jpeg|gif|webp|x-icon|svg\+xml)$/.test(found.type)) throw new HttpError(404, "Not found");
      return {
        status: 200, bytes: found.bytes,
        headers: {
          "Content-Type": found.type, "Content-Length": found.bytes.byteLength, "Cache-Control": peer.local ? "private, max-age=86400" : "no-store",
          "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
      };
    },
  }),
  // Refresh a module's mirror of an outside service now (the calendar, the inbox); answers when it is done.
  route<Record<string, unknown>>({
    method: "POST", path: "/api/modules/:module([a-z][a-z0-9]*)/sync", access: "device", body: { json: ANY_OBJECT },
    async handle({ home, params }) {
      if (!home.modules.some((module) => module.id === params.module && module.sync)) throw new HttpError(404, "Not found");
      await home.syncModule(params.module);
      return json(200, {});
    },
  }),
];
