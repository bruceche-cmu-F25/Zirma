/** Words pasted into the ask bar and sent with a message (docs/design/notes-zirma.md 2.2): the bar remembers the
 * last ones, so that taking back the page made from them puts them in the bar again instead of losing them. Only in
 * this window's memory. */
let last: string | null = null;
const listeners = new Set<(text: string) => void>();

export const pastedWords = {
  /** The words that went with the message just sent. */
  sent(text: string | null): void { last = text; },
  /** Whether words went with the last message (and have not been given back). */
  waiting(): boolean { return last !== null; },
  /** What was made from them was taken back: the bar gets them again. Answers whether there were any. */
  giveBack(): boolean {
    if (last === null) return false;
    const text = last;
    last = null;
    for (const listener of listeners) listener(text);
    return true;
  },
  onBack(listener: (text: string) => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};
