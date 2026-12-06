/** A PDF's text, page by page, with PDF.js through unpdf, which ships with the app: reading a PDF needs nothing
 * installed on the Mac (docs/design/notes-study.md 6.3). Used by `web_fetch` (web/read.ts), the notes' files
 * (modules/notes material.ts, handed in by cli.ts) and, when `pdftotext` is not there, the files sent with a message.
 *
 * Runs of text are joined as the PDF lays them out: a run that ends a line ends the line here, so a slide's bullets
 * stay one to a line. unpdf: MIT; PDF.js: Apache-2.0 (THIRD-PARTY-NOTICES.md). */

export interface PdfPages {
  /** The text of each page read, the first page first; an empty string for a page with no text. */
  pages: string[];
  /** How many pages the PDF has (more than `pages` holds when reading stopped at `maxPages`). */
  total: number;
  /** What the PDF's own details say, when they say it. */
  title?: string;
  author?: string;
}

/** Thrown when the bytes cannot be opened as a PDF. */
export class PdfError extends Error {
  override name = "PdfError";
}

/** Characters some fonts map Chinese glyphs to: the Kangxi radicals (U+2F00–U+2FD5) look like everyday characters
 * (⽀ for 支, ⾯ for 面) but are other code points, so a search for 支持 would miss them. Each has a compatibility
 * mapping to the everyday character, and only these are folded (NFKC, one character at a time); full-width
 * punctuation, subscripts and symbols stay as the PDF has them. */
const RADICAL = /[\u2F00-\u2FD5]/g;
export const foldRadicals = (text: string): string => text.replace(RADICAL, (char) => char.normalize("NFKC"));

/** unpdf looks for a `pdfjs-dist` installed beside it and, finding one, reads PDF.js's character maps and fonts from
 * it. One is there in a development checkout (the interface is built with it, to draw pages) and none in the
 * installed app, so the same PDF would read differently in the two. Said here not to: a PDF is read as the app
 * reads it, wherever this runs. */
const AS_SHIPPED = { cMapUrl: undefined, cMapPacked: undefined, standardFontDataUrl: undefined };

export async function readPdfPages(bytes: Uint8Array, options: { maxPages?: number } = {}): Promise<PdfPages> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  // PDF.js takes the buffer over; a copy keeps the caller's bytes usable.
  try { pdf = await getDocumentProxy(new Uint8Array(bytes), AS_SHIPPED); } catch (error) { throw new PdfError(`The PDF could not be opened: ${(error as Error).message}`); }
  try {
    const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as Record<string, unknown>;
    const said = (key: string) => (typeof info[key] === "string" && (info[key] as string).trim() ? (info[key] as string).trim() : undefined);
    const reading = Math.min(pdf.numPages, options.maxPages ?? pdf.numPages);
    const pages: string[] = [];
    for (let number = 1; number <= reading; number++) {
      const page = await pdf.getPage(number);
      const items = (await page.getTextContent()).items as Array<{ str?: string; hasEOL?: boolean }>;
      const text = items.map((item) => `${item.str ?? ""}${item.hasEOL ? "\n" : ""}`).join("");
      pages.push(foldRadicals(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim());
      page.cleanup();
    }
    const title = said("Title"), author = said("Author");
    return { pages, total: pdf.numPages, ...(title ? { title } : {}), ...(author ? { author } : {}) };
  } finally {
    await pdf.cleanup().catch(() => undefined);
  }
}
