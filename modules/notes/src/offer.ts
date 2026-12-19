/** Zirma brings things to a page (docs/design/notes-links-chats.md §5): links, conversations and other pages it found
 * that belong with this one, laid out for the user to tick (`note_offer`), never written by guesswork.
 *
 * What is laid out is a quiet proposal of the core (notes-suggestions.md: the one kind of thing that waits for the
 * user's yes), one `note.bring` step per thing, each a line after the cursor's: a link's address alone (a card), a
 * conversation's card, `[[a page]]`. The notes page draws it as the 「Zirma 找来的」 card, everything ticked; what the
 * user unticks is left out of the yes (core `acceptProposal` with `drop`), and with what they said no to as a whole
 * it is never laid out on this page again (`refusedSteps`). Checked here, by code and not by what the model says:
 *
 * - Only the user's own pages, and only the page the question was asked on when one is open (as `note_put`).
 * - Each thing is what it says: a web address, a conversation of the user's (zirma://chat/<id>), a page that exists.
 * - Nothing already on the page, nothing said twice, nothing the user turned down here before.
 */
import { createHash } from "node:crypto";
import { actingTurn, conversationWords, newId, proposeChange, refusedSteps, withdrawProposals, type ProposalStep, type World } from "@zirma/module-kit";
import { inZirma, type Library } from "./library.ts";
import { blockPrint, readBlocks } from "./markdown/index.ts";

/** The most things one offer lays out (a proposal has at most 20 steps). */
export const OFFER_MAX = 12;
/** How long an offer waits on its page: it was asked for now, so a day. */
const OFFER_TTL_MS = 24 * 60 * 60 * 1000;
const CHAT = /^zirma:\/\/chat\/([A-Za-z0-9_-]{1,64})$/i;
const WEB = /^https?:\/\/\S+$/i;

export type OfferKind = "link" | "chat" | "note";

export interface OfferItem {
  /** A web address, a conversation's address (zirma://chat/<id>), or a page (`[[path]]` or its path). */
  address: string;
  /** What it is called, as the search that found it said. */
  title?: string;
  /** Why it belongs on this page, in a few words. */
  why: string;
}

export type OfferAnswer =
  | { ok: true; id: string; laid: Array<{ kind: OfferKind; title: string }>; left: Array<{ address: string; reason: Left }> }
  | { ok: false; reason: "not_found" | "zirma" | "other_page" | "none"; left: Array<{ address: string; reason: Left }> };

/** Why a thing was not laid out. */
export type Left = "on_page" | "refused" | "same" | "unknown" | "no_page" | "no_chat" | "itself" | "too_many";

/** The step a thing is brought in by: one line after the cursor's block (or after the line brought before it). */
export interface BringInput {
  id: string;
  text: string;
  after: string[];
  from: { conversation: string; run?: string };
  mark: string;
}

/** Proposals of things brought to this page share this beginning of their key: so the ones still waiting are
 * replaced by a newer one, and the ones turned down are read back. A hash, since a path may be longer than a key. */
export function offerKey(page: string): string {
  return `notes.offer:${createHash("sha256").update(page).digest("hex").slice(0, 24)}:`;
}

/** The thing a line of an offer names, as the line reads in the page, or null for a line of anything else. */
export function addressOfLine(line: string): string | null {
  const text = line.trim();
  if (WEB.test(text)) return text;
  const chat = /^\[[^\]]*\]\(zirma:\/\/chat\/([A-Za-z0-9_-]{1,64})\)$/i.exec(text);
  if (chat) return `zirma://chat/${chat[1]}`;
  const page = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(text);
  return page ? `[[${page[1].trim()}]]` : null;
}

/** Lays out what was found for this page, or says why nothing was. */
export function offerToPage(world: World, library: Library, input: { page: string; items: readonly OfferItem[]; title: string; summary: string }): OfferAnswer {
  const left: Array<{ address: string; reason: Left }> = [];
  if (inZirma(input.page)) return { ok: false, reason: "zirma", left };
  // Only a turn lays things out: the lines it brings say which conversation found them.
  const turn = actingTurn(world);
  if (!turn) throw new Error("Only a turn offers things to a page");
  if (turn.open && turn.open !== input.page) return { ok: false, reason: "other_page", left };
  const read = library.read(input.page);
  if (!read) return { ok: false, reason: "not_found", left };

  // What the page already names, and what the user turned down here before: neither is laid out again.
  const key = offerKey(input.page);
  const here = new Set(read.text.split(/\r?\n/).flatMap((line) => namesIn(line)));
  const refused = new Set(refusedSteps(world, key).flatMap((step) => {
    const text = (step.input as { text?: unknown } | null)?.text;
    return typeof text === "string" ? [addressOfLine(text)].filter((one): one is string => !!one).map(norm) : [];
  }));

  const laid: Array<{ kind: OfferKind; title: string; line: string; why: string; name: string }> = [];
  for (const item of input.items) {
    const thing = thingOf(world, library, item);
    if ("left" in thing) { left.push({ address: item.address, reason: thing.left }); continue; }
    const name = norm(thing.name);
    const reason: Left | null = thing.kind === "note" && thing.page === input.page ? "itself"
      : here.has(name) ? "on_page" : refused.has(name) ? "refused" : laid.some((one) => one.name === name) ? "same"
      : laid.length >= OFFER_MAX ? "too_many" : null;
    if (reason) { left.push({ address: item.address, reason }); continue; }
    laid.push({ ...thing, why: item.why.trim().slice(0, 60), name });
  }
  if (!laid.length) return { ok: false, reason: "none", left };

  // Each line goes after the one brought before it, so they read in the order found; one left out leaves the next
  // after the one before that, and the first after the cursor's block (else the page's end).
  const cursor = turn.open === input.page && turn.at ? [turn.at] : [];
  const prints = laid.map((one) => blockPrint(readBlocks(one.line)[0]) ?? "");
  const from = { conversation: turn.conversationId, run: turn.runId };
  const steps: ProposalStep[] = laid.map((one, index) => ({
    op: "note.bring",
    input: { id: input.page, text: one.line, after: [...prints.slice(0, index).reverse().filter(Boolean), ...cursor], from, mark: newId() } satisfies BringInput,
    preview: one.title,
    ...(one.why ? { detail: one.why } : {}),
  }));
  // A newer offer for this page takes the place of one still waiting: the user is never left two to choose from.
  withdrawProposals(world, key, ["note.bring"]);
  const made = proposeChange(world, { title: input.title, summary: input.summary, steps, key: `${key}${newId()}`, ttlMs: OFFER_TTL_MS, quiet: true });
  if (!made.ok) return { ok: false, reason: "none", left };
  return { ok: true, id: made.id, laid: laid.map(({ kind, title }) => ({ kind, title })), left };
}

/** One thing as it goes in, or why it cannot. */
function thingOf(world: World, library: Library, item: OfferItem): { kind: OfferKind; title: string; line: string; name: string; page?: string } | { left: Left } {
  const address = item.address.trim();
  const chat = CHAT.exec(address);
  if (chat) {
    const said = conversationWords(world, chat[1], 1);
    if (!said) return { left: "no_chat" };
    const title = (said.title || item.title || "").replace(/[[\]\n]/g, " ").trim().slice(0, 120);
    const at = `zirma://chat/${chat[1]}`;
    return { kind: "chat", title: title || at, line: `[${title}](${at})`, name: at };
  }
  if (WEB.test(address)) return { kind: "link", title: (item.title ?? "").trim().slice(0, 200) || address, line: address, name: address };
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return { left: "unknown" };
  const wiki = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(address);
  const page = (wiki ? wiki[1] : address).trim().replace(/\.md$/i, "").replace(/^\/+/, "");
  if (!page || !library.read(page)) return { left: "no_page" };
  return { kind: "note", title: page.split("/").pop()!, line: `[[${page}]]`, name: `[[${page}]]`, page };
}

/** The things a line of a page already names: its web addresses, conversations and `[[pages]]`. */
function namesIn(line: string): string[] {
  const out: string[] = [];
  // A link at the end of a sentence does not take its full stop with it.
  for (const match of line.matchAll(/https?:\/\/[^\s)>\]]+/gi)) out.push(norm(match[0].replace(/[.,;:!?'"，。；：！？]+$/, "")));
  for (const match of line.matchAll(/zirma:\/\/chat\/([A-Za-z0-9_-]{1,64})/gi)) out.push(norm(`zirma://chat/${match[1]}`));
  for (const match of line.matchAll(/\[\[([^\]|#]+)/g)) out.push(norm(`[[${match[1].trim()}]]`));
  return out;
}

/** The same thing written two ways is one: case, and a web address's trailing slash, do not matter. */
function norm(name: string): string {
  return name.toLowerCase().replace(/\/+$/, "");
}
