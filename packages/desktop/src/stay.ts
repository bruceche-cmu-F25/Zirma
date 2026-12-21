/** A page in the main window may ask to stay: Notes does while an edit is not saved yet (ui NoteEditor's
 * `beforeunload`). Left alone, Electron then calls off the quit, the reload or the new address without a word, so Quit
 * in the menu bar and ⌘Q do nothing and nothing says why. This asks instead and does what the user picks. Its own
 * file, with only what it needs handed in, so it can be tried in a bare Electron (test/stay.e2e.ts). */
import type { WebContents } from "electron";

export interface StaySteps {
  /** Whether the app is quitting, rather than the page reloading or going to another address. */
  quitting(): boolean;
  /** Asks the user; true lets the page go (and the quit go on), false keeps it. */
  ask(quitting: boolean): boolean;
  /** A quit the user called off: the app goes back to running as it was before it was asked to quit. */
  stayed(): void;
}

export function askBeforeLeaving(contents: WebContents, steps: StaySteps): void {
  contents.on("will-prevent-unload", (event) => {
    const quitting = steps.quitting();
    // Prevented, this event sets the page's wish aside: the page goes, and so does the app when it is quitting.
    if (steps.ask(quitting)) event.preventDefault();
    else if (quitting) steps.stayed();
  });
}
