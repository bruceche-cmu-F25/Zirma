/** Every address of the home node's own, in one table (table.ts). The modules' addresses join them when a home node
 * is opened (module-routes.ts), so a device reaches both through the same dispatcher and the same access check. */
import { CONNECTION_ROUTES } from "./connections.ts";
import { CONVERSATION_ROUTES } from "./conversations.ts";
import { DEVICE_ROUTES } from "./devices.ts";
import { FILE_ROUTES } from "./files.ts";
import { MODULE_ROUTES } from "./modules.ts";
import { RUN_ROUTES } from "./runs.ts";
import { SESSION_ROUTES } from "./sessions.ts";
import { SKILL_ROUTES } from "./skills.ts";
import { routeTable, type Route } from "./table.ts";
import { USER_ROUTES } from "./user.ts";
import { VOICE_ROUTES } from "./voice.ts";
import { WEB_ROUTES } from "./web.ts";
import { WORLD_ROUTES } from "./world.ts";

export const NODE_ROUTES: readonly Route[] = [
  ...WORLD_ROUTES, ...RUN_ROUTES, ...FILE_ROUTES, ...CONVERSATION_ROUTES, ...SESSION_ROUTES, ...MODULE_ROUTES, ...USER_ROUTES,
  ...DEVICE_ROUTES, ...VOICE_ROUTES, ...CONNECTION_ROUTES, ...SKILL_ROUTES, ...WEB_ROUTES,
];

/** The home node's own addresses, without any module's: what a module may not claim. */
export const NODE_TABLE = routeTable(NODE_ROUTES);

export { routeTable, serveRoute, type Peer, type Route, type RouteContext, type RouteTable } from "./table.ts";
