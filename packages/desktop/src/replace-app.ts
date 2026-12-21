/** Puts a new build of the app in place of the installed one so that /Applications always holds an app that opens
 * (scripts/install-mac.ts). The new build is first copied in beside the old one (`Zirma.app.installing`, on the same
 * disk, so the switch is two renames) and checked there; only then is the old one quit and set aside
 * (`Zirma.app.previous`), and the new one renamed into its place. If that, or opening it, fails, the old one goes
 * back. Once the new one is open the old one goes to the Trash, where it can still be taken back by hand.
 *
 * An install cut off half way (the Mac turned off, the terminal closed) is put right by the next one before it does
 * anything else: an app set aside with nothing in its place goes back, and a half copy is removed.
 */
import { existsSync, renameSync, rmSync } from "node:fs";

/** What replacing an app needs from the machine, given by the caller (the real commands in install-mac.ts, fakes in
 * the tests). Each throws when it cannot do its part. */
export interface AppSteps {
  /** Copies a built app, keeping its signature (ditto). */
  copy(from: string, to: string): void;
  /** Checks a copied app before it may replace the installed one (its signature, the commit it was built from). */
  check(app: string): void;
  /** Quits the installed app and waits until it has. */
  quit(app: string): void;
  /** Opens the app now in place. */
  open(app: string): void;
  /** Moves a folder to the user's Trash. */
  trash(path: string): void;
  /** Says what is being done. */
  say(text: string): void;
}

/** Where the new build waits beside the installed one, and where the installed one is set aside while they switch. */
export const besideApp = (target: string) => ({ staged: `${target}.installing`, previous: `${target}.previous` });

/** Puts right what an install cut off half way left behind, before anything else is done. */
export function recoverApp(target: string, steps: Pick<AppSteps, "trash" | "say">): void {
  const { staged, previous } = besideApp(target);
  if (existsSync(previous)) {
    if (existsSync(target)) {
      // The switch was made and the new app opened; only putting the old one in the Trash did not happen.
      steps.say(`Moving the build an earlier install left beside ${target} to the Trash`);
      steps.trash(previous);
    } else {
      steps.say(`Putting back the app an interrupted install had set aside as ${previous}`);
      renameSync(previous, target);
    }
  }
  // Never the only copy of anything: the installed app is renamed, never copied, so this is always a half-made new one.
  rmSync(staged, { recursive: true, force: true });
}

/** Copies the built app in beside the installed one and checks it there; the installed one is not touched. Returns
 * where it waits, for `switchApp`. */
export function stageApp(built: string, target: string, steps: AppSteps): string {
  recoverApp(target, steps);
  const { staged } = besideApp(target);
  steps.say(`Copying the new build beside ${target}`);
  try {
    steps.copy(built, staged);
    steps.check(staged);
  } catch (error) {
    rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  return staged;
}

/** Quits the installed app and puts the staged one in its place, then opens it. On any failure the installed one is
 * put back (and opened again), and the error is thrown on. */
export function switchApp(staged: string, target: string, steps: AppSteps): void {
  const { previous } = besideApp(target);
  let setAside = false;
  try {
    if (existsSync(target)) {
      steps.quit(target);
      renameSync(target, previous);
      setAside = true;
    }
    steps.say(`Installing ${target}`);
    renameSync(staged, target);
    steps.open(target);
  } catch (error) {
    if (setAside) {
      steps.say("The new build did not go in; putting back the one that was installed");
      // The new build, if it got as far as the app's place, is moved out again (and removed below).
      if (existsSync(target)) renameSync(target, staged);
      renameSync(previous, target);
      try { steps.open(target); } catch { /* the user can open it themselves; the error below is the one to tell */ }
    }
    rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  if (!setAside) return;
  steps.say("Moving the previous build to the Trash");
  // The new app is in and open: a Trash that refuses does not make the install a failure. The next one moves it.
  try { steps.trash(previous); } catch (error) { steps.say(`The previous build stays as ${previous} for now (${String(error)})`); }
}
