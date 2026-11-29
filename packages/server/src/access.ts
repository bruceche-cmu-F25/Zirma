/** Who may use an address of the client protocol.
 *
 * Three levels:
 * - `device`: any paired device (and this machine).
 * - `dev`: a device the user let into development sessions (`dev` scope), and this machine.
 * - `local`: only this machine. Credentials, remote access, other devices, skills (files here), project folders, the
 *   user's own shell and the Mac app's own channel.
 *
 * Each route says its level (routes/table.ts), and this is read from the table and nowhere else. An address that is
 * not a route is refused for everyone (404), this machine included: a new address cannot reach other devices by being
 * forgotten, because there is no way to write one without a level.
 *
 * The level is a floor, decided by the address alone. Some routes narrow it further from what the address names (a
 * run, a file or a conversation that belongs to a development session needs `dev`): `needDev` in their code.
 */
import { HttpError } from "./wire.ts";

export type Access = "device" | "dev" | "local";

/** Who is asking, as far as access goes. */
export interface Asker {
  /** This machine. */
  local: boolean;
  /** Holds the `dev` scope. Ignored for this machine. */
  dev: boolean;
}

export const LOCAL_ONLY = "Only on the machine Zirma runs on";
export const NEEDS_DEV = "This device needs permission to use development sessions.";

/** Throws unless the asker may use the address: 404 when it is not one, 403 above the asker's level. `accessFor` is
 * the table's (routes/table.ts `RouteTable`). */
export function checkAccess(asker: Asker, method: string, path: string, accessFor: (method: string, path: string) => Access | null): void {
  const access = accessFor(method, path);
  if (!access) throw new HttpError(404, "Not found");
  if (asker.local || access === "device") return;
  if (access === "local") throw new HttpError(403, LOCAL_ONLY, "local_only");
  if (!asker.dev) throw new HttpError(403, NEEDS_DEV, "needs_dev");
}
