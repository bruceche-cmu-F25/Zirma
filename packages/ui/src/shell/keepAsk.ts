/** A page made from somewhere else for Zirma to write up (a link kept as a note from Links, docs/design/links-notes.md
 * §3): the notes page asks once at its top whether Zirma should, as it does for a file dropped on its home
 * (notes-interaction.md §4.1). One page hands it to the other through here, so neither knows the other. Only this
 * window's: a reload forgets it. */

/** What the page is to be written from: how a message names it (the address), and its name for people. */
export interface KeepAsk { ref: string; name: string }

const waiting = new Map<string, KeepAsk>();

/** The notes page is to ask about this page when it is opened. */
export function askToKeep(page: string, about: KeepAsk): void { waiting.set(page, about); }

/** What the notes page is to ask about this page, once: taken when asked for. */
export function takeAskToKeep(page: string): KeepAsk | null {
  const about = waiting.get(page) ?? null;
  waiting.delete(page);
  return about;
}
