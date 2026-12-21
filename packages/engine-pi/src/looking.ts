/** Pi's tools that only look (read, grep, find, ls), as the calls the core decides on (core gate.ts): the absolute path
 * each one is about to look at, worked out as the tool works it out (paths.ts) from the folder the session works in.
 * The core resolves symlinks and decides. */
import type { ExternalCall } from "@zirma/core";
import { piPath, piReadPath } from "./paths.ts";

/** Pi's looking tools, by name, with how the core calls them. */
export const LOOKERS: Readonly<Record<string, "read" | "search" | "find" | "list">> = { read: "read", grep: "search", find: "find", ls: "list" };

/** `root`: a development session's project folder, or null; `cwd`: where relative paths start otherwise. */
export function lookCall(name: string, input: Record<string, unknown>, places: { root: string | null; cwd: string }): Extract<ExternalCall, { kind: "look" }> {
  const where = name === "read" ? piReadPath : piPath;
  const path = where(String(input.path ?? ""), places.root ?? places.cwd);
  return { kind: "look", how: LOOKERS[name] ?? "read", path, ...(name === "grep" && input.pattern ? { pattern: String(input.pattern) } : {}) };
}
