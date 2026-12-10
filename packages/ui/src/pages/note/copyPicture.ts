/** Pictures copied out of a page. The editor copies through the schema's `toDOM`, which writes a picture as its name
 * (`<a class="nt-wiki">IMG_4617.png</a>`): pasted into another site or app, all that arrived was the name. Here a
 * picture is copied as a browser copies one ("Copy image"): the picture itself (`image/png`), and as HTML an `<img>`
 * at the picture's full address. Pasted back into a page, that address is read as the same `![[name]]` (ownPicture.ts),
 * so the file is not kept a second time. */
import { DOMSerializer, type DOMOutputSpec, type Node as PmNode, type Schema } from "prosemirror-model";
import { NodeSelection, type EditorState } from "prosemirror-state";
import { imageSource } from "./embeds.ts";
import { quietly } from "../../failure.ts";

/** A picture's full address, which an app the page is pasted into can ask for itself. */
const absolute = (src: string) => new URL(src, window.location.href).href;

/** The editor's clipboard serializer: as the schema's, but a picture is an `<img>` at its full address. */
export function clipboardSerializer(schema: Schema, page: () => string): DOMSerializer {
  const base = DOMSerializer.fromSchema(schema);
  const picture = (fallback: (node: PmNode) => DOMOutputSpec) => (node: PmNode): DOMOutputSpec => {
    const source = imageSource(node, page());
    return source ? ["img", { src: absolute(source.src), alt: source.alt, ...(source.width ? { width: String(source.width) } : {}) }] : fallback(node);
  };
  const nodes = { ...base.nodes };
  for (const name of ["wiki", "atom"] as const) {
    const fallback = base.nodes[name];
    if (fallback) nodes[name] = picture(fallback);
  }
  return new DOMSerializer(nodes, base.marks);
}

/** The picture selected, alone: clicked or tapped, or the only thing in a selection. */
export function selectedPicture(state: EditorState, page: string): { src: string; alt: string } | null {
  const { selection } = state;
  let node: PmNode | null = selection instanceof NodeSelection ? selection.node : null;
  if (!node) {
    const inline: PmNode[] = [];
    selection.content().content.descendants((child) => { if (child.isInline && (!child.isText || child.text?.trim())) inline.push(child); });
    node = inline.length === 1 ? inline[0] : null;
  }
  const source = node ? imageSource(node, page) : null;
  return source ? { src: absolute(source.src), alt: source.alt } : null;
}

/** The picture's bytes as PNG, the one picture type every browser can put on the clipboard. */
async function asPng(src: string): Promise<Blob> {
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`The picture could not be read (${response.status})`);
  const blob = await response.blob();
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error("The picture could not be made a PNG")), "image/png"));
}

/** On a copy or cut of a picture alone: the picture itself goes on the clipboard as well, after the HTML the copy
 * puts there at once (`clipboardSerializer`), which stays if the browser does not let the page write a picture.
 * Started inside the copy, while it counts as the user's (Safari asks that), with the bytes still to come. */
export function copyPicture(state: EditorState, page: string): void {
  const picture = selectedPicture(state, page);
  if (!picture || typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return;
  const html = document.createElement("img");
  html.src = picture.src;
  html.alt = picture.alt;
  // Refused (no permission, or the picture could not be read): the HTML of the copy itself stays on the clipboard.
  void quietly(navigator.clipboard.write([new ClipboardItem({
    "image/png": asPng(picture.src),
    "text/html": new Blob([html.outerHTML], { type: "text/html" }),
  })]), "best-effort");
}
