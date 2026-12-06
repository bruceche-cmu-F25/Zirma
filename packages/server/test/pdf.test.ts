/** Reading a PDF's text with the app's own reader (pdf.ts): page by page, a line of the PDF a line of text, and the
 * look-alike radicals some Chinese fonts map to folded back. The PDFs are made here, by hand. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { foldRadicals, PdfError, readPdfPages } from "../src/pdf.ts";

/** A PDF with one page per entry; each page shows its lines one under the other (an empty list: a blank page). */
function pdfOf(pages: string[][], title?: string): Buffer {
  const objects: string[] = [];
  const add = (object: string) => { objects.push(object); return objects.length; };
  const catalog = add("");
  const tree = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = pages.map((lines) => {
    const stream = lines.length ? `BT /F1 14 Tf 16 TL 20 120 Td ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET` : "";
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 300 144] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  const info = title ? add(`<< /Title (${title}) >>`) : 0;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${info ? ` /Info ${info} 0 R` : ""} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

test("a PDF is read page by page, each line of a page on its own line, a blank page empty", async () => {
  const read = await readPdfPages(pdfOf([["Margin", "Distance is |wx+b| / |w|"], [], ["Dual problem"]], "Lecture 20"));
  assert.equal(read.total, 3);
  assert.deepEqual(read.pages, ["Margin\nDistance is |wx+b| / |w|", "", "Dual problem"]);
  assert.equal(read.title, "Lecture 20");
});

test("reading can stop after some pages and still say how many there are", async () => {
  const read = await readPdfPages(pdfOf([["one"], ["two"], ["three"]]), { maxPages: 2 });
  assert.deepEqual(read.pages, ["one", "two"]);
  assert.equal(read.total, 3);
  assert.equal(read.title, undefined);
});

test("bytes that are not a PDF are refused, and the caller's bytes are left as they were", async () => {
  await assert.rejects(readPdfPages(Buffer.from("not a pdf")), PdfError);
  const bytes = pdfOf([["kept"]]);
  const copy = Buffer.from(bytes);
  await readPdfPages(bytes);
  assert.deepEqual(bytes, copy);
});

test("the look-alike radicals some fonts give come back as the characters they look like; nothing else changes", () => {
  // ⽀ U+2F40, ⾯ U+2FAF, ⼀ U+2F00, ⽇ U+2F47, ⼦ U+2F26: Kangxi radicals, as PDF.js read them from a made-up slide.
  assert.equal(foldRadicals("⽀持向量，超平⾯，每个约束⼀个拉格朗⽇乘⼦"), "支持向量，超平面，每个约束一个拉格朗日乘子");
  // Full-width punctuation, subscripts, fractions and math stay as the PDF has them (NFKC on all of it would not).
  assert.equal(foldRadicals("（margin）：αᵢ ≥ 0，½‖w‖²，ﬁ"), "（margin）：αᵢ ≥ 0，½‖w‖²，ﬁ");
});

test("the PDF.js that draws a page in the interface is the release that reads its text here", async () => {
  // unpdf carries its own build of PDF.js, for a server: code only. The interface draws pages with the browser build
  // (`pdfjs-dist`, a build-time dependency: worker, character maps, decoders for scans). One release of PDF.js in the
  // product, in two builds: when unpdf moves to another, `pdfjs-dist` in packages/ui/package.json moves with it.
  const reads = (await import("unpdf/pdfjs")).version;
  const draws = (JSON.parse(readFileSync(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")), "utf8")) as { version: string }).version;
  assert.equal(draws, reads);
});
