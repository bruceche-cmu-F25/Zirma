/** `/api/web/*`: Settings → Web (docs/design/web.md §4, §6). Only this machine: these hold keys. */
import type { WebResponse, WebService, WebTestResponse } from "@zirma/protocol";
import { WebSettingsError, type WebAccess } from "../web/access.ts";
import { CONNECTOR_ID } from "../web/connectors.ts";
import { SearchError } from "../web/providers/index.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, route, type RouteContext } from "./table.ts";

/** What Settings shows: the switch, every service Zirma knows with whether it is used and has a key, the sites, and
 * the record. Keys themselves never leave the home node. */
export async function describeWeb(web: WebAccess): Promise<WebResponse> {
  const config = web.config();
  const today = web.today();
  const one = async (service: { id: string; title: string; zhTitle?: string; about: { zh: string; en: string }; needs: WebService["needs"]; keyPage?: string; modelProvider?: string }, connector = false): Promise<WebService> => ({
    id: service.id, title: service.title, ...(service.zhTitle ? { zhTitle: service.zhTitle } : {}), about: service.about, needs: service.needs,
    ...(service.keyPage ? { keyPage: service.keyPage } : {}),
    ...(service.modelProvider ? { modelProvider: service.modelProvider } : {}),
    // One that searches with a model's key has one when Models does; the key itself stays on the home node. One that
    // could not be read (a locked keychain) says so, not "no key yet".
    ...(connector ? { hasKey: false } : await web.keyState(service).then(({ has, unreadable }) => ({ hasKey: has, ...(unreadable ? { keyUnreadable: true as const } : {}) }))),
    ...(config.addresses[service.id] ? { address: config.addresses[service.id] } : {}),
    today: today[service.id] ?? 0,
    ...(web.limitedToday(service.id) || web.overDailyLimit(service) ? { limited: true } : {}),
    ...(connector ? { connector: true } : {}),
  });
  const own = await Promise.all(web.providers.map((provider) => one(provider)));
  const connected = await Promise.all((await web.connectorProviders(false)).map((provider) => one(provider, true)));
  // A connector's tool in the list whose server is away still shows, so it can be taken out.
  const away = config.search.filter((id) => CONNECTOR_ID.test(id) && !connected.some((service) => service.id === id)).map((id): WebService => {
    const [, server, tool] = CONNECTOR_ID.exec(id)!;
    return { id, title: `${server} · ${tool}`, about: { zh: "连接器现在连不上", en: "The connector cannot be reached now" }, needs: "nothing", hasKey: false, today: today[id] ?? 0, connector: true };
  });
  const readers = await Promise.all(web.readers.map((reader) => one(reader)));
  return { on: config.on, search: config.search, services: [...own, ...connected, ...away], read: config.read, readers, sites: config.sites, records: web.records() };
}

const bad = (error: unknown): never => {
  if (error instanceof WebSettingsError) throw new HttpError(400, error.message, "web_invalid");
  throw error;
};

type Sent = RouteContext<Record<string, unknown>>;
const sent = { json: ANY_OBJECT };
/** A change to the settings, answered with all of them as they are now. */
const changed = async (context: Sent, change: () => unknown) => {
  try { await change(); } catch (error) { bad(error); }
  return json(200, await describeWeb(context.home.web));
};

export const WEB_ROUTES = [
  route({ method: "GET", path: "/api/web", access: "local", handle: async ({ home }) => json(200, await describeWeb(home.web)) }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web", access: "local", body: sent,
    handle: (context) => changed(context, () => context.home.web.update({
      ...(context.body.on !== undefined ? { on: context.body.on as boolean } : {}),
      ...(context.body.search !== undefined ? { search: context.body.search as string[] } : {}),
      ...(context.body.read !== undefined ? { read: context.body.read as string[] } : {}),
      ...(context.body.sites !== undefined ? { sites: context.body.sites as string[] } : {}),
    })),
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web/keys/:service([a-z0-9-]{1,40})", access: "local", body: sent,
    handle: (context) => changed(context, () => context.home.web.setKey(context.params.service, String(context.body.key ?? ""))),
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web/keys/:service([a-z0-9-]{1,40})/remove", access: "local", body: sent,
    handle: (context) => changed(context, () => context.home.web.deleteKey(context.params.service)),
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web/address/:service([a-z0-9-]{1,40})", access: "local", body: sent,
    handle: (context) => changed(context, () => context.home.web.setAddress(context.params.service, String(context.body.address ?? ""))),
  }),
  // A connector's tool is `mcp:<server>:<tool>`, sent encoded.
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web/test/:service([^/]{1,240})", access: "local", body: sent,
    async handle(context) {
      let tried: string;
      try { tried = decodeURIComponent(context.params.service); } catch { throw new HttpError(404, "No such service"); }
      const query = String(context.body.query ?? "").trim().slice(0, 200);
      if (!query) throw new HttpError(400, "query is required", "web_invalid");
      if (!/^[a-z0-9-]{1,40}$/.test(tried) && !CONNECTOR_ID.test(tried)) throw new HttpError(404, "No such service");
      try {
        return json(200, await context.home.web.test(tried, query) satisfies WebTestResponse);
      } catch (error) {
        // A refused key or a used-up quota is the service's answer, not the home node failing.
        if (error instanceof SearchError) throw new HttpError(error.code === "refused" ? 400 : error.code === "limit" ? 429 : 502, error.message, `web_${error.code}`);
        return bad(error);
      }
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/web/records/clear", access: "local", body: sent,
    handle: (context) => changed(context, () => context.home.web.clearRecords()),
  }),
];
