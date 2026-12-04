/** The JSON files the node keeps small state in (secrets on other systems, push subscriptions, remote access).
 * A missing file is a first start. A file that cannot be read is moved aside, as `<file>.unreadable-<time>`, and
 * not read as empty: the next save would otherwise write an empty store over everything it held. */
import { existsSync, readFileSync, renameSync } from "node:fs";

/** The file's value, or undefined when there is none yet or it was unreadable and has been moved aside. */
export function readJsonFile(path: string): unknown {
  if (!existsSync(path)) return undefined;
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    renameSync(path, `${path}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    return undefined;
  }
}
