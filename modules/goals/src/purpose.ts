/** What a goal is for, said in its main thread (docs/design/desk.md §17.3 1): the user's own words, put at the top of its
 * overview as they wrote them. Zirma says which of their words; they are copied from the message itself, so nothing is
 * reworded on the way. The turn's event keeps what stood there before, to take it back. */
import { recordDomainEvent, saidHere, type SaidHere, type World } from "@zirma/module-kit";
import type { NotesPages } from "@zirma/module-notes";
import { updateGoal, type Lang } from "./domain.ts";
import { SENTENCE_MAX, type GoalSummary } from "./types.ts";

export const WORDED = "goal.worded";

/** What is compared of a text: letters and figures, one width, one case. A model copies words with another comma or a
 * space gone. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The part of what the user wrote that these words are, as they wrote it, from the latest message that has it; null when
 * none does. Marks the user put right after it, other than a comma or a full stop, are part of it. */
export function exactWords(said: Pick<SaidHere, "words"> | null, quote: string): string | null {
  const wanted = plain(quote);
  if (!said || !wanted) return null;
  for (const message of said.words.toReversed()) {
    // Each letter of the message as compared, with where it stands in it.
    let text = "";
    const at: Array<{ from: number; to: number }> = [];
    let index = 0;
    for (const letter of message) {
      const one = plain(letter);
      for (const _ of one) at.push({ from: index, to: index + letter.length });
      text += one;
      index += letter.length;
    }
    const start = text.indexOf(wanted);
    if (start === -1 || (wanted.length < 2 && text !== wanted)) continue;
    const from = at[[...text.slice(0, start)].length].from, to = at[[...text.slice(0, start + wanted.length)].length - 1].to;
    return message.slice(from, to) + (/^[)）」』”’"'》】!！?？]+/u.exec(message.slice(to))?.[0] ?? "");
  }
  return null;
}

/** Puts the user's own words at the top of the goal's overview. Answers what the model reads back. */
export function writePurpose(world: World, notes: NotesPages, lang: Lang, goal: GoalSummary, quote: string): string {
  const said = saidHere(world), words = said?.asked ? exactWords(said, quote)?.replace(/\s+/g, " ").trim() : null;
  if (!words) return "Not kept: these are not the user's own words. Copy the part of their message that says what this is for, exactly as they wrote it.";
  if (words.length > SENTENCE_MAX) return "Not kept: too long for one line. Copy only the sentence that says what this is for.";
  if (words === goal.sentence) return "It says this already.";
  updateGoal(world, notes, lang, goal.id, { sentence: words });
  world.tx(() => recordDomainEvent(world, { kind: WORDED, subject: `goal:${goal.id}`, payload: { goal: goal.id, sentence: words, was: goal.sentence, page: goal.page } }));
  return `Kept at the top of its overview, in their words: “${words}”. The user sees that; do not repeat it.`;
}
