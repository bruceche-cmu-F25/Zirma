/** The addresses modules answer themselves (module-kit `ModuleRoute`; docs/design/module-host.md §5), served by the
 * home node for every module alike: who may reach one, how much body it may send and whether that body is what the
 * route asked for are settled here, before the module's code runs. Nothing in this file knows a module by name.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { checkedAgainst, type ModuleRoute, type ZirmaModule } from "@zirma/module-kit";
import type { Access } from "./access.ts";
import { sniff } from "./files.ts";
import type { Home } from "./home.ts";
import { startJob } from "./module-host.ts";
import { HttpError, readBytes, readJson, send } from "./wire.ts";

export interface ModuleRoutes {
  /** Who may use an address of a module's; null when it is none of theirs. */
  accessFor(method: string, path: string): Access | null;
  /** Answers the request if the address is a module's. False: it is not, and nothing was sent. */
  answer(home: Pick<Home, "world" | "modules" | "log" | "changed" | "kick" | "web">, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
}

const takes = (route: ModuleRoute, method: string) => route.method === method || (route.method === "GET" && method === "HEAD");

/** `taken`: whether an address is already one of the home node's own (access.ts). A module that claims one of
 * those, or another module's, is a mistake in the module, and the home node does not start with it. */
export function moduleRoutes(modules: readonly ZirmaModule[], taken: (method: string, path: string) => boolean): ModuleRoutes {
  const routes: Array<{ module: string; route: ModuleRoute }> = [];
  for (const module of modules) {
    for (const route of module.routes ?? []) {
      const what = `Module ${module.id}: route ${route.method} ${route.path}`;
      if (!/^\/api\/[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)+$/.test(route.path)) throw new Error(`${what} is not an address under /api/<name>/`);
      if (taken(route.method, route.path)) throw new Error(`${what} is one of the home node's own addresses`);
      const other = routes.find((one) => one.route.path === route.path && one.route.method === route.method);
      if (other) throw new Error(`${what} is already module ${other.module}'s`);
      routes.push({ module: module.id, route });
    }
  }
  const at = (path: string) => routes.filter((one) => one.route.path === path);

  return {
    accessFor(method, path) {
      const here = at(path);
      // An address that exists is refused by method (405) after access, as the home node's own are.
      return (here.find((one) => takes(one.route, method)) ?? here[0])?.route.access ?? null;
    },
    async answer(home, req, res, url) {
      const here = at(url.pathname);
      if (!here.length) return false;
      const method = req.method ?? "GET";
      const found = here.find((one) => takes(one.route, method));
      if (!found) throw new HttpError(405, `${[...new Set(here.map((one) => one.route.method))].join(" or ")} only`);
      const { module, route } = found;
      let body: unknown;
      if (route.body && "json" in route.body) {
        body = checkedAgainst(route.body.json, await readJson<unknown>(req, route.body.maxBytes), "body");
      } else if (route.body) {
        const { max, tooBig, code } = route.body.bytes;
        body = await readBytes(req, max, () => new HttpError(413, tooBig, code));
      }
      const answer = await route.handle({
        world: home.world, query: url.searchParams, body, sniff, log: home.log,
        changed: () => home.changed(module),
        startJob: (job, run) => startJob(home, module, job, run),
        web: { on: home.web.config().on },
      });
      if ("json" in answer) send(res, answer.status, answer.json);
      else {
        res.writeHead(answer.status, answer.headers);
        res.end(method === "HEAD" ? undefined : answer.bytes);
      }
      return true;
    },
  };
}
