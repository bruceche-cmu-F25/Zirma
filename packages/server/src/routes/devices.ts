/** Other devices: pairing one, what it may do, its push notifications and its browser's lock; and on this machine,
 * remote access and the list of devices. */
import { DEVICE_KINDS, DEVICE_SCOPES, requestDevAccess, userLocale, type Device, type DeviceKind, type DeviceScope, type Locale } from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { PairRequest, PushInfo, PushResult, RemoteResponse } from "@zirma/protocol";
import { COOKIE_MAX_AGE, cookieToken } from "../cookies.ts";
import type { PushService } from "../push.ts";
import { DEVICE_COOKIE } from "../remote.ts";
import { WEB_SESSION_COOKIE } from "../web-lock.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, need, route, type RouteContext } from "./table.ts";

const guessKind = (kind: unknown): DeviceKind => (DEVICE_KINDS as readonly unknown[]).includes(kind) ? kind as DeviceKind : "browser";

/** The device list, with which devices get push notifications. */
function withPush<T extends RemoteResponse>(response: T, push: PushService | undefined): T {
  if (!push) return response;
  if (response.local) return { ...response, devices: response.devices.map((device) => ({ ...device, push: push.subscribed(device.id) })) };
  return { ...response, device: { ...response.device, push: push.subscribed(response.device.id) } };
}

/** The paired device that asks: an address only another device has (this machine is not paired, it is the home). */
function deviceOf({ peer }: RouteContext<unknown>): Device {
  if (peer.local) throw new HttpError(404, "Not found");
  return peer.device!;
}

/** Push notifications for the device asking (only other devices: this machine shows its own). */
function pushFor(context: RouteContext<unknown>): { push: PushService; device: Device } {
  need(context.options.remote);
  if (context.peer.local) throw new HttpError(400, "This machine shows notifications itself");
  return { push: need(context.options.push), device: context.peer.device! };
}
const pushInfo = async (push: PushService, device: Device): Promise<PushInfo> => ({ publicKey: await push.publicKey(), subscribed: push.subscribed(device.id) });

/** What this machine is told about remote access after a change to it. */
const described = async ({ options }: RouteContext<unknown>) => json(200, withPush(await need(options.remote).describe(), options.push) satisfies RemoteResponse);

const NOTIFICATIONS_WORK: Record<Locale, string> = { zh: "推送通知能用了。", en: "Notifications work." };
const enabled = Type.Boolean();

export const DEVICE_ROUTES = [
  route<PairRequest>({
    method: "POST", path: "/api/pair", access: "device", unpaired: true, body: { json: Type.Object({ code: Type.String(), name: Type.String(), kind: Type.Optional(Type.Unknown()) }) },
    handle({ options, peer, body, res }) {
      const remote = need(options.remote);
      if (peer.local) throw new HttpError(400, "This machine needs no pairing");
      const { device, token } = remote.pair({ code: body.code, name: body.name, kind: guessKind(body.kind), via: peer.login });
      res.setHeader("Set-Cookie", `${DEVICE_COOKIE}=${token}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Strict`);
      return json(200, { device });
    },
  }),

  // A device asks about itself; this machine is answered with the whole of remote access.
  route({
    method: "GET", path: "/api/remote", access: "device",
    async handle(context) {
      const { options, peer } = context;
      const remote = need(options.remote);
      if (peer.local) return json(200, withPush(await remote.describe(), options.push) satisfies RemoteResponse);
      return json(200, withPush({ local: false, device: deviceOf(context) } satisfies RemoteResponse, options.push));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/device/request-dev", access: "device", body: { json: ANY_OBJECT },
    handle(context) {
      need(context.options.remote);
      if (Object.keys(context.body).length) throw new HttpError(400, "Send an empty object to request access for this device");
      const device = requestDevAccess(context.home.world, deviceOf(context).id);
      return json(200, withPush({ local: false, device } satisfies RemoteResponse, context.options.push));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/device/forget", access: "device", body: { json: ANY_OBJECT },
    handle(context) {
      const remote = need(context.options.remote);
      remote.revoke(deviceOf(context).id);
      context.res.setHeader("Set-Cookie", `${DEVICE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
      return json(200, {});
    },
  }),

  // A browser's own lock (web-lock.ts): reachable while it is closed, since this is how it is opened.
  route({
    method: "GET", path: "/api/device/web-lock", access: "device", whileLocked: true,
    handle(context) {
      if (context.peer.local) return json(200, { enabled: false, locked: false, expiresAt: null });
      return json(200, need(context.options.remote).webLock.status(deviceOf(context).id, cookieToken(context.req, WEB_SESSION_COOKIE)));
    },
  }),
  route<{ password?: unknown }>({
    method: "POST", path: "/api/device/unlock", access: "device", whileLocked: true, body: { json: ANY_OBJECT, maxBytes: 2048 },
    async handle(context) {
      const lock = need(context.options.remote).webLock;
      const id = deviceOf(context).id;
      const fresh = await lock.unlock(id, context.body.password);
      if (fresh) context.res.setHeader("Set-Cookie", `${WEB_SESSION_COOKIE}=${fresh}; Path=/; HttpOnly; Secure; SameSite=Strict`);
      return json(200, lock.status(id, fresh ?? ""));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/device/activity", access: "device", whileLocked: true, body: { json: ANY_OBJECT, maxBytes: 256 },
    handle: (context) => json(200, need(context.options.remote).webLock.activity(deviceOf(context).id, cookieToken(context.req, WEB_SESSION_COOKIE))),
  }),

  // Push notifications.
  route({
    method: "GET", path: "/api/push", access: "device",
    async handle(context) { const { push, device } = pushFor(context); return json(200, await pushInfo(push, device)); },
  }),
  route<{ subscription?: unknown }>({
    method: "POST", path: "/api/push/subscribe", access: "device", body: { json: ANY_OBJECT },
    async handle(context) {
      const { push, device } = pushFor(context);
      push.subscribe(device.id, context.body.subscription);
      return json(200, await pushInfo(push, device));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/push/unsubscribe", access: "device", body: { json: ANY_OBJECT },
    async handle(context) {
      const { push, device } = pushFor(context);
      push.unsubscribe(device.id);
      return json(200, await pushInfo(push, device));
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/push/test", access: "device", body: { json: ANY_OBJECT },
    async handle(context) {
      const { push, device } = pushFor(context);
      if (!push.subscribed(device.id)) throw new HttpError(409, "Turn notifications on first");
      const words = NOTIFICATIONS_WORK[userLocale(context.home.world)];
      return json(200, await push.sendTo({ title: "Zirma", body: words, url: "/", tag: "test" }, [device.id]) satisfies PushResult);
    },
  }),

  // Remote access and the devices: only this machine.
  route<{ enabled: boolean }>({
    method: "POST", path: "/api/remote", access: "local", body: { json: Type.Object({ enabled }) },
    async handle({ options, body }) {
      return json(200, withPush(await need(options.remote).setEnabled(body.enabled), options.push) satisfies RemoteResponse);
    },
  }),
  route<{ enabled: boolean; password?: unknown }>({
    method: "POST", path: "/api/remote/web-lock", access: "local", body: { json: Type.Object({ enabled, password: Type.Optional(Type.Unknown()) }), maxBytes: 2048 },
    async handle(context) {
      await need(context.options.remote).webLock.configure(context.body.enabled, context.body.password);
      return described(context);
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/remote/pairing", access: "local", body: { json: ANY_OBJECT },
    async handle({ options }) {
      const remote = need(options.remote);
      await remote.describe();
      return json(200, remote.newPairing());
    },
  }),
  route<{ scope: DeviceScope; enabled: boolean; onlyIfRequested?: boolean }>({
    method: "POST", path: "/api/devices/:id/scope", access: "local",
    body: { json: Type.Object({ scope: Type.Union(DEVICE_SCOPES.map((scope) => Type.Literal(scope))), enabled, onlyIfRequested: Type.Optional(Type.Boolean()) }) },
    handle(context) {
      need(context.options.remote).setScope(context.params.id, context.body.scope, context.body.enabled, context.body.onlyIfRequested);
      return described(context);
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/devices/:id/revoke", access: "local", body: { json: ANY_OBJECT },
    handle(context) {
      need(context.options.remote).revoke(context.params.id);
      return described(context);
    },
  }),
];
