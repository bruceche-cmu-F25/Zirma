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
 *
 * The yes is one change to the page (`bringStep`, `bringToPage`): every line kept goes in with one save of the file
 * and one entry in its history, or none does. A thing the page came to name while the offer waited is left out,
 * as it would have been when laid out.
 */
import { createHash } from "node:crypto";
import { acceptedSteps, actingTurn, checkedAgainst, conversationWords, newId, proposeChange, refusedSteps, Type, withdrawProposals, type ProposalStep, type Static, type World } from "@zirma/module-kit";
import { chatAddress, chatLine, chatOf, chatOfLine } from "@zirma/protocol";
import { pageResolver, type PageResolver } from "./domain.ts";
import { inZirma, type Library } from "./library.ts";
import { blockPrint, linkPage, parsePage, readBlocks } from "./markdown/index.ts";
import { refKey, refsOf } from "./refs.ts";
import { writeChecked, withWords, type PutAnswer } from "./put.ts";

/** The most things one offer lays out (a proposal has at most 20 steps). */
export const OFFER_MAX = 12;
/** How long an offer waits on its page: it was asked for now, so a day. */
const OFFER_TTL_MS = 24 * 60 * 60 * 1000;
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

/** The step a thing is brought in by (the op `note.bring`): one line (`text`) into the page `id`, after the first of
 * the blocks `after` still on it (the line brought before it, else the cursor's block), found by the turn `from`;
 * `mark` names the step, so the page can find what it wrote and take it back. */
export const BRING_INPUT = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 1000 }),
  text: Type.String({ minLength: 1, maxLength: 2000 }),
  after: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 21 }),
  from: Type.Object({ conversation: Type.String({ minLength: 1, maxLength: 64 }), run: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })) }),
  mark: Type.String({ minLength: 1, maxLength: 64 }),
});
export type BringInput = Static<typeof BRING_INPUT>;

/** Proposals of things brought to this page share this beginning of their key: so the ones still waiting are
 * replaced by a newer one, and the ones turned down are read back. A hash, since a path may be longer than a key. */
export function offerKey(page: string): string {
  return `notes.offer:${createHash("sha256").update(page).digest("hex").slice(0, 24)}:`;
}

/** The thing a line of an offer names, as the line reads in the page, or null for a line of anything else. */
export function addressOfLine(line: string): string | null {
  const text = line.trim();
  if (WEB.test(text)) return text;
  const chat = chatOfLine(text);
  if (chat) return chatAddress(chat.id);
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
  const resolve = pageResolver(world);
  const here = namesOn(read.text, resolve, input.page);
  const refused = new Set(refusedSteps(world, key).flatMap((step) => {
    const text = (step.input as { text?: unknown } | null)?.text;
    const name = typeof text === "string" ? addressOfLine(text) : null;
    return name ? [keyOf(name, resolve, input.page)] : [];
  }));

  const laid: Array<{ kind: OfferKind; title: string; line: string; why: string; name: string }> = [];
  for (const item of input.items) {
    const thing = thingOf(world, library, item);
    if ("left" in thing) { left.push({ address: item.address, reason: thing.left }); continue; }
    const name = keyOf(thing.name, resolve, input.page);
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

/** One `note.bring` step, carried out. The lines one yes brings to a page go in together, so the first of them writes
 * them all (those the user left out are not among them) and the rest have nothing left to do: one save of the file,
 * one entry in its history, or nothing at all. A step that is no part of a yes being carried out (a device's own
 * command) goes in by itself. `hooks` is for tests. */
export function bringStep(world: World, library: Library, input: BringInput, hooks?: { beforeSwap?: () => void }): PutAnswer {
  const together = (acceptedSteps(world) ?? [])
    .flatMap((step) => (step.op === "note.bring" ? [checkedAgainst(BRING_INPUT, step.input, "input for note.bring")] : []))
    .filter((one) => one.id === input.id);
  const place = together.findIndex((one) => one.mark === input.mark);
  if (place > 0) return { ok: true, page: input.id, entry: null, added: 0 };
  return bringToPage(world, library, { page: input.id, lines: place === 0 ? together : [input] }, hooks);
}

/** Lines brought to a page as ONE change: the page is read once, each line is put in its place in memory (after the
 * one brought before it, else the cursor's block, else the end), the whole is checked as any write of Zirma's is
 * (put.ts `writeChecked`: the user's blocks kept, nothing twice in a row), and the file is saved once, against the
 * version read. One entry in the page's history, under the mark of every step it wrote (`appliedEntries`), takes it
 * back. A line whose thing is on the page by now (put there since it was laid out, or by a line before it here) is
 * left out and is no failure: with none left, nothing is written. Anything that does not pass writes nothing. */
export function bringToPage(world: World, library: Library, input: { page: string; lines: readonly BringInput[] }, hooks?: { beforeSwap?: () => void }): PutAnswer {
  if (inZirma(input.page)) return { ok: false, reason: "zirma" };
  const read = library.read(input.page);
  if (!read) return { ok: false, reason: "not_found" };
  const resolve = pageResolver(world);
  const here = namesOn(read.text, resolve, input.page);
  let after = read.text;
  const marks: string[] = [];
  for (const line of input.lines) {
    const address = addressOfLine(line.text);
    const name = address ? keyOf(address, resolve, input.page) : null;
    if (name && here.has(name)) continue;
    const next = withWords(after, line.text, line.after);
    if (next === null) return { ok: false, reason: "empty" };
    after = next;
    if (name) here.add(name);
    marks.push(line.mark);
  }
  return writeChecked(world, library, { page: input.page, read, after, how: "append", extra: { proposals: marks }, from: input.lines[0]?.from }, hooks);
}

/** One thing as it goes in, or why it cannot. */
function thingOf(world: World, library: Library, item: OfferItem): { kind: OfferKind; title: string; line: string; name: string; page?: string } | { left: Left } {
  const address = item.address.trim();
  const chat = chatOf(address);
  if (chat) {
    const said = conversationWords(world, chat, 1);
    if (!said) return { left: "no_chat" };
    // The line is written the one way every reader of it reads it back (protocol `chatLine`, `chatOfLine`): the
    // card that lays it out shows exactly the steps there are, whatever the title holds.
    const title = (said.title || item.title || "").replace(/\s+/g, " ").trim().slice(0, 120);
    const at = chatAddress(chat);
    return { kind: "chat", title: title || at, line: chatLine(chat, title), name: at };
  }
  if (WEB.test(address)) return { kind: "link", title: (item.title ?? "").trim().slice(0, 200) || address, line: address, name: address };
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return { left: "unknown" };
  const wiki = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(address);
  const page = (wiki ? wiki[1] : address).trim().replace(/\.md$/i, "").replace(/^\/+/, "");
  if (!page || !library.read(page)) return { left: "no_page" };
  return { kind: "note", title: page.split("/").pop()!, line: `[[${page}]]`, name: `[[${page}]]`, page };
}

/** One key for one thing however it is written: an address by refs.ts `refKey` (the key 「用在」 counts its uses by:
 * a web address's path keeps its case, its host and a trailing `/` do not matter), a page by the page its `[[link]]`
 * names from this page (`resolveTarget`), so `[[Kyoto]]` and `[[Travel/Kyoto]]` are one page. */
function keyOf(name: string, resolve: PageResolver, from: string): string {
  const page = /^\[\[([^\]]+)\]\]$/.exec(name);
  if (!page) return refKey(name) ?? name;
  return `[[${(resolve(page[1], from) ?? linkPage(page[1])).toLowerCase()}]]`;
}

/** The things a page already names, as `keyOf` keys: the addresses its pieces use, read as refs.ts reads them (a bare
 * address, a link on words, a conversation's card), and the pages it links to. */
function namesOn(text: string, resolve: PageResolver, from: string): Set<string> {
  const runs = parsePage(text).blocks.flatMap(({ block }) => ("content" in block ? block.content : []));
  const names = new Set(refsOf(runs));
  for (const run of runs) if (run.t === "wiki") names.add(keyOf(`[[${run.target}]]`, resolve, from));
  return names;
}
