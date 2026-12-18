/** What the scenario files ask of a result, in the words they share. Each returns the problems it found, as short
 * lines; none when it went right. */
import type { Result } from "./harness.ts";

/** The local day `days` from today, as YYYY-MM-DD. */
export const plus = (days: number) => { const at = new Date(); at.setDate(at.getDate() + days); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };
/** The hour and the day of a local "YYYY-MM-DD HH:MM". */
export const hour = (time?: string) => (time ? Number(time.slice(11, 13)) : NaN);
export const day = (time?: string) => time?.slice(0, 10);
export const noChanges = (r: Result) => [
  ...(r.proposals.length ? [`unexpected proposal: ${r.proposals.map((p) => p.title).join("; ")}`] : []),
  ...(r.todosAdded.length ? [`unexpected todo: ${r.todosAdded.map((t) => t.title).join("; ")}`] : []),
];
export const noAsk = (r: Result) => (r.asks.length ? [`asked: ${r.asks.map((a) => a.question).join(" / ")}`] : []);
export const done = (r: Result) => (r.state !== "completed" ? [`run ${r.state}${r.error ? `: ${r.error.slice(0, 200)}` : ""}`] : []);
export const adds = (r: Result) => r.calendar.filter((c) => c.op === "calendar.add");
export const says = (r: Result, word: RegExp, what: string) => (word.test(r.reply) ? [] : [`reply misses ${what}: ${r.reply.replace(/\s+/g, " ").slice(0, 160)}`]);
