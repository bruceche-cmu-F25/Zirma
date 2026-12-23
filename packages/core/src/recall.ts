/** Recall: what was said in earlier conversations, found by words and read back in order
 * (docs/design/memory.md 4.2). Read only.
 *
 * The caller says whose turns may be found (`Recallable`): which run profiles count as conversation (the home node's:
 * the everyday assistant's and the automations'), and, apart from them, which of a development session's do. A
 * module's background work has its own profile and is never recalled.
 *
 * Found with LIKE over what the user wrote and what was answered. One person's conversations are a few thousand
 * turns, which a scan reads in milliseconds, and words of two Chinese characters are common, which a trigram index
 * cannot find; the index comes when a measurement asks for it.
 */
import type { RunState } from "@zirma/protocol";
import { inPhase } from "./run-phase.ts";
import { waitingRequest } from "./runs.ts";
import type { World } from "./world.ts";

/** Whose turns a caller may look back at, by the profile they ran under. The two are kept apart because a turn is a
 * session's by where it was said, whatever it ran under: `profiles` never reaches into a development session, and
 * `sessions` reaches nowhere else. */
export interface Recallable {
  /** In everyday conversations. */
  profiles: readonly string[];
  /** In development sessions; none when left out. */
  sessions?: readonly string[];
}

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
  /** The project's name when this is a development session; null for an everyday conversation. */
  project: string | null;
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
  /** For a side cut at its share: where readTurn reads the rest of it from. Null when it is whole. */
  saidRest: number | null;
  replyRest: number | null;
}

/** A stretch of one turn, for a turn too long to read at once. Counted in characters over what the user wrote and
 * then the answer, as if they were one text. */
export interface TurnPiece {
  title: string;
  archived: boolean;
  project: string | null;
  at: string;
  automationId: string | null;
  /** The part of each side that is in this stretch; null when none of it is. */
  said: string | null;
  reply: string | null;
  /** Where the stretch starts and ends, where the answer starts, and how long the whole turn is. */
  from: number;
  to: number;
  replyAt: number;
  length: number;
}

export interface ChatPart {
  conversationId: string;
  title: string;
  archived: boolean;
  /** The project's name when this is a development session; null for an everyday conversation. */
  project: string | null;
  /** Oldest first. */
  turns: ChatTurn[];
  /** Whether the conversation has turns before the first one here, and after the last. */
  earlier: boolean;
  later: boolean;
}

/** Where a development session stands: its last turn, or the one being worked on while later ones queue behind it. */
export interface SessionStand {
  conversationId: string;
  title: string;
  archived: boolean;
  project: string;
  /** The last turn: what readChat takes. */
  turn: string;
  state: RunState;
  /** When the last turn was asked, and when it last changed (ended, when it has), ISO. */
  askedAt: string;
  changedAt: string;
  /** What the user last asked, and how the answer starts (null while there is none), each on one line. */
  said: string;
  reply: string | null;
  /** What it is waiting for the user to answer; null when it is not waiting. */
  question: string | null;
}

export const RECALL_LIMIT = 10;
const MAX_TERMS = 6;
const MAX_TERM = 60;
const PER_CONVERSATION = 3;
const EXCERPT_BEFORE = 50;
const EXCERPT_AFTER = 150;
/** How much of each side of a session's last turn is listed. */
const STAND_CHARS = 300;
/** How much of one side of a turn is read back, and of a whole reading. The answer of the turn that is asked for may
 * take the whole reading; what is longer is read on in stretches (readTurn). */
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
    c.title, c.archived_at, p.name AS project
  FROM core_runs r JOIN core_conversations c ON c.id = r.conversation_id
  LEFT JOIN core_projects p ON p.id = c.project_id
  LEFT JOIN core_run_replies body ON body.run_id = r.id`;

/** The condition that keeps to what may be recalled, for a query with runs as `r` and conversations as `c`. A version
 * of a turn that was set aside is not there (chat-regenerate.md §4.3): only the one in use was said. */
function within(of: Recallable): { sql: string; values: string[] } {
  const sessions = of.sessions ?? [];
  return {
    sql: `r.set_aside = 0 AND (CASE WHEN c.project_id IS NULL THEN r.profile IN (${places(of.profiles.length)}) ELSE r.profile IN (${places(sessions.length)}) END)`,
    values: [...of.profiles, ...sessions],
  };
}

/** Turns of earlier conversations that have the query's words, newest first. A turn matches when it has all of them
 * (in what the user wrote or what was answered); when no turn has all, the ones with the most (`partial`).
 * `except`: the conversation being held now, which is already in front of the run. `each`: how many turns of one
 * conversation at most (three when left out). */
export function searchChats(world: World, input: Recallable & { query: string; except?: string | null; limit?: number; each?: number }): { hits: ChatHit[]; partial: boolean } {
  const terms = recallTerms(input.query);
  if (!terms.length) return { hits: [], partial: false };
  const allowed = within(input);
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? RECALL_LIMIT), 1), 50);
  const score = terms.map(() => "((said LIKE ? ESCAPE '\\') OR (reply LIKE ? ESCAPE '\\'))").join(" + ");
  const rows = world.db.prepare(`SELECT * FROM (
      SELECT turn.*, (${score}) AS score FROM (${TURNS} WHERE ${allowed.sql} AND r.conversation_id IS NOT ?) turn
    ) WHERE score > 0 ORDER BY score DESC, created_at DESC, ord DESC LIMIT ?`)
    .all(...terms.flatMap((term) => [pattern(term), pattern(term)]), ...allowed.values, input.except ?? null, limit * 20);
  if (!rows.length) return { hits: [], partial: false };
  const best = rows[0].score as number;
  const perConversation = new Map<string, number>();
  const hits: ChatHit[] = [];
  for (const row of rows) {
    if (hits.length >= limit || (row.score as number) < best) break;
    const conversationId = row.conversation_id as string;
    const seen = perConversation.get(conversationId) ?? 0;
    if (seen >= (input.each ?? PER_CONVERSATION)) continue;
    perConversation.set(conversationId, seen + 1);
    const lines: ChatLine[] = [];
    const said = excerpt(row.said as string, terms), reply = excerpt(row.reply as string, terms);
    if (said) lines.push({ by: "user", text: said });
    if (reply) lines.push({ by: "assistant", text: reply });
    hits.push({
      turn: row.id as string, conversationId, title: row.title as string, at: row.created_at as string,
      archived: row.archived_at !== null, automationId: (row.automation_id as string | null) ?? null,
      project: (row.project as string | null) ?? null, lines,
    });
  }
  return { hits, partial: best < terms.length };
}

/** Where a text is cut so that at most `end` characters are before it: never through the middle of one written as two
 * (an emoji), whose halves would both be lost. */
const cutAt = (text: string, end: number) => (end < text.length && /[\uDC00-\uDFFF]/.test(text[end]!) ? end - 1 : Math.min(end, text.length));

/** The turns of one conversation that may be recalled, oldest first. */
function turnsIn(world: World, conversationId: string, of: Recallable): string[] {
  const allowed = within(of);
  return world.db.prepare(`SELECT r.id FROM core_runs r JOIN core_conversations c ON c.id = r.conversation_id
    WHERE r.conversation_id = ? AND ${allowed.sql} ORDER BY r.created_at, r.rowid`)
    .all(conversationId, ...allowed.values).map((row) => row.id as string);
}

/** A conversation's first turn among those that may be recalled: where reading a whole conversation starts (a chat card
 * in a note names the conversation, not a turn). Null for none. */
export function firstTurn(world: World, conversationId: string, of: Recallable): string | null {
  return turnsIn(world, conversationId, of)[0] ?? null;
}

/** Where the development sessions stand, the one last asked something first: what each was last asked, whether that is
 * done, and how the answer starts. For looking back with no words to search by ("how far did last night's get").
 * A session nothing was asked in yet is left out. `project`: only those of projects with this in their name. */
export function recentSessions(world: World, input: { sessions: readonly string[]; project?: string | null; limit?: number }): SessionStand[] {
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? RECALL_LIMIT), 1), 50);
  const project = input.project?.trim();
  const line = (text: string) => { const flat = text.replace(/\s+/g, " ").trim(); return flat.length > STAND_CHARS ? `${flat.slice(0, STAND_CHARS)}…` : flat; };
  return world.db.prepare(`SELECT turn.*, r.updated_at FROM (${TURNS} WHERE c.project_id IS NOT NULL
      AND r.id = (SELECT last.id FROM core_runs last WHERE last.conversation_id = c.id AND last.set_aside = 0
        AND last.profile IN (${places(input.sessions.length)}) ORDER BY ${inPhase("last.state", "queued")}, last.created_at DESC, last.rowid DESC LIMIT 1)
      ${project ? "AND p.name LIKE ? ESCAPE '\\'" : ""}) turn JOIN core_runs r ON r.id = turn.id
    ORDER BY turn.created_at DESC, turn.ord DESC LIMIT ?`)
    .all(...input.sessions, ...(project ? [pattern(project)] : []), limit)
    .map((row) => ({
      conversationId: row.conversation_id as string, title: row.title as string, archived: row.archived_at !== null, project: row.project as string,
      turn: row.id as string, state: row.state as RunState, askedAt: row.created_at as string, changedAt: row.updated_at as string,
      said: line(row.said as string), reply: row.reply ? line(row.reply as string) : null,
      question: line(waitingRequest(world, row.id as string)?.question ?? "") || null,
    }));
}

/** A part of the conversation a turn is in, oldest first, within a bound: the turn with the two before it and what
 * follows (`around`), or the turns before it (`earlier`), or after it (`later`). Null when the turn is not one that
 * may be recalled. */
export function readChat(world: World, input: Recallable & { turn: string; show?: "around" | "earlier" | "later"; chars?: number }): ChatPart | null {
  const allowed = within(input);
  const anchor = world.db.prepare(`${TURNS} WHERE ${allowed.sql} AND r.id = ?`).get(...allowed.values, input.turn);
  if (!anchor) return null;
  const conversationId = anchor.conversation_id as string;
  const order = turnsIn(world, conversationId, input);
  const at = order.indexOf(input.turn);
  const show = input.show ?? "around";
  // Each direction nearest to the turn first, and stopped at the first turn that no longer fits the bound: what is
  // read stays one unbroken piece of the conversation, and what is left out is what is furthest from the turn.
  const before = order.slice(0, at).reverse(), after = order.slice(at + 1);
  const directions = show === "earlier" ? [before] : show === "later" ? [after] : [[input.turn], before.slice(0, 2), after];
  const budget = Math.max(input.chars ?? READ_CHARS, 1);
  let left = budget;
  const read = world.db.prepare(`${TURNS} WHERE r.id = ?`);
  const taken = new Map<string, ChatTurn>();
  for (const direction of directions) {
    for (const id of direction) {
      const row = read.get(id)!;
      const said = row.said as string, reply = row.reply as string;
      const saidEnd = cutAt(said, TURN_CHARS);
      const replyEnd = cutAt(reply, id === input.turn ? Math.max(budget - saidEnd, TURN_CHARS) : TURN_CHARS);
      const size = saidEnd + replyEnd;
      // The first turn is read whatever its size.
      if (taken.size && size > left) break;
      left -= size;
      taken.set(id, { turn: id, at: row.created_at as string, automationId: (row.automation_id as string | null) ?? null, state: row.state as string,
        said: row.automation_id === null ? said.slice(0, saidEnd) : null, reply: reply ? reply.slice(0, replyEnd) : null,
        saidRest: saidEnd < said.length ? saidEnd : null, replyRest: replyEnd < reply.length ? said.length + replyEnd : null });
    }
  }
  const shown = order.filter((id) => taken.has(id));
  return {
    conversationId, title: anchor.title as string, archived: anchor.archived_at !== null,
    project: (anchor.project as string | null) ?? null,
    turns: shown.map((id) => taken.get(id)!),
    earlier: shown.length > 0 && order.indexOf(shown[0]) > 0,
    later: shown.length > 0 && order.indexOf(shown[shown.length - 1]) < order.length - 1,
  };
}

/** A stretch of one turn from a character on (a ChatTurn's `saidRest` or `replyRest`, or an earlier stretch's `to`), up
 * to `chars`. Empty, with `to` at `from`, when the turn ends before that. Null when the turn may not be recalled. */
export function readTurn(world: World, input: Recallable & { turn: string; from: number; chars?: number }): TurnPiece | null {
  const allowed = within(input);
  const row = world.db.prepare(`${TURNS} WHERE ${allowed.sql} AND r.id = ?`).get(...allowed.values, input.turn);
  if (!row) return null;
  const said = row.said as string, whole = said + (row.reply as string);
  const from = Math.max(Math.trunc(input.from), 0), to = Math.max(cutAt(whole, from + (input.chars ?? READ_CHARS)), from);
  return {
    title: row.title as string, archived: row.archived_at !== null, project: (row.project as string | null) ?? null,
    at: row.created_at as string, automationId: (row.automation_id as string | null) ?? null,
    said: whole.slice(from, Math.min(to, said.length)) || null, reply: whole.slice(Math.max(from, said.length), to) || null,
    from, to, replyAt: said.length, length: whole.length,
  };
}

/** One conversation's words, oldest first, as a run that sums it up reads it (notes-study.md 5.3): what the user said
 * and what came back, no tools; of a turn done again or edited, only the version in use. The latest turns are kept
 * when it is longer than `chars`; `cut` says how many earlier ones were left out. `session`: it is a development
 * session. Null for no such conversation. */
export function conversationWords(world: World, conversationId: string, chars = 60_000): { title: string; session: boolean; turns: Array<{ said: string; reply: string }>; cut: number } | null {
  const conversation = world.db.prepare("SELECT title, project_id FROM core_conversations WHERE id = ?").get(conversationId);
  if (!conversation) return null;
  const rows = world.db.prepare(`SELECT r.goal AS said, coalesce(body.reply, json_extract(r.outcome, '$.reply'), '') AS reply
    FROM core_runs r LEFT JOIN core_run_replies body ON body.run_id = r.id
    WHERE r.conversation_id = ? AND r.automation_id IS NULL AND r.set_aside = 0 ORDER BY r.created_at, r.rowid`).all(conversationId);
  const turns: Array<{ said: string; reply: string }> = [];
  let left = chars;
  for (const row of [...rows].reverse()) {
    const turn = { said: row.said as string, reply: row.reply as string };
    const size = turn.said.length + turn.reply.length;
    if (turns.length && size > left) break;
    left -= size;
    turns.unshift(turn);
  }
  return { title: conversation.title as string, session: conversation.project_id !== null, turns, cut: rows.length - turns.length };
}
