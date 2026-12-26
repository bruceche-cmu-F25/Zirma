/** An id for a workbench made here, and which goals and workbenches were open lately on this device. */
import { readValue, writeValue } from "./deviceStore.ts";

/** A workbench's id, for good: it is in its page and in addresses, so it is short. */
export const newId = () => "b" + crypto.randomUUID().replaceAll("-", "").slice(-16);

/** Opening one counts as a visit, whatever its pages' times say. `id`: one of its workbenches, or null for what is open
 * in the goal with no name of its own. */
const visits = "zirma.desks.recent";
export function recentBenches(): { goal: string; id: string | null }[] {
  const value = readValue(visits);
  return Array.isArray(value) ? value.filter((one) => one && typeof one.goal === "string" && (one.id === null || typeof one.id === "string")) : [];
}
export function visited(goal: string, id: string | null) {
  writeValue(visits, [{ goal, id }, ...recentBenches().filter((one) => one.goal !== goal || one.id !== id)].slice(0, 24));
}
