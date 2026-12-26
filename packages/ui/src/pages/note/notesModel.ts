/** What the notes page reads from its pages, their history and what is proposed for them: which page is above or
 * beside one, which a link names, where a dragged page lands, when a page was last written. Nothing here draws;
 * the notes page and its parts draw what these return. */
import { ASSISTANT_ACTOR, chatOfLine } from "@zirma/protocol";
import type { Proposal } from "@zirma/protocol";
import type { HistoryEntry, NotePage, PageDetail, Suggestion } from "@zirma/module-notes/types";
import { intlLocale, t } from "../../i18n/index.ts";
import { byPlace, pagesUnder, type PageOrder } from "./order.ts";
import { localTime } from "../../time.ts";

type Words = Parameters<typeof t>[0];

/* ── Where a page is ── */

export const byTime = (a: NotePage, b: NotePage) => b.mtime - a.mtime;
/** The pages a page is under: `a/b/c` is under `a` and `a/b`. */
export const pagesAbove = (id: string) => id.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"));
/** The folders a page is in, said before its name; the assistant's own folder is not said. */
export const pathOf = (id: string) => id.split("/").slice(0, -1).filter((part, i) => !(i === 0 && part === "zirma_notes"));
/** The page one level up, to step to: none at the top, and the assistant's own folder is not a page. */
export const pageAbove = (id: string): string | null =>
  id.includes("/") && id.slice(0, id.lastIndexOf("/")) !== "zirma_notes" ? id.slice(0, id.lastIndexOf("/")) : null;

/** The previous and next page among those beside this one, of the same layer (the user's, or Zirma's), in the order
 * chosen: a series reads one page after another. */
export function besideOf(pages: readonly NotePage[], page: NotePage, order: PageOrder): { previous: NotePage | null; next: NotePage | null } {
  const beside = pagesUnder(pages, page.parent, order).filter((one) => one.zirma === page.zirma);
  const here = beside.findIndex((one) => one.id === page.id);
  return { previous: here > 0 ? beside[here - 1] : null, next: here >= 0 ? beside[here + 1] ?? null : null };
}

/** 「搜索或新建」 (notes-interaction.md §4.2): the pages whose name or path has the words typed, thirty at most. */
export function pagesNamed(pages: readonly NotePage[], typed: string): NotePage[] {
  const words = typed.trim().toLowerCase();
  return words ? pages.filter((one) => one.title.toLowerCase().includes(words) || one.id.toLowerCase().includes(words)).slice(0, 30) : [];
}

/* ── Recent ── */

/** Recent's groups (notes-interaction.md §4.1): pages changed today, in the six days before, and earlier; and what
 * is said beside each: the time, the day of the week, the date. */
export type Day = "today" | "week" | "earlier";
export const DAYS: Day[] = ["today", "week", "earlier"];
export function dayOf(mtime: number, now = new Date()): { day: Day; at: string } {
  const at = new Date(mtime);
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((start(now) - start(at)) / 86_400_000);
  if (days <= 0) return { day: "today", at: localTime(at) };
  if (days <= 6) return { day: "week", at: at.toLocaleDateString(intlLocale(), { weekday: "short" }) };
  return { day: "earlier", at: at.toLocaleDateString(intlLocale(), { month: "short", day: "numeric", ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }) };
}

/* ── A link on a page ── */

/** Where a `[[link]]` goes: a heading on this page (`[[#小标题]]`), a page (and a heading on it), a choice between
 * pages of the same name, or a new page of that name. */
export type LinkTo =
  | { kind: "none" }
  | { kind: "here"; heading: string }
  | { kind: "open"; id: string; heading?: string }
  | { kind: "choose"; name: string; pages: NotePage[] }
  | { kind: "make"; name: string };

export function linkTarget(target: string, pages: readonly NotePage[], from: { id: string; parent?: string | null }): LinkTo {
  const said = target.split(/[#^]/)[0].trim(), name = said.toLowerCase();
  const part = /^[^#]*#([^#^|]+)/.exec(target)?.[1]?.trim();
  if (!said) return part ? { kind: "here", heading: part } : { kind: "none" };
  const exact = pages.find((one) => one.id.toLowerCase() === name);
  if (exact) return exact.id === from.id && part ? { kind: "here", heading: part } : { kind: "open", id: exact.id, ...(part ? { heading: part } : {}) };
  const named = pages.filter((one) => one.title.toLowerCase() === name);
  // Two pages of that name: the one in this page's folder, as the index takes it; else the user picks.
  const here = named.filter((one) => one.parent === (from.parent ?? null));
  if (named.length === 1 || here.length === 1) return { kind: "open", id: (named.length === 1 ? named[0] : here[0]).id, ...(part ? { heading: part } : {}) };
  if (named.length > 1) return { kind: "choose", name: said, pages: named };
  return { kind: "make", name: said };
}

/* ── Dragging in the tree ── */

/** Where a page held over another would land: before it, after it, or inside it. */
export type Where = "before" | "after" | "inside";

/** A page dropped on another (notes.md 4.5): on its top or bottom edge it goes before or after it, on its middle inside
 * it. `move`: it changes parent first (its file moves); `into`: dropped inside, nothing to order; else `order` gives
 * the pages beside it with the dropped one in its place, by the id it has once moved. Null: nothing to do. */
export function dropPlan(pages: readonly NotePage[], yours: readonly NotePage[], id: string, target: { id: string; where: Where }):
  { parent: string | null; move: boolean; into: string | null; order(now: string): string[] } | null {
  const page = pages.find((one) => one.id === id), onto = pages.find((one) => one.id === target.id);
  if (!page || !onto) return null;
  const parent = target.where === "inside" ? onto.id : onto.parent;
  if (target.where === "inside" && parent === page.parent) return null;
  const siblings = yours.filter((one) => one.parent === parent && one.id !== id).sort(byPlace).map((one) => one.id);
  return {
    parent, move: parent !== page.parent, into: target.where === "inside" ? onto.id : null,
    order: (now) => { const ids = [...siblings]; ids.splice(ids.indexOf(onto.id) + (target.where === "after" ? 1 : 0), 0, now); return ids; },
  };
}

/* ── History and what is proposed ── */

const SUMMARY: Record<string, Words> = {
  "todo.done": "notes.kind.todoDone", "todo.reopened": "notes.kind.todoReopened", "line.removed": "notes.kind.lineRemoved",
  "suggestion.accepted": "notes.kind.accepted", returned: "notes.kind.returned", tidy: "notes.kind.tidied",
};

/** One step in a page's history, in a line. The assistant says in its own words why it changed one of its pages. */
export function historyLine(entry: HistoryEntry): string {
  const said = entry.summary && SUMMARY[entry.summary] ? t(SUMMARY[entry.summary]) : entry.actor === ASSISTANT_ACTOR ? entry.summary || entry.extra.why || "" : "";
  switch (entry.kind) {
    case "edit": return said || t("notes.kind.edit");
    case "adopt": return t("notes.kind.adopt");
    case "create": return said || t("notes.kind.create");
    case "delete": return t("notes.kind.delete");
    case "rename": return t("notes.kind.rename", { from: (entry.extra.from ?? "").split("/").pop() ?? "", to: (entry.extra.to ?? "").split("/").pop() ?? "" });
    case "links": return t("notes.kind.links", { to: (entry.extra.to ?? "").split("/").pop() ?? "" });
  }
}

const UNDO_WHY: Partial<Record<string, Words>> = { changed: "notes.undo.changed", missing: "notes.undo.gone", exists: "notes.undo.exists", state: "notes.undo.changed" };
/** Why a step could not be taken back (or done again), by the refusal's reason: the page changed since (or the step
 * is not one that can be), is gone, or another has its name. */
export const undoWhy = (code?: string): Words => UNDO_WHY[code ?? "changed"] ?? "notes.undo.changed";

const PUT_WHY: Partial<Record<string, Words>> = { conflict: "notes.put.own", exists: "notes.put.repeated", changed: "notes.put.changed", missing: "notes.put.gone", invalid: "notes.put.empty" };
/** Why an answer did not go into the page (「放进这一页」, notes-agent.md §3.4), by the refusal's reason: it would drop
 * the user's own words, say a thing twice, the page changed or is gone, or there were no words. */
export const putWhy = (code?: string): Words => PUT_WHY[code ?? "changed"] ?? "notes.put.changed";

/** A proposal drawn as a suggestion: its id after this. */
const PROPOSAL = "proposal:";
/** The proposal a suggestion stands for, when it was drawn from one. */
export const proposalOf = (suggestion: string): string | null => suggestion.startsWith(PROPOSAL) ? suggestion.slice(PROPOSAL.length).split("#")[0] : null;

/** The pages a change proposed in a conversation is waiting on (`note_edit`, `note_move`): the tree marks them, as it
 * marks a page with a suggestion. Only proposals still open, current and not being rewritten. */
export function proposedPages(proposals: readonly Proposal[]): string[] {
  return proposals.flatMap((proposal) => proposal.state !== "open" || proposal.stale || proposal.revising ? [] : proposal.steps.flatMap((step) => {
    const id = step.op === "note.edit" || step.op === "note.move" ? (step.input as { id?: unknown } | null)?.id : undefined;
    return typeof id === "string" ? [id] : [];
  }));
}

/** Moving this page, proposed (by the notes' tidying, docs/design/notes-suggestions.md S2, or in a conversation): drawn
 * at the page's top as a suggested move is, a yes or no to it being the proposal's own. */
export function proposedMoves(proposals: readonly Proposal[], detail: PageDetail): Suggestion[] {
  if (detail.zirma) return [];
  return proposals.flatMap((proposal): Suggestion[] => {
    if (proposal.state !== "open" || proposal.stale || proposal.revising || proposal.steps.length !== 1) return [];
    const [step] = proposal.steps;
    const input = step.op === "note.move" ? step.input as { id?: string; parent?: string | null; title?: string } : null;
    // Only a move: a rename is said in the conversation it was asked in.
    if (input?.id !== detail.id || input.parent === undefined || input.title) return [];
    return [{ id: `${PROPOSAL}${proposal.id}`, page: detail.id, kind: "move", find: null, replace: null, under: input.parent ?? "", reason: proposal.summary || proposal.title, sources: [], at: proposal.createdAt }];
  });
}

/** One thing Zirma found for a page (docs/design/notes-links-chats.md §5), as its step in the offer says it: the
 * line it goes in as, what it is, what it is called and why it belongs. `index` is its step's. */
export interface OfferThing { index: number; kind: "link" | "chat" | "note"; line: string; address: string; title: string; why: string }

/** What Zirma found for a page, as its card shows it: the things it can show, of the `steps` the proposal has. */
export interface Offer { id: string; things: OfferThing[]; steps: number }

/** The things laid out for this page and waiting for the user (the 「Zirma 找来的」 card): the newest offer still open,
 * every step of it a line brought to this page (`note.bring`). Null when there is none. A step whose line is none of
 * the three kinds is not a thing to show; `offerLeftOut` keeps it out of the yes. */
export function proposedOffer(proposals: readonly Proposal[], page: string): Offer | null {
  for (const proposal of [...proposals].reverse()) {
    if (proposal.state !== "open" || proposal.stale || proposal.revising || !proposal.quiet) continue;
    const inputs = proposal.steps.map((step) => (step.op === "note.bring" ? step.input as { id?: unknown; text?: unknown } : null));
    if (!inputs.length || !inputs.every((input) => input?.id === page && typeof input.text === "string")) continue;
    const things = proposal.steps.flatMap((step, index): OfferThing[] => {
      const line = String((step.input as { text: string }).text).trim();
      const chat = chatOfLine(line);
      const kind = chat ? "chat" : /^https?:\/\//i.test(line) ? "link" : /^\[\[.+\]\]$/.test(line) ? "note" : null;
      if (!kind) return [];
      const address = chat ? chat.id : kind === "note" ? line.slice(2, -2).split("|")[0] : line;
      return [{ index, kind, line, address, title: step.preview || address, why: step.detail ?? "" }];
    });
    if (things.length) return { id: proposal.id, things, steps: proposal.steps.length };
  }
  return null;
}

/** The steps a yes to an offer leaves out, given what was unticked on its card: every step that is not a thing shown
 * and still ticked. So what goes into the page is exactly what was shown ticked: a step the card could not show is
 * left out with the unticked ones, never written unseen. */
export function offerLeftOut(offer: { things: readonly OfferThing[]; steps: number }, off: ReadonlySet<number>): number[] {
  const kept = new Set(offer.things.flatMap((thing) => (off.has(thing.index) ? [] : [thing.index])));
  return Array.from({ length: offer.steps }, (_, index) => index).filter((index) => !kept.has(index));
}

/** Changes to this page proposed in a conversation (`note_edit`, asked about selected words most often), drawn where
 * their words are as the suggestions are. One proposal may change a few places: each is drawn, and a yes or no to one
 * is to all of them. None on the assistant's own pages. */
export function proposedEdits(proposals: readonly Proposal[], detail: PageDetail): Suggestion[] {
  if (detail.zirma) return [];
  return proposals.flatMap((proposal): Suggestion[] => {
    if (proposal.state !== "open" || proposal.stale || proposal.revising) return [];
    const inputs = proposal.steps.map((step) => step.op === "note.edit" ? step.input as { id?: string; find?: string; replace?: string } : null);
    if (!inputs.every((input) => input?.id === detail.id && !!input.find && typeof input.replace === "string")) return [];
    const reason = proposal.summary || proposal.title;
    return inputs.map((input, i) => ({
      id: `${PROPOSAL}${proposal.id}${i ? `#${i}` : ""}`, page: detail.id, kind: "edit", find: input!.find!, replace: input!.replace!, under: null,
      reason: inputs.length > 1 ? `${reason} ${t("notes.sug.together", { n: inputs.length })}` : reason, sources: [], at: proposal.createdAt,
    }));
  });
}
