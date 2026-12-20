/** The path one of Pi's file tools really opens, worked out the way the tool works it out, so the core decides on the
 * file the tool will touch and not on another one with a similar name (core gate.ts). Pi does not export these, so
 * they are copied here; `paths.test.ts` checks them against Pi's own on every run, so an upgrade that changes Pi's
 * rules fails there and not in the gate.
 *
 * Adapted from Pi (`@earendil-works/pi-coding-agent` 1.10.0, `dist/utils/paths.js` `normalizePath` / `resolvePath` and
 * `dist/core/tools/path-utils.js` `resolveToCwd` / `resolveReadPath`), https://github.com/earendil-works/pi,
 * MIT licence, © 2025 Mario Zechner. Pi's Windows shell-path handling is left out: Zirma's home node runs on macOS.
 */
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Spaces Pi reads as a plain space in a path the model wrote. */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** As Pi's tools read a path the model wrote: other spaces as plain ones, a leading `@` dropped, `~` as the home
 * folder, a `file://` address as its path. */
function normalized(input: string, home: string): string {
  let path = input.replace(UNICODE_SPACES, " ");
  if (path.startsWith("@")) path = path.slice(1);
  if (path === "~") return home;
  if (path.startsWith("~/")) return join(home, path.slice(2));
  if (/^file:\/\//.test(path)) return fileURLToPath(path);
  return path;
}

/** Where Pi's write, edit, grep, find and ls tools look or write for `input`, from the folder `base`. */
export function piPath(input: string, base: string, home: string = homedir()): string {
  const path = normalized(input, home);
  return isAbsolute(path) ? resolve(path) : resolve(base, path);
}

const exists = (path: string) => {
  try { accessSync(path, constants.F_OK); return true; } catch { return false; }
};

/** Where Pi's read tool reads for `input`: as `piPath`, or, when nothing is there, the first of the spellings macOS
 * gives the same name (a screenshot's narrow space before AM/PM, decomposed accents, a curly apostrophe) that is. */
export function piReadPath(input: string, base: string, home: string = homedir()): string {
  const path = piPath(input, base, home);
  if (exists(path)) return path;
  const amPm = path.replace(/ (AM|PM)\./gi, "\u202F$1.");
  const nfd = path.normalize("NFD");
  const curly = path.replace(/'/g, "\u2019");
  const nfdCurly = nfd.replace(/'/g, "\u2019");
  return [amPm, nfd, curly, nfdCurly].find((other) => other !== path && exists(other)) ?? path;
}
