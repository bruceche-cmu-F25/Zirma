/** A yes to a proposal that changed pages, and taking it back: what the yes left in the pages' history, read by the
 * marks its steps carry, and each of those entries undone, last first. One path for a suggestion said yes to and for
 * what Zirma found for a page (Notes.tsx says what these return). Nothing that fails is passed over in silence
 * (docs/design/errors.md): a lookup that failed is not "nothing written", and an undo the home node would not do is
 * handed back with why. */
import type { Proposal } from "@zirma/protocol";
import { refusal } from "../../failure.ts";

/** What a yes to a proposal left in the pages' history, by the marks its steps carry (docs/design/notes-suggestions.md
 * S1; the home node's `note.applied`). Read: `applied` of the steps that ran wrote something, into `entries`, oldest
 * first (lines brought to a page together share one); a step with no entry changed nothing (what it would bring was
 * already on the page). Not read: the home node could not be asked just now (`error`), which is not the same as
 * nothing written; `takeBack` asks again. */
export type Receipt =
  | { read: true; marks: string[]; applied: number; entries: string[] }
  | { read: false; marks: string[]; error: unknown };

/** The history entries proposal steps went into, by their marks (query `note.applied`). */
export type AppliedQuery = (marks: readonly string[]) => Promise<Record<string, string | null>>;
/** One history entry taken back (op `note.undo`), as the home node answers: done, why not, or a refusal. */
export type UndoEntry = (entry: string) => Promise<{ ok?: boolean; reason?: string; error?: string; code?: string }>;

/** The marks of the steps of a proposal that ran: those the user did not leave out. */
export function marksOf(proposal: Pick<Proposal, "steps">): string[] {
  return proposal.steps.flatMap((step) => {
    const mark = step.dropped ? null : (step.input as { mark?: unknown } | null)?.mark;
    return typeof mark === "string" ? [mark] : [];
  });
}

/** What the steps with these marks wrote. Never fails: a lookup that did is in the receipt, said so, not taken for
 * nothing written. */
export async function receiptOf(marks: readonly string[], applied: AppliedQuery): Promise<Receipt> {
  if (!marks.length) return { read: true, marks: [], applied: 0, entries: [] };
  try {
    const found = await applied(marks);
    const entries = marks.flatMap((mark) => found[mark] ?? []);
    return { read: true, marks: [...marks], applied: entries.length, entries: [...new Set(entries)] };
  } catch (error) {
    return { read: false, marks: [...marks], error };
  }
}

/** How taking a yes back went: `undone` entries taken back; `kept` the ones the home node would not, each with why
 * (`changed`: the page was changed there since; `gone`; `exists`; `not_undoable`); `error` when it could not be asked
 * (the lookup, or an entry's undo: not reached, refused, broken), which stops it with the rest not taken back. */
export interface TakenBack { undone: number; kept: Array<{ entry: string; reason: string }>; error?: unknown }

/** Takes back what a yes wrote, last first. Every entry is tried: one the page has moved on from does not stop the
 * ones before it. Nothing is passed over in silence: what is still in place is in `kept` or behind `error`. A
 * receipt that could not be read is read again first. */
export async function takeBack(receipt: Receipt, ask: { applied: AppliedQuery; undo: UndoEntry }): Promise<TakenBack> {
  const read = receipt.read ? receipt : await receiptOf(receipt.marks, ask.applied);
  if (!read.read) return { undone: 0, kept: [], error: read.error };
  const back: TakenBack = { undone: 0, kept: [] };
  for (const entry of [...read.entries].reverse()) {
    try {
      const answer = await ask.undo(entry);
      if (typeof answer.error === "string") return { ...back, error: refusal(answer) };
      if (answer.ok === false) back.kept.push({ entry, reason: answer.reason ?? "changed" });
      else back.undone += 1;
    } catch (error) {
      return { ...back, error };
    }
  }
  return back;
}
