/** The notes module's own addresses (modules/notes/src/routes.ts), as the notes pages use them: saving a page's text,
 * tidying a page, putting a file in a page, showing the folder on the Mac. They go through the home node's client
 * (`moduleRoute`), so they are handed it like everything else that talks to the home node. */
import { useMemo } from "react";
import type { NoteCard, TidyStart } from "@zirma/module-notes/types";
import { rememberingCards } from "./materials.ts";

/** What POST /api/notes/batch answers (modules/notes batch.ts `startBatch`). */
export type BatchStart = { ok: true; id: string } | { ok: false; reason: "library" | "gone" | "zirma" | "empty" | "too_many" };

/** A PDF or text file in the notes, as the home node read it (modules/notes material.ts `NoteFile`); `unread` while
 * it is there and not read yet. */
export interface FileInfo { path: string; kind: "pdf" | "text" | "table"; state: "read" | "scan" | "big" | "failed" | "unread"; pages: number; cols?: number; chars?: number }
import type { Client } from "../../api.ts";
import { useClient } from "../../client.tsx";

export type SaveAnswer =
  | { ok: true; fp: string }
  | { ok: false; reason: "library" | "zirma" }
  | { ok: false; reason: "changed"; current: { text: string; fp: string } | null };

/** What POST /api/notes/connect/save answers (modules/notes connect.ts `askConnect`). */
export type ConnectStart = { ok: true; id: string } | { ok: false; reason: "library" | "conversation" | "pages" | "parent" | "title" | "not_failed" };

export interface NotesAddresses {
  /** A page's text, made from the version `base`. A refusal (changed since, notes moved) is the answer; a request
   * that failed on the way (not reached, or broken) throws, as `tidy` does. */
  save(body: { library: string; id: string; base: string | null; text: string }): Promise<SaveAnswer>;
  /** Tidies a page as it was when the user pressed (its `fp`). A refusal says why; a failed request throws. */
  tidy(body: { library: string; id: string; fp: string; material?: string; pasted?: string }): Promise<TidyStart>;
  /** A file put in a page: the name to embed it by, whether it is a picture, and for a PDF or text file what was
   * read of it. */
  attach(file: File, page: string): Promise<{ name: string; path: string; image: boolean; file?: FileInfo }>;
  /** Starts a batch of files put on a page, one page each (notes-study.md 4). A refusal says why; a failed request
   * throws. */
  batch(body: { library: string; parent: string; items: Array<{ path: string; title: string; into?: string | null }> }): Promise<BatchStart>;
  /** Saves a conversation about some pages as a new page of the user's (notes-study.md 5.3): the run that writes it is
   * started. A refusal says why; a failure to reach the home node throws. */
  /** A web page's words kept in the notes as a text file, beside the page they are asked about (Zirma's square on a web
   * card, notes-interaction.md §7.3): what Zirma reads, and what stays when the site changes or goes. `web_off` when the
   * web is switched off, `unreadable` or `empty` when there was nothing to keep; a failed request throws. */
  keepWeb(body: { url: string; page: string | null }): Promise<{ ok: true; name: string; path: string; title: string; file: FileInfo } | { ok: false; reason: "web_off" | "unreadable" | "empty" }>;
  connectSave(body: { library: string; conversation: string; pages: string[]; title: string; parent: string | null; ask?: string; into?: string }): Promise<ConnectStart>;
  /** A save that ended without a page, asked again as it was. */
  connectRetry(id: string): Promise<ConnectStart>;
  /** Shows the notes folder, or one page's file, in the Finder (only on the Mac the home node runs on). */
  reveal(page?: string): Promise<void>;
  /** What the home node read of a web address, for the card a page draws of it (notes-interaction.md §3.2): read from
   * the web the first time, then kept. Asked once per address while the notes are open. */
  card(url: string): Promise<NoteCard>;
  /** A file dropped on the notes' home page, made a page of its own with the file in it (notes-interaction.md §4.1);
   * `parent`: in that folder instead (a long-term thing's, from its Home). Answers the new page's id, and the name the
   * file is kept by (none for a Markdown file, which is the page). */
  drop(file: File, parent?: string): Promise<{ id: string; name: string | null }>;
}

export function notesAddresses(api: Pick<Client, "moduleRoute">): NotesAddresses {
  return {
    async save(body) {
      return (await api.moduleRoute<SaveAnswer>("/api/notes/save", body, [409])).body;
    },
    async tidy(body) {
      return (await api.moduleRoute<TidyStart>("/api/notes/tidy", body, [409])).body;
    },
    async attach(file, page) {
      const path = `/api/notes/attach?page=${encodeURIComponent(page)}&name=${encodeURIComponent(file.name || "file")}`;
      const { body } = await api.moduleRoute<{ name?: string; path?: string; image?: boolean; file?: FileInfo }>(path, file);
      if (!body.name) throw new Error("The file was not kept");
      return { name: body.name, path: body.path ?? body.name, image: !!body.image, ...(body.file ? { file: body.file } : {}) };
    },
    async drop(file, parent) {
      const where = parent ? `&parent=${encodeURIComponent(parent)}` : "";
      const { body } = await api.moduleRoute<{ id?: string; name?: string | null }>(`/api/notes/drop?name=${encodeURIComponent(file.name || "file")}${where}`, file);
      if (!body.id) throw new Error("The file was not kept");
      return { id: body.id, name: body.name ?? null };
    },
    async batch(body) {
      return (await api.moduleRoute<BatchStart>("/api/notes/batch", body, [409])).body;
    },
    async keepWeb(body) {
      return (await api.moduleRoute<{ ok: true; name: string; path: string; title: string; file: FileInfo } | { ok: false; reason: "web_off" | "unreadable" | "empty" }>("/api/notes/web", body, [409])).body;
    },
    async connectSave(body) {
      return (await api.moduleRoute<ConnectStart>("/api/notes/connect/save", body, [409])).body;
    },
    async connectRetry(id) {
      return (await api.moduleRoute<ConnectStart>("/api/notes/connect/retry", { id }, [409])).body;
    },
    async reveal(page) {
      await api.moduleRoute("/api/notes/reveal", page ? { id: page } : {});
    },
    card: rememberingCards(async (url) => (await api.moduleRoute<NoteCard>("/api/notes/card", { url })).body),
  };
}

/** The notes' addresses over the client this page was handed. */
export function useNotesAddresses(): NotesAddresses {
  const api = useClient();
  return useMemo(() => notesAddresses(api), [api]);
}
