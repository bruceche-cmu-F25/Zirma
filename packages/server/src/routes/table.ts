/** The home node's addresses, as one table (docs/design/module-host.md §5).
 *
 * Every address a device can use is a route here, the home node's own and the modules' alike. A route says its method
 * and address, who may use it, and the body it takes; the dispatcher (http.ts) settles all of that before the route's
 * code runs: whether the asker is a paired device, whether a locked browser may come this far, its access level, the
 * body read within its limit and checked against its schema. The route's code is then only what the address does.
 *
 * Who may reach an address is read from this table and nowhere else (access.ts asks it), so an address cannot be
 * reachable without a level: it does not exist until it is a route, and a route cannot be written without one.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Device } from "@zirma/core";
import { checkedAgainst, Type, type ModuleRoute, type RouteAnswer, type TSchema } from "@zirma/module-kit";
import type { Access } from "../access.ts";
import type { Home } from "../home.ts";
import type { ServeOptions } from "../http.ts";
import { HttpError, readBytes, readJson, send, sendFile } from "../wire.ts";

/** Who is asking: this machine, or another device (paired or not) that came through Tailscale Serve. */
export type Peer = { local: true } | { local: false; device: Device | null; login: string | null };

/** What a route is handed. */
export interface RouteContext<B = unknown> {
  home: Home;
  options: ServeOptions;
  peer: Peer;
  /** The address's `:name` parts. */
  params: Readonly<Record<string, string>>;
  query: URLSearchParams;
  /** The body as the route asked for it (`body`), already read and checked; undefined for a route that takes none. */
  body: B;
  req: IncomingMessage;
  res: ServerResponse;
  /** The asker may go into development sessions: this machine, or a device the user let in. */
  dev: boolean;
  /** For an address that is a development session's only some of the time (a run, a file, a conversation): refuses
   * unless the asker may go into development sessions, when `session` is true. */
  needDev(session: boolean): void;
}

/** What a route answers: JSON, or bytes with their headers; or that it answers on `res` itself, over time (an event
 * stream, a file read as it is sent). */
export type Answer = RouteAnswer | { streaming: true };
export const STREAMING: Answer = { streaming: true };

export interface Route<B = unknown> {
  /** GET also answers HEAD. */
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** The whole address. `:name` is one part made of letters, digits, `_` and `-` (up to 64); `:name(regex)` is one part
   * that matches the regex. */
  path: string;
  access: Access;
  /** A JSON object checked against a schema, within `maxBytes` (64 KB unless said); or the bytes as they are. */
  body?: ModuleRoute["body"];
  /** A device that is not paired yet may use it (pairing itself). */
  unpaired?: true;
  /** A browser whose web lock is closed may still use it (the lock's own addresses). */
  whileLocked?: true;
  handle(context: RouteContext<B>): Answer | Promise<Answer>;
}

/** Keeps a route's body type while writing the table. */
export const route = <B = undefined>(definition: Route<B>): Route => definition as unknown as Route;

/** Any JSON object: for an address whose fields are checked by what it calls (a harness command, an operation), or
 * that takes none but must still be sent as JSON. */
export const ANY_OBJECT = Type.Record(Type.String(), Type.Unknown());

const json = (status: number, value: unknown): Answer => ({ status, json: value });
export { json };

/** Throws 404 when a service the address needs is not on this home node. */
export function need<T>(service: T | undefined | null): T {
  if (!service) throw new HttpError(404, "Not found");
  return service;
}

// ---- the table ----------------------------------------------------------------------------------------------------

interface Compiled { route: Route; pattern: RegExp; names: string[]; literals: number }

/** An address's parts, split at each `/` that is not inside a `:name(regex)`'s regex (`[^/]` is one part). */
function partsOf(path: string): string[] {
  const parts: string[] = [];
  let depth = 0, current = "";
  for (const char of path.slice(1)) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "/" && depth === 0) { parts.push(current); current = ""; } else current += char;
  }
  return [...parts, current];
}

/** Compiles an address. Throws for one that is not under /api/. */
function compile(route: Route): Compiled {
  if (!route.path.startsWith("/api/") && route.path !== "/api") throw new Error(`Route ${route.method} ${route.path} is not under /api/`);
  const names: string[] = [];
  let literals = 0;
  const parts = partsOf(route.path).map((part) => {
    const param = /^:([a-zA-Z]+)(?:\((.+)\))?$/.exec(part);
    if (!param) { literals++; return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    names.push(param[1]);
    return `(${param[2] ?? "[A-Za-z0-9_-]{1,64}"})`;
  });
  return { route, pattern: new RegExp(`^/${parts.join("/")}$`), names, literals };
}

const takes = (route: Route, method: string) => route.method === method || (route.method === "GET" && method === "HEAD");

export interface Match { route: Route; params: Record<string, string> }

export interface RouteTable {
  readonly routes: readonly Route[];
  /** The route for this request; `{ allowed }` when the address exists for other methods only; null for none. */
  match(method: string, path: string): Match | { allowed: string[] } | null;
  /** Who may use an address: the route's level; `local` for a method no route at that address takes (only this
   * machine is told which methods there are: the 405 is said after access); null when there is no such address. */
  accessFor(method: string, path: string): Access | null;
}

export function routeTable(routes: readonly Route[]): RouteTable {
  const compiled = routes.map(compile);
  for (const [index, one] of compiled.entries()) {
    const twin = compiled.findIndex((other) => other.route.method === one.route.method && other.route.path === one.route.path);
    if (twin !== index) throw new Error(`Route ${one.route.method} ${one.route.path} is in the table twice`);
  }
  /** The routes whose address matches, the most literal first (`/api/conversations/archived` over `/api/conversations/:id`). */
  const at = (path: string) => compiled
    .map((one) => ({ one, found: one.pattern.exec(path) }))
    .filter((hit): hit is { one: Compiled; found: RegExpExecArray } => hit.found !== null)
    .sort((a, b) => b.one.literals - a.one.literals);
  return {
    routes,
    match(method, path) {
      const here = at(path);
      if (!here.length) return null;
      const hit = here.find(({ one }) => takes(one.route, method));
      if (!hit) return { allowed: [...new Set(here.map(({ one }) => one.route.method))] };
      return { route: hit.one.route, params: Object.fromEntries(hit.one.names.map((name, index) => [name, hit.found[index + 1]])) };
    },
    accessFor(method, path) {
      const here = at(path);
      const hit = here.find(({ one }) => takes(one.route, method));
      if (hit) return hit.one.route.access;
      return here.length ? "local" : null;
    },
  };
}

// ---- serving one ----------------------------------------------------------------------------------------------------

/** Reads the body the route asked for. Nothing for a route that takes none. */
async function bodyOf(route: Route, req: IncomingMessage): Promise<unknown> {
  if (!route.body) return undefined;
  if ("json" in route.body) return checkedAgainst(route.body.json as TSchema, await readJson<unknown>(req, route.body.maxBytes), "body");
  const { max, tooBig, code } = route.body.bytes;
  return readBytes(req, max, () => new HttpError(413, tooBig, code));
}

/** Runs a matched route and sends its answer. */
export async function serveRoute(match: Match, context: Omit<RouteContext, "params" | "body">): Promise<void> {
  const body = await bodyOf(match.route, context.req);
  const answer = await match.route.handle({ ...context, params: match.params, body });
  if ("streaming" in answer) return;
  const { res, req } = context;
  if ("json" in answer) { send(res, answer.status, answer.json); return; }
  if ("file" in answer) { sendFile(req, res, answer.file, answer.headers); return; }
  res.writeHead(answer.status, answer.headers);
  res.end(req.method === "HEAD" ? undefined : answer.bytes);
}
