/** The cookies a device holds: its pairing token and its browser session. Renamed with the product (Alfred →
 * Isocline → Zirma); the old names are still read, newest first, when the new one is not there. */
import type { IncomingMessage } from "node:http";
import { DEVICE_COOKIE, LEGACY_DEVICE_COOKIES } from "./remote.ts";
import { LEGACY_WEB_SESSION_COOKIES, WEB_SESSION_COOKIE } from "./web-lock.ts";

/** A year and a bit; revoking on the Mac ends it sooner. */
export const COOKIE_MAX_AGE = 400 * 24 * 3600;

/** A cookie as this node sets every one: the whole site, never to scripts, only over HTTPS, never from another site.
 * `maxAge` in seconds; 0 clears it; none keeps it for the browser session. */
export function setCookie(name: string, value: string, maxAge?: number): string {
  return `${name}=${value}; Path=/;${maxAge === undefined ? "" : ` Max-Age=${maxAge};`} HttpOnly; Secure; SameSite=Strict`;
}

const LEGACY_COOKIES: Record<string, string[]> = { [DEVICE_COOKIE]: LEGACY_DEVICE_COOKIES, [WEB_SESSION_COOKIE]: LEGACY_WEB_SESSION_COOKIES };

export function cookieValue(req: IncomingMessage, cookie: string): string {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === cookie) return value.join("=");
  }
  return "";
}

export function cookieToken(req: IncomingMessage, cookie: string): string {
  return cookieValue(req, cookie) || legacyCookie(req, cookie)?.value || "";
}

/** The newest old name of a renamed cookie this request still carries, with its value. */
export function legacyCookie(req: IncomingMessage, cookie: string): { name: string; value: string } | null {
  for (const name of LEGACY_COOKIES[cookie] ?? []) {
    const value = cookieValue(req, name);
    if (value) return { name, value };
  }
  return null;
}

