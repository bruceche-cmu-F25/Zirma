/** Tidying a page the user pasted into (docs/design/notes-zirma.md 2.2, 3): the user presses "tidy into a note" on a
 * page, and the home node gives that page to the model. This is the only place a tidying starts: the notes module
 * makes the permit for the page as it is now (modules/notes/src/tidy.ts), and the run started here, under the notes'
 * own profile, is the one run that permit lets write the page.
 *
 * Like the notes' passes (note-compile.ts), each tidying is a conversation of its own, archived from the start: not
 * one of the user's chats, but kept, so what was read and written can be looked at afterwards. */
import { submitRun, updateConversation, userLocale } from "@zirma/core";
import { askTidy, closeTidy, onlyAddress, TIDY_PROFILE, tidyStarted, type Library } from "@zirma/module-notes";
import type { TidyStart } from "@zirma/module-notes/types";
import type { Home } from "./home.ts";

interface NotesHandle { library(world: Home["world"]): { library: Library; id: string } }

/** Starts tidying one page. `library` and `fp` are what the device was looking at: another library, or a page that
 * is no longer that version, is refused, so what goes to the model is what the user saw when they pressed. */
export function startNoteTidy(home: Pick<Home, "world" | "modules" | "kick" | "web">, input: { library: string; id: string; fp: string }, now = Date.now()): TidyStart {
  const module = home.modules.find((candidate) => candidate.id === "note") as unknown as (NotesHandle & { jobs?: Record<string, unknown> }) | undefined;
  if (!module?.jobs?.tidy) return { ok: false, reason: "gone" };
  const { world } = home;
  const { library, id } = module.library(world);
  if (input.library !== id) return { ok: false, reason: "library" };
  // A page that is only an address is read from the web: with the web switched off there is nothing to tidy, and
  // the page stays the link it is.
  const read = library.read(input.id);
  if (read && onlyAddress(read.text) && !home.web.config().on) return { ok: false, reason: "web_off" };
  const locale = userLocale(world) === "zh" ? "zh" : "en";
  const asked = askTidy(world, library, { page: input.id, fp: input.fp }, locale);
  if (!asked.ok) return asked;
  try {
    const { run } = submitRun(world, { requestId: `note-tidy:${asked.id}`, goal: asked.goal, profile: TIDY_PROFILE, now });
    updateConversation(world, run.conversationId, { title: locale === "zh" ? `整理：${asked.title}` : `Tidying: ${asked.title}`, archived: true, now });
    tidyStarted(world, asked.id, run.id);
  } catch (error) {
    closeTidy(world, asked.id);
    throw error;
  }
  home.kick();
  return { ok: true, id: asked.id };
}
