/** What a notes link in a reply (`[[...]]`) points at: a page, or a file's page (Wiki.tsx draws it). */
/** A `[[...]]` in text. */
export const WIKI = /\[\[([^\][\n]{1,400})\]\]/g;
export const FILE_LINK = /\.(pdf|txt|csv)$/i;

/** The link a `[[...]]` stands for, and the words it shows. */
export function wikiTarget(inside: string): { kind: "page" | "file"; name: string; label: string; page?: number } {
  const [target, alias] = inside.split("|");
  const [name, rest = ""] = target.split("#");
  const page = /(?:^|&)page=(\d+)/.exec(rest)?.[1];
  if (FILE_LINK.test(name.trim())) return { kind: "file", name: name.trim(), label: (alias ?? name).trim(), ...(page ? { page: Number(page) } : {}) };
  return { kind: "page", name: name.trim(), label: (alias ?? name.split("/").pop()!).trim() };
}
