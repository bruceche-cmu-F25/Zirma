/** Quits an installed app before another build takes its place (scripts/install-mac.ts), and never by force: the app
 * may be asking about notes not saved yet (stay.ts), and Stay means the installation stops. */
import { basename } from "node:path";

/** How long a quit is waited for: the user may first have to find the app's question and read it. */
const WAIT = 120_000;
/** When the wait is explained. A quit that asks nothing is done by then. */
const EXPLAIN = 5_000;

/** Runs a command and returns what it printed; throws when it fails. */
export type Read = (command: string, args: string[]) => string;

/** Asks the app at this path to quit and waits until it has. Throws when it does not, or when that cannot be told.
 *
 * macOS is asked which app runs from this path, not whether a process or a bundle id does: the home node runs the same
 * executable, and another build of the app may be open from another folder. A quit the user calls off looks the same as
 * one they have not answered yet, so both end with the wait. */
export function quitInstalledApp(app: string, read: Read, say: (text: string) => void): void {
  const ask = (action: string) => read("/usr/bin/osascript", ["-l", "JavaScript", "-e", `
    ObjC.import("AppKit");
    const app = ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications)
      .find((one) => ObjC.unwrap(one.bundleURL.path) === ${JSON.stringify(app)});
    ${action}`]);
  const running = () => {
    const answer = ask("app !== undefined");
    if (answer !== "true" && answer !== "false") throw new Error(`Could not tell whether ${app} is running, so nothing was replaced.`);
    return answer === "true";
  };
  if (!running()) return;
  ask("if (app) app.terminate; undefined");
  for (let waited = 0; running(); waited += 500) {
    if (waited >= WAIT) throw new Error(`${basename(app)} did not quit, so nothing was replaced. Save your work, quit it, and run this again.`);
    if (waited === EXPLAIN) say(`${basename(app)} is still open. If it asks about notes not saved yet, answer it there; this waits two minutes`);
    read("/bin/sleep", ["0.5"]);
  }
}
