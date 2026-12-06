/** The client protocol over HTTP (see @zirma/protocol), plus the UI's files.
 *
 * Two listeners, both on loopback:
 * - the local port, for this machine (the Mac app, a browser here): it accepts requests only for a loopback Host
 *   (DNS-rebinding defence) and, when a browser sends an Origin, only from itself; everything is allowed.
 * - the ingress port (remote.ts), which only Tailscale Serve forwards to: every request is another device's and,
 *   apart from the UI's files and pairing, needs a paired device's token. Devices cannot touch credentials,
 *   remote access or other devices; those stay on this machine.
 *
 * The addresses themselves are not written out here: they are one table (routes/), the home node's own and the
 * modules'. This file takes a request to its route, after what holds for every address: who is asking, whether a
 * locked browser may come this far, and whether the asker may use the address (access.ts).
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, sep } from "node:path";
import { deviceForToken } from "@zirma/core";
import type { McpConnectors, ModelAccounts, Skills } from "@zirma/engine-pi";
import { checkAccess, NEEDS_DEV } from "./access.ts";
import { COOKIE_MAX_AGE, cookieToken, cookieValue, legacyCookie, setCookie } from "./cookies.ts";
import type { GoogleConnections } from "./google.ts";
import type { Home } from "./home.ts";
import type { PushService } from "./push.ts";
import { DEVICE_COOKIE, LEGACY_DEVICE_COOKIES, type RemoteAccess } from "./remote.ts";
import { serveRoute, type Peer } from "./routes/index.ts";
import { mayDev } from "./routes/world.ts";
import type { Speaker } from "./speak.ts";
import type { Transcriber } from "./voice.ts";
import { WEB_SESSION_COOKIE } from "./web-lock.ts";
import { encodingFor, HttpError, overTheWire, pack, send, statusOf, type Encoding } from "./wire.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

function hostAllowed(req: IncomingMessage, port: number): boolean {
  const host = req.headers.host ?? "";
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(host);
  return !!match && LOOPBACK_HOSTS.has(match[1].toLowerCase()) && Number(match[2] ?? 80) === port;
}

/** The ingress takes this machine's tailnet name (through Serve, which keeps the Host) or its own loopback port. */
function ingressHostAllowed(req: IncomingMessage, port: number, dnsName: string | null): boolean {
  const host = (req.headers.host ?? "").toLowerCase();
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(host);
  if (!match) return false;
  if (dnsName && match[1] === dnsName.toLowerCase()) return true;
  return LOOPBACK_HOSTS.has(match[1]) && Number(match[2] ?? 80) === port;
}

function originAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** The interface's files as other devices get them: packed once, kept while the file stays as it is. */
const PACKED_TYPES = new Set([".html", ".js", ".mjs", ".css", ".svg", ".json", ".webmanifest"]);
const packed = new Map<string, Promise<Buffer>>();
function packedFile(file: string, stat: { mtimeMs: number; size: number }, encoding: Encoding): Promise<Buffer> {
  const key = `${encoding}:${file}:${stat.mtimeMs}:${stat.size}`;
  let bytes = packed.get(key);
  if (!bytes) {
    // A rebuilt interface has new names for its files: the old ones' copies go with the next that is packed.
    if (packed.size >= 64) packed.clear();
    bytes = readFile(file).then((plain) => pack(plain, encoding, "thorough"));
    packed.set(key, bytes);
    bytes.catch(() => packed.delete(key));
  }
  return bytes;
}

/** The interface's Content-Security-Policy: everything from the home node itself, and frames from the sites the
 * modules name (ZirmaModule.frames: a video's player in a note), each a plain `https://host`. */
export function interfacePolicy(frames: readonly string[] = []): string {
  const sites = [...new Set(frames.filter((site) => /^https:\/\/[a-z0-9.-]+$/.test(site)))];
  return `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self';${sites.length ? ` frame-src 'self' ${sites.join(" ")};` : ""} frame-ancestors 'none'`;
}

function serveFile(res: ServerResponse, uiDir: string, pathname: string, policy: string): void {
  if (!existsSync(join(uiDir, "index.html"))) {
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("The interface is not built yet. Run: npm run build:ui\n");
    return;
  }
  const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  let file = join(uiDir, relative);
  if (!file.startsWith(uiDir + sep) && file !== uiDir) file = join(uiDir, "index.html");
  if (!existsSync(file) || !statSync(file).isFile()) file = join(uiDir, "index.html");
  const hashed = file.includes(`${sep}assets${sep}`);
  const headers = {
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": policy,
  };
  const plain = () => { if (res.headersSent) return; res.writeHead(200, headers); createReadStream(file).pipe(res); };
  const stat = statSync(file);
  const encoding = PACKED_TYPES.has(extname(file)) && stat.size >= 1024 ? encodingFor(res) : null;
  if (!encoding) return plain();
  packedFile(file, stat, encoding).then((bytes) => {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(200, { ...headers, "Content-Encoding": encoding, "Content-Length": bytes.byteLength });
    res.end(bytes);
  }, plain);
}

export interface ServeOptions {
  port: number;
  host?: string;
  uiDir: string;
  log?: (message: string) => void;
  /** Connected Google accounts (`/api/connections`); left out, those routes are 404. */
  google?: GoogleConnections;
  /** Model providers and signing in to them (`/api/connections/models`); left out, those routes are 404. */
  models?: ModelAccounts;
  /** Connectors, the MCP servers runs can use (`/api/connections/mcp`); left out, those routes are 404. */
  mcp?: McpConnectors;
  /** Zirma's skills (Settings → Skills); only on this machine. */
  skills?: Skills;
  /** Remote access and devices (`/api/remote`, `/api/devices`, `/api/pair`); left out, those routes are 404. */
  remote?: RemoteAccess;
  /** Push notifications to paired devices (`/api/push`). */
  push?: PushService;
  /** Speech to text (`/api/voice/*`); left out, those routes are 404. */
  voice?: Transcriber;
  /** Text to speech (`/api/voice/speak`, `/api/voice/model`); left out, those are 404 and nothing is spoken. */
  speaker?: Speaker;
}

/** Takes a request to its route (routes/), after what holds for every address. */
function dispatch(home: Home, options: ServeOptions, peer: Peer, req: IncomingMessage, res: ServerResponse, url: URL): void {
  const path = url.pathname;
  const method = req.method ?? "GET";
  const answer = async () => {
    const found = home.routes.match(method, path);
    const match = found && "route" in found ? found : null;
    if (!peer.local && !match?.route.unpaired) {
      if (!peer.device) throw new HttpError(401, "This device is not paired with Zirma yet", "unpaired");
      // A browser whose lock is closed reaches only the lock's own addresses (web-lock.ts).
      if (!match?.route.whileLocked && options.remote!.webLock.status(peer.device.id, cookieToken(req, WEB_SESSION_COOKIE)).locked) {
        throw new HttpError(423, "Unlock this browser to use Zirma.", "web_locked");
      }
    }
    // Who may use which address is decided here, once, for every address, from the table (access.ts).
    const dev = mayDev(peer);
    checkAccess({ local: peer.local, dev }, method, path, home.routes.accessFor);
    if (!match) throw new HttpError(405, `${found && "allowed" in found ? found.allowed.join(" or ") : method} only`);
    const needDev = (session: boolean) => { if (session && !dev) throw new HttpError(403, NEEDS_DEV, "needs_dev"); };
    await serveRoute(match, { home, options, peer, query: url.searchParams, req, res, dev, needDev });
  };
  answer().catch((error: unknown) => {
    const { status, body } = statusOf(error);
    if (status >= 500) options.log?.(`${req.method} ${path} failed: ${error instanceof Error ? error.stack : String(error)}`);
    if (!res.headersSent) send(res, status, body);
    else res.end();
  });
}

function serveUi(home: Home, options: ServeOptions, req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if ((req.method !== "GET" && req.method !== "HEAD") || url.pathname.startsWith("/api/")) return false;
  try { serveFile(res, options.uiDir, url.pathname, interfacePolicy(home.modules.flatMap((module) => module.frames ?? []))); } catch { send(res, 400, { error: "Bad path" }); }
  return true;
}

/** This machine's listener. `port: 0` picks a free port; the Host check then uses the one actually bound. */
export function createHttpServer(home: Home, options: ServeOptions): Server {
  const server: Server = createServer((req, res) => {
    const port = options.port || (server.address() as AddressInfo | null)?.port || 0;
    if (!hostAllowed(req, port) || !originAllowed(req)) return send(res, 403, { error: "Forbidden host or origin" });
    const url = new URL(req.url ?? "/", "http://localhost");
    if (serveUi(home, options, req, res, url)) return;
    dispatch(home, options, { local: true }, req, res, url);
  });
  return server;
}

/** The listener Tailscale Serve forwards other devices to (bind it to loopback). Nothing here counts as local. */
export function createIngressServer(home: Home, options: ServeOptions & { remote: RemoteAccess }): Server {
  const server: Server = createServer((req, res) => {
    overTheWire(res);
    const port = (server.address() as AddressInfo | null)?.port || 0;
    if (!ingressHostAllowed(req, port, options.remote.dnsName) || !originAllowed(req)) return send(res, 403, { error: "Forbidden host or origin" });
    // Serve sets this for tailnet users (and drops any the device sent). Another account's device is refused outright.
    const header = req.headers["tailscale-user-login"];
    const login = typeof header === "string" && header ? header : null;
    if (login && options.remote.owner && login !== options.remote.owner) return send(res, 403, { error: "This Zirma belongs to another Tailscale account", code: "other_account" });
    const url = new URL(req.url ?? "/", "http://localhost");
    if (serveUi(home, options, req, res, url)) return;
    const device = deviceForToken(home.world, cookieToken(req, DEVICE_COOKIE));
    // A device paired before the rename gets its token back under the new name, and the old cookie is cleared.
    if (device && !cookieValue(req, DEVICE_COOKIE)) {
      const token = legacyCookie(req, DEVICE_COOKIE)?.value ?? "";
      res.appendHeader("Set-Cookie", [
        setCookie(DEVICE_COOKIE, token, COOKIE_MAX_AGE),
        ...LEGACY_DEVICE_COOKIES.map((name) => setCookie(name, "", 0)),
      ]);
    }
    dispatch(home, options, { local: false, device, login }, req, res, url);
  });
  return server;
}
