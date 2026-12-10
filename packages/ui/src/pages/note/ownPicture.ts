/** A picture of the notes' own, known by its address (`/api/notes/file?name=…`, embeds.ts `fileUrl`): what a picture
 * copied out of a page carries (copyPicture.ts). Apart from the editor's other modules, so the schema can read it. */
import { isImageName } from "@zirma/module-notes/markdown";

const FILE_PATH = "/api/notes/file";

/** The notes' own picture at this address, on this home node, as the target of its `![[name]]`; null for any other. */
export function ownPicture(src: string): { target: string } | null {
  let url: URL;
  try { url = new URL(src, window.location.href); } catch { return null; }
  const name = url.searchParams.get("name") ?? url.searchParams.get("path");
  return url.origin === window.location.origin && url.pathname === FILE_PATH && name && isImageName(name.split(/[#^]/)[0].trim()) ? { target: name } : null;
}

/** Whether HTML on the clipboard carries one of the notes' own pictures: a paste of it is that picture again, not a
 * new file (the `image/png` that came with it would be kept a second time). */
export const carriesOwnPicture = (html: string): boolean =>
  [...html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].some(([, src]) => ownPicture(src.replaceAll("&amp;", "&")) !== null);
