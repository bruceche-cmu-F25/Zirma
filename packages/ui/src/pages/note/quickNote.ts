/** What a quick note's words become: a page's name and what is on it. */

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
