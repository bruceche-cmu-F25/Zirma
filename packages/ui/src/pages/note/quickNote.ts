/** A quick note's words: the ones not kept yet, and what they become, a page's name and what is on it. */

/** What was written on the quick note's card and is not kept yet, in this window: put away, it is there when the card is
 * opened again. Words being kept are not in here, so a card opened meanwhile starts empty and their answer has nothing
 * of its to clear; when they could not be kept they come back, above what was written since. */
export class NoteDraft {
  private words = "";
  private readonly hearers = new Set<() => void>();
  readonly read = () => this.words;
  readonly watch = (hear: () => void) => { this.hearers.add(hear); return () => { this.hearers.delete(hear); }; };
  write(words: string): void {
    this.words = words;
    for (const hear of this.hearers) hear();
  }
  /** Takes the words out, to keep them. */
  take(): string {
    const taken = this.words;
    this.write("");
    return taken;
  }
  /** They could not be kept. */
  giveBack(taken: string): void { this.write(this.words.trim() ? `${taken}\n\n${this.words}` : taken); }
}

/** The longest first line that is taken as the name. */
const NAME_MOST = 60;
/** What a page's file name cannot hold (module-notes safeName drops these), so a line with one is not only a name. */
const NOT_IN_NAME = /[\\/:*?"<>|#^[\]]|^\./;

/** The first line is the page's name, and the rest is on the page. A first line that a name would cut short or change
 * is on the page too, whole: nothing written is lost. Null when nothing was written. */
export function pageFrom(said: string): { title?: string; body: string } | null {
  const text = said.trim();
  if (!text) return null;
  const [first = "", ...rest] = text.split("\n");
  const name = first.replace(/^#+\s+/, "").trim();
  if (name.length <= NAME_MOST && !NOT_IN_NAME.test(name)) return { title: name, body: rest.join("\n").replace(/^\s*\n/, "").trimEnd() };
  const title = name.replace(new RegExp(NOT_IN_NAME, "g"), " ").replace(/\s+/g, " ").trim().slice(0, NAME_MOST).trim();
  return { ...(title ? { title } : {}), body: text };
}
