/** What the user said themself in the conversation a run is working in (docs/design/memory.md 4.3).
 *
 * A fact the user said is written to memory at once; anything else (a mail, the calendar, a web page, a file) asks
 * first. Which of the two it is cannot be left to the model, which a mail can talk round: the model hands in the
 * user's words, and this says whether those words are really the user's, from what was recorded.
 *
 * Only what a person typed or said counts: the message that started each turn and what they added while it worked.
 * Not an automation's instruction (nobody is speaking when it fires), not a turn the home node wrote to have a
 * proposal changed (it carries the proposal's own words), and not the lines of a message that quote something
 * (`> …`: the app writes those when the user asks about a passage of a reply).
 */
import { coreContext } from "./context.ts";
import type { World } from "./world.ts";

export interface SaidHere {
  runId: string;
  conversationId: string;
  /** Whether the acting run was asked by the user (not an automation's firing). */
  asked: boolean;
  /** The user's own messages in this conversation, oldest first, without quoted lines. */
  words: string[];
}

/** A request the home node writes on the user's behalf to have a proposal changed (commands.ts). */
const REVISION = "%.revise";

const own = (text: string) => text.split("\n").filter((line) => !/^\s*>/.test(line)).join("\n").trim();

/** The user's own words in the conversation of the run that is acting now. Null outside a run. */
export function saidHere(world: World): SaidHere | null {
  const runId = coreContext()?.run?.id;
  if (!runId) return null;
  const run = world.db.prepare("SELECT conversation_id, automation_id, request_id FROM core_runs WHERE id = ?").get(runId);
  if (!run) return null;
  const conversationId = run.conversation_id as string;
  const rows = world.db.prepare(`SELECT r.created_at AS at, r.rowid AS ord, 0 AS part, r.goal AS text FROM core_runs r
      WHERE r.conversation_id = ?1 AND r.automation_id IS NULL AND r.request_id NOT LIKE ?2
    UNION ALL
    SELECT r.created_at, r.rowid, e.seq, json_extract(e.payload, '$.text') FROM core_events e JOIN core_runs r ON r.id = e.run_id
      WHERE r.conversation_id = ?1 AND e.kind = 'run.steered' AND e.actor = 'user'
    ORDER BY 1, 2, 3`).all(conversationId, REVISION);
  return {
    runId, conversationId,
    asked: run.automation_id === null && !String(run.request_id).endsWith(REVISION.slice(1)),
    words: rows.map((row) => own(String(row.text ?? ""))).filter(Boolean),
  };
}

/** Words as compared: one width, lower case, without spaces, punctuation or symbols. A model copies words with a
 * different comma or a space gone; it does not get to change a character. */
export function plainSaid(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** The fewest characters a quote may have, as compared: "我吃素" is a whole fact; one or two characters are in
 * almost anything a person says. */
export const QUOTE_MIN = 3;

/** Whether `quote` is part of one message the user wrote: the same characters in the same order, within one message. */
export function userSaid(said: Pick<SaidHere, "words"> | null, quote: string): boolean {
  const wanted = plainSaid(quote);
  if (!said || wanted.length < QUOTE_MIN) return false;
  return said.words.some((words) => plainSaid(words).includes(wanted));
}
