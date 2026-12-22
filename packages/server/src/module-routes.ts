/** The addresses modules answer themselves (module-kit `ModuleRoute`; docs/design/module-host.md §5), put into the
 * home node's one table of routes (routes/table.ts) beside its own. Who may reach one, how much body it may send and
 * whether that body is what the route asked for are settled by the dispatcher, before the module's code runs, as for
 * every other address. Nothing in this file knows a module by name.
 */
import { answered, type ModuleRoute, type ZirmaModule } from "@zirma/module-kit";
import { sniff } from "./files.ts";
import { startJob } from "./module-host.ts";
import type { Route } from "./routes/table.ts";

/** A module's route as a route of the table: handed what a module may use (module-kit `RouteRequest`), not the home
 * node itself. */
function asRoute(module: string, one: ModuleRoute): Route {
  return {
    method: one.method, path: one.path, access: one.access, body: one.body,
    handle: async ({ home, query, body }) => {
      const answer = await one.handle({
        world: home.world, query, body, sniff, log: home.log,
        changed: () => home.changed(module),
        startJob: (job, run) => startJob(home, module, job, run),
        web: { on: home.web.config().on },
      });
      // A refusal is thrown, never answered (module-kit `answered`).
      if ("json" in answer) answered(`${one.method} ${one.path}`, answer.json);
      return answer;
    },
  };
}

/** The modules' routes. `taken`: whether an address is already one of the home node's own. A module that claims one
 * of those, or another module's, or an address not under /api/<name>/, is a mistake in the module, and the home node
 * does not start with it. */
export function moduleRoutes(modules: readonly ZirmaModule[], taken: (method: string, path: string) => boolean): Route[] {
  const claimed: Array<{ module: string; route: ModuleRoute }> = [];
  for (const module of modules) {
    for (const route of module.routes ?? []) {
      const what = `Module ${module.id}: route ${route.method} ${route.path}`;
      if (!/^\/api\/[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)+$/.test(route.path)) throw new Error(`${what} is not an address under /api/<name>/`);
      if (taken(route.method, route.path)) throw new Error(`${what} is one of the home node's own addresses`);
      const other = claimed.find((one) => one.route.path === route.path && one.route.method === route.method);
      if (other) throw new Error(`${what} is already module ${other.module}'s`);
      claimed.push({ module: module.id, route });
    }
  }
  return claimed.map(({ module, route }) => asRoute(module, route));
}
