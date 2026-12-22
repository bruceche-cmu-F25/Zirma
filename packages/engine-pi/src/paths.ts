/** The path one of Pi's file tools really opens, worked out the way the tool works it out, so the core decides on the
 * file the tool will touch and not on another one with a similar name (core gate.ts). Pi does not export these, so
 * they are copied here; `paths.test.ts` checks them against Pi's own functions and tools on every run, so an upgrade
 * that changes Pi's rules fails there and not in the gate.
 *
 * Adapted from Pi (`@earendil-works/pi-coding-agent` 1.11.0, `dist/utils/paths.js` `normalizePath` / `resolvePath` and
 * `dist/core/tools/path-utils.js` `resolveToCwd` / `readCandidates` / `resolveReadPath`),
 * https://github.com/earendil-works/pi, MIT licence, © 2025 Mario Zechner. Pi's Windows shell-path handling is left
 * out: Zirma's home node runs on macOS.
 */
import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** As Pi's tools read a path the model wrote: `~` as the home folder, a `file://` address as its path, and anything
 * else as written, a leading `@` and unusual spaces included. */
function normalized(input: string, home: string): string {
  if (input === "~") return home;
  if (input.startsWith("~/")) return join(home, input.slice(2));
  if (/^file:\/\//.test(input)) return fileURLToPath(input);
  return input;
}

/** Where Pi's write tool writes for `input`, from the folder `base`: the path as written. */
export function piWritePath(input: string, base: string, home: string = homedir()): string {
  const path = normalized(input, home);
  return isAbsolute(path) ? resolve(path) : resolve(base, path);
}

/** Spaces a model may have typed as a plain one, or the reverse. */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** `path` and the spellings macOS gives names a model types otherwise: a screenshot's narrow space before AM/PM,
 * decomposed accents, a curly apostrophe. */
function variants(path: string): string[] {
  const decomposed = path.normalize("NFD");
  return [path, path.replace(/ (AM|PM)\./gi, "\u202F$1."), decomposed, path.replace(/'/g, "\u2019"), decomposed.replace(/'/g, "\u2019")];
}

/** `path`'s variants, then those of `path` with plain spaces: always as many, in the same order. */
const forms = (path: string) => [...variants(path), ...variants(path.replace(UNICODE_SPACES, " "))];

/** The other spellings of a `file://` address: the forms of its decoded path, name by name, each written back
 * encoded. None for a malformed address, which `piWritePath` reports. */
function urlForms(href: string): string[] {
  let url: URL, names: string[][];
  try {
    url = new URL(href);
    names = url.pathname.split("/").map((name) => forms(decodeURIComponent(name)));
  } catch {
    return [];
  }
  const changed = new Set<string>();
  for (let form = 1; form < names[0]!.length; form++) {
    if (names.every((name) => name[form] === name[0])) continue;
    const varied = new URL(url);
    varied.pathname = names.map((name) => encodeURIComponent(name[form]!).replace(/%3A/gi, ":")).join("/");
    changed.add(varied.href);
  }
  return [...changed];
}

/** Whether an entry is at `path`, a link that leads nowhere included. One that cannot be looked at counts as there:
 * Pi stops at it too, and reports why. */
function there(path: string): boolean {
  try { lstatSync(path); return true; } catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT"; }
}

/** What Pi's read, edit, grep, find and ls tools open for `input`: the first spelling of it, the one written before
 * any other, that names something there; the path as written when none does. */
export function piOpenPath(input: string, base: string, home: string = homedir()): string {
  const spellings = input.startsWith("file://") ? [input, ...urlForms(input)] : forms(input);
  const places = [...new Set(spellings.map((spelling) => piWritePath(spelling, base, home)))];
  return places.find(there) ?? places[0]!;
}
