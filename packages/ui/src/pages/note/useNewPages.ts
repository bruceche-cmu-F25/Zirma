/** Pages made from the notes page: a blank one (from the tree, Recent, a page's menu, a link to a page that is not
 * there yet), the editor's words kept as a copy, files dropped on Recent, links brought from Links, and words pasted
 * on Recent with the cursor nowhere. A page made here and left untouched is not kept. */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Run } from "@zirma/protocol";
import type { PageDetail } from "@zirma/module-notes/types";
import { videoOf } from "@zirma/module-notes/media";
import { isEditable } from "../../editable.ts";
import { quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { useNoteOps } from "./ops.ts";
import type { PickLink } from "./pickLinks.ts";
import { fileMaterial, type Material } from "./square.ts";
import { fileTarget } from "./study.ts";
import type { OpenPage } from "./useOpenPage.ts";
import type { PageMoves } from "./usePageMoves.ts";

/** At most this many files dropped on Recent become pages at once (a folder of hundreds is not meant to be). */
const DROP_MAX = 40;

/** Pages made here, and those of them touched (anything typed). Made and left untouched, a page is not kept. A page
 * made blank opens with its name selected until it is touched. */
export interface Fresh { made: Set<string>; touched: Set<string> }

/** Pages made of a file or of a web page, by id, with what each was made of: each asks at its top, once, whether Zirma
 * should make notes of it (notes-interaction.md §4.1). Only this window's: a reload forgets them. */
export interface ToKeep {
  all: Readonly<Record<string, Material>>;
  keep(page: string, material: Material): void;
  /** Asked, or said no to: the page no longer asks. */
  drop(page: string): void;
}

export function useNewPages({ open, moves, runs, expand }: {
  open: OpenPage;
  moves: PageMoves;
  /** The turns asked of the assistant: a page one of them is about is kept, written in or not yet. */
  runs: readonly Run[] | undefined;
  /** Opens a page's row in the tree, so the page made under it is seen. */
  expand(page: string): void;
}) {
  const { api, notes, tell, act, op } = useNoteOps();
  const { at, editor, saved, openPage } = open;
  const [fresh] = useState<Fresh>(() => ({ made: new Set(), touched: new Set() }));
  const [kept, setKept] = useState<Readonly<Record<string, Material>>>({});
  const keep = (page: string, material: Material) => setKept((was) => ({ ...was, [page]: material }));
  const toKeep: ToKeep = { all: kept, keep, drop: (page) => setKept(({ [page]: _done, ...rest }) => rest) };
  /** Words pasted onto Recent, for the page made for them: it pastes them in as it opens (NoteEditor `paste`). */
  const pending = useRef<{ page: string; text: string } | null>(null);

  // Leaving a page made here and never touched: it is not kept (the home node checks it is as it was made). A page
  // Zirma was asked about is kept, written in or not yet: what is dropped on an empty page, or a way to start it, goes
  // to Zirma's input, not into the page, and Zirma may still be writing it when the user goes.
  const discard = useEffectEvent((id: string) => {
    if ((runs ?? []).some((run) => run.context?.open?.id === id || run.context?.selection?.id === id)) return;
    void quietly(op("note.discard", { id }), "housekeeping");
  });
  useEffect(() => () => {
    if (at && fresh.made.delete(at) && !fresh.touched.has(at)) discard(at);
  }, [at, fresh]);

  /** A new page under `under` (null: at the top), named `name`. With `text`, the editor's words kept as that page
   * (Save As), which is the way out of a conflict: it must work even when saving the original cannot. */
  const newPage = act(async (under: string | null, text?: string, name?: string) => {
    if (text === undefined && !await saved()) return;
    const made = await op("note.create", { parent: under, title: name ?? t("notes.untitled") });
    if (!made.id) return;
    if (text === undefined) fresh.made.add(made.id);
    else {
      const found = await api.query<PageDetail>("note.page", { id: made.id });
      await notes.save({ library: found.library, id: made.id, base: found.fp, text });
      if (editor.current?.id !== at || editor.current.markdown() !== text) return;
      editor.current.copied();
    }
    if (under) expand(under);
    moves.openNew(made.id);
  });

  /** Several pages made at once: one is opened; of several, how many came in is said, with a look at the first. What
   * could not come in is said, the rest still come. */
  const sayMade = (made: readonly string[], asked: number, failure: unknown) => {
    if (!made.length) { tell.failed(failure); return; }
    if (made.length < asked) tell.say({ text: t("notes.home.droppedSome", { n: made.length, m: asked - made.length }), look: () => void openPage(made[0]!) });
    else if (made.length > 1) tell.say({ text: t("notes.home.dropped", { n: made.length }), look: () => void openPage(made[0]!) });
    else void openPage(made[0]!);
  };

  /** Files dropped on Recent: a page each, made one after another, at most DROP_MAX at once. */
  const dropNew = async (dropped: Promise<File[]>) => {
    let files: File[];
    try { files = await dropped; } catch (error) { tell.failed(error); return; }
    if (!files.length) return;
    const made: string[] = [];
    let failure: unknown = null;
    for (const file of files.slice(0, DROP_MAX)) {
      try {
        const page = await notes.drop(file);
        made.push(page.id);
        // Its page asks, once it is open, whether Zirma should make notes of it: a file Zirma reads (a PDF, a text or a
        // table; a Markdown file is a page already).
        if (page.name && fileTarget(page.name)) keep(page.id, fileMaterial(page.name));
      } catch (error) { failure ??= error; }
    }
    sayMade(made, files.length, failure);
  };

  /** 「从链接导入」: each chosen link a page of its own at the top, named after it and holding it (a video as its cover),
   * as a file dropped on Recent becomes a page; a web page's asks, once open, whether Zirma should make notes of it
   * (a video's does not yet: Zirma cannot read one). */
  const importLinks = async (chosen: readonly PickLink[]) => {
    const made: string[] = [];
    let failure: unknown = null;
    for (const link of chosen) {
      try {
        const video = link.video && !!videoOf(link.url);
        const page = await op("note.create", { parent: null, title: link.title, body: `${video ? `![](${link.url})` : link.url}\n` });
        if (!page.id) continue;
        made.push(page.id);
        if (!video) keep(page.id, { ref: link.url, name: link.site || link.title });
      } catch (error) { failure ??= error; }
    }
    sayMade(made, chosen.length, failure);
  };

  // Pasting onto Recent, with the cursor nowhere: a new page at the top, with the words in it.
  const pasteNew = act(async (text: string) => {
    const made = await op("note.create", { parent: null, title: t("notes.untitled") });
    if (!made.id) return;
    fresh.touched.add(made.id);
    pending.current = { page: made.id, text };
    moves.openNew(made.id);
  });
  const pasteOnRecent = useEffectEvent((text: string) => void pasteNew(text));
  useEffect(() => {
    if (at) return;
    const onPaste = (event: ClipboardEvent) => {
      if (isEditable(event.target) || event.clipboardData?.files.length) return;
      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      event.preventDefault();
      pasteOnRecent(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [at]);

  return { fresh, pending, toKeep, newPage, dropNew, importLinks };
}
