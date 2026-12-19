/** Recall: what was said in earlier conversations, found by words and read back in order
 * (docs/design/memory.md 4.2). Read only.
 *
 * The caller says which run profiles count as conversation (the home node's: the everyday assistant's and the
 * automations'); a module's background work has its own profile and is never recalled. A development session is
 * never recalled either, whatever its turns ran under: it belongs to its project.
 *
 * Found with LIKE over what the user wrote and what was answered. One person's conversations are a few thousand
 * turns, which a scan reads in milliseconds, and words of two Chinese characters are common, which a trigram index
 * cannot find; the index comes when a measurement asks for it.
 */
import type { World } from "./world.ts";

export interface ChatLine {
  by: "user" | "assistant";
  text: string;
}

export interface ChatHit {
  /** The turn (a run's id): what readChat takes. */
  turn: string;
  conversationId: string;
  title: string;
  /** When the turn was asked, ISO. */
  at: string;
  archived: boolean;
  /** The automation whose firing this turn was; null when the user asked. */
  automationId: string | null;
  /** The part of each side that matched, on one line. */
  lines: ChatLine[];
}

export interface ChatTurn {
  turn: string;
  at: string;
  automationId: string | null;
  /** What the user wrote; null for an automation's firing (its words are the automation's, not something said). */
  said: string | null;
  /** What was answered; null when the turn has no answer (still running, failed, stopped). */
  reply: string | null;
  state: string;
}

export interface ChatPart {
  conversationId: string;
  title: string;
  archived: boolean;
  /** Oldest first. */
  turns: ChatTurn[];
  /** Whether the conversation has turns before the first one here, and after the last. */
  earlier: boolean;
  later: boolean;
}

export const RECALL_LIMIT = 10;
const MAX_TERMS = 6;
const MAX_TERM = 60;
const PER_CONVERSATION = 3;
const EXCERPT_BEFORE = 50;
const EXCERPT_AFTER = 150;
/** How much of one side of a turn is read back, and of a whole reading. */
const TURN_CHARS = 3000;
const READ_CHARS = 8000;

/** The words a query asks for: split at spaces and at the punctuation people put between words. */
export function recallTerms(query: string): string[] {
  const words = query.split(/[\s,，、;；。!！?？"“”'‘’「」『』()（）]+/u).map((word) => word.slice(0, MAX_TERM)).filter(Boolean);
  return [...new Set(words.map((word) => word.toLowerCase()))].slice(0, MAX_TERMS);
}

const pattern = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;
const places = (count: number) => Array.from({ length: count }, () => "?").join(", ");

/** One line around the first of the words in a text; null when none of them is in it. */
function excerpt(text: string, terms: readonly string[]): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const found = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0);
  if (!found.length) return null;
  const at = Math.min(...found);
  const from = Math.max(0, at - EXCERPT_BEFORE), to = Math.min(flat.length, at + EXCERPT_AFTER);
  return `${from > 0 ? "…" : ""}${flat.slice(from, to)}${to < flat.length ? "…" : ""}`;
}

/** What a turn says, as it is searched and read: the user's words (not an automation's instruction, which is the
 * same at every firing) and the answer in full. */
const TURNS = `SELECT r.id, r.rowid AS ord, r.conversation_id, r.created_at, r.automation_id, r.state,
    CASE WHEN r.automation_id IS NULL THEN r.goal ELSE '' END AS said,
    coalesce(body.reply, json_extract(r.outcome, '$.reply'), '') AS reply,
    c.title, c.archived_at
  FROM core_runs r JOIN core_conversations c ON c.id = r.conversation_id
  LEFT JOIN core_run_replies body ON body.run_id = r.id
  WHERE c.project_id IS NULL`;

/** Turns of earlier conversations that have the query's words, newest first. A turn matches when it has all of them
 * (in what the user wrote or what was answered); when no turn has all, the ones with the most (`partial`).
 * `except`: the conversation being held now, which is already in front of the run. */
export function searchChats(world: World, input: { query: string; profiles: readonly string[]; except?: string | null; limit?: number }): { hits: ChatHit[]; partial: boolean } {
  const terms = recallTerms(input.query);
  if (!terms.length || !input.profiles.length) return { hits: [], partial: false };
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? RECALL_LIMIT), 1), 50);
  const score = terms.map(() => "((said LIKE ? ESCAPE '\\') OR (reply LIKE ? ESCAPE '\\'))").join(" + ");
  const rows = world.db.prepare(`SELECT * FROM (
      SELECT turn.*, (${score}) AS score FROM (${TURNS} AND r.profile IN (${places(input.profiles.length)}) AND r.conversation_id IS NOT ?) turn
    ) WHERE score > 0 ORDER BY score DESC, created_at DESC, ord DESC LIMIT ?`)
    .all(...terms.flatMap((term) => [pattern(term), pattern(term)]), ...input.profiles, input.except ?? null, limit * 20);
  if (!rows.length) return { hits: [], partial: false };
  const best = rows[0].score as number;
  const perConversation = new Map<string, number>();
  const hits: ChatHit[] = [];
  for (const row of rows) {
    if (hits.length >= limit || (row.score as number) < best) break;
    const conversationId = row.conversation_id as string;
    const seen = perConversation.get(conversationId) ?? 0;
    if (seen >= PER_CONVERSATION) continue;
    perConversation.set(conversationId, seen + 1);
    const lines: ChatLine[] = [];
    const said = excerpt(row.said as string, terms), reply = excerpt(row.reply as string, terms);
    if (said) lines.push({ by: "user", text: said });
    if (reply) lines.push({ by: "assistant", text: reply });
    hits.push({
      turn: row.id as string, conversationId, title: row.title as string, at: row.created_at as string,
      archived: row.archived_at !== null, automationId: (row.automation_id as string | null) ?? null, lines,
    });
  }
  return { hits, partial: best < terms.length };
}

const cut = (text: string) => (text.length > TURN_CHARS ? `${text.slice(0, TURN_CHARS)}… (cut)` : text);

/** A part of the conversation a turn is in, oldest first, within a bound: the turn with the two before it and what
 * follows (`around`), or the turns before it (`earlier`), or after it (`later`). Null when the turn is not one that
 * can be recalled (unknown, in a development session, or under a profile that is not conversation). */
/** A conversation's first turn among those the profiles may read: where reading a whole conversation starts (a chat card
 * in a note names the conversation, not a turn). Null for none. */
export function firstTurn(world: World, conversationId: string, profiles: readonly string[]): string | null {
  if (!profiles.length) return null;
  const row = world.db.prepare(`SELECT r.id FROM core_runs r WHERE r.conversation_id = ? AND r.profile IN (${places(profiles.length)}) ORDER BY r.created_at, r.rowid LIMIT 1`)
    .get(conversationId, ...profiles);
  return (row?.id as string | undefined) ?? null;
}

export function readChat(world: World, input: { turn: string; profiles: readonly string[]; show?: "around" | "earlier" | "later"; chars?: number }): ChatPart | null {
  if (!input.profiles.length) return null;
  const allowed = `AND r.profile IN (${places(input.profiles.length)})`;
  const anchor = world.db.prepare(`${TURNS} ${allowed} AND r.id = ?`).get(...input.profiles, input.turn);
  if (!anchor) return null;
  const conversationId = anchor.conversation_id as string;
  const order = world.db.prepare(`SELECT r.id FROM core_runs r WHERE r.conversation_id = ? ${allowed} ORDER BY r.created_at, r.rowid`)
    .all(conversationId, ...input.profiles).map((row) => row.id as string);
  const at = order.indexOf(input.turn);
  const show = input.show ?? "around";
  // Each direction nearest to the turn first, and stopped at the first turn that no longer fits the bound: what is
  // read stays one unbroken piece of the conversation, and what is left out is what is furthest from the turn.
  const before = order.slice(0, at).reverse(), after = order.slice(at + 1);
  const directions = show === "earlier" ? [before] : show === "later" ? [after] : [[input.turn], before.slice(0, 2), after];
  let left = Math.max(input.chars ?? READ_CHARS, 1);
  const read = world.db.prepare(`${TURNS} AND r.id = ?`);
  const taken = new Map<string, ChatTurn>();
  for (const direction of directions) {
    for (const id of direction) {
      const row = read.get(id)!;
      const said = row.automation_id === null ? cut(row.said as string) : null;
      const reply = row.reply ? cut(row.reply as string) : null;
      const size = (said?.length ?? 0) + (reply?.length ?? 0);
      // The first turn is read whatever its size.
      if (taken.size && size > left) break;
      left -= size;
      taken.set(id, { turn: id, at: row.created_at as string, automationId: (row.automation_id as string | null) ?? null, said, reply, state: row.state as string });
    }
  }
  const shown = order.filter((id) => taken.has(id));
  return {
    conversationId, title: anchor.title as string, archived: anchor.archived_at !== null,
    turns: shown.map((id) => taken.get(id)!),
    earlier: shown.length > 0 && order.indexOf(shown[0]) > 0,
    later: shown.length > 0 && order.indexOf(shown[shown.length - 1]) < order.length - 1,
  };
}

/** One conversation's words, oldest first, as a run that sums it up reads it (notes-study.md 5.3): what the user said
 * and what came back, no tools. The latest turns are kept when it is longer than `chars`; `cut` says how many earlier
 * ones were left out. Null for no such conversation. */
export function conversationWords(world: World, conversationId: string, chars = 60_000): { title: string; turns: Array<{ said: string; reply: string }>; cut: number } | null {
  const title = world.db.prepare("SELECT title FROM core_conversations WHERE id = ?").get(conversationId)?.title as string | undefined;
  if (title === undefined) return null;
  const rows = world.db.prepare(`SELECT r.goal AS said, coalesce(body.reply, json_extract(r.outcome, '$.reply'), '') AS reply
    FROM core_runs r LEFT JOIN core_run_replies body ON body.run_id = r.id
    WHERE r.conversation_id = ? AND r.automation_id IS NULL ORDER BY r.created_at, r.rowid`).all(conversationId);
  const turns: Array<{ said: string; reply: string }> = [];
  let left = chars;
  for (const row of [...rows].reverse()) {
    const turn = { said: row.said as string, reply: row.reply as string };
    const size = turn.said.length + turn.reply.length;
    if (turns.length && size > left) break;
    left -= size;
    turns.unshift(turn);
  }
  return { title, turns, cut: rows.length - turns.length };
}
