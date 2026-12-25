/** Up to when the user has seen what a theme's automations came back with, on this device: its main thread was open then.
 * What came since is a dot on the thread's row in the side (docs/design/desk.md §17.3). */
import { readValue, writeValue } from "./deskStore.ts";

const KEY = (goal: string) => `zirma.thread.seen:${goal}`;

export function resultsSeen(goal: string): string {
  const at = readValue(KEY(goal));
  return typeof at === "string" ? at : "";
}
export function seeResults(goal: string, at: string): void {
  if (at > resultsSeen(goal)) writeValue(KEY(goal), at);
}
