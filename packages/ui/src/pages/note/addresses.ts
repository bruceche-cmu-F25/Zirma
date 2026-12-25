/** The notes module's own addresses (modules/notes/src/routes.ts), as the notes pages use them: saving a page's text,
 * tidying a page, putting a file in a page, showing the folder on the Mac. They go through the home node's client
 * (`moduleRoute`), so they are handed it like everything else that talks to the home node. */
import { useMemo } from "react";
import type { NoteCard, TidyStart } from "@zirma/module-notes/types";
import { rememberingCards } from "./materials.ts";

/** What POST /api/notes/batch answers when the batch is started (modules/notes batch.ts `startBatch`). */
export type BatchStart = { ok: true; id: string };

/** A PDF or text file in the notes, as the home node read it (modules/notes material.ts `NoteFile`); `unread` while
 * it is there and not read yet. */
export interface FileInfo { path: string; kind: "pdf" | "text" | "table"; state: "read" | "scan" | "big" | "failed" | "unread"; pages: number; cols?: number; chars?: number }
import { ApiError, type Client } from "../../api.ts";
import { useClient } from "../../client.tsx";

/** A page's text saved: the file's new fingerprint. */
export type SaveAnswer = { ok: true; fp: string };

/** A page as the file holds it now: what a save refused as `changed` carries (`detail.current`, null when there is no
 * file), for the editor to bring in beside the user's words. */
export type PageNow = { text: string; fp: string } | null;
/** The page as it is now, when this is a save refused because the file changed since; undefined for anything else. */
export function changedPage(error: unknown): PageNow | undefined {
  if (!(error instanceof ApiError) || error.code !== "changed" || !error.detail || !("current" in error.detail)) return undefined;
  return error.detail.current as PageNow;
}
/** The notes' own reason an address gave for not doing it (`detail.reason`: `web_off`, `too_many`…), for the page that
 * says them apart; undefined for anything else. */
export function notesReason(error: unknown): string | undefined {
  return error instanceof ApiError && typeof error.detail?.reason === "string" ? error.detail.reason : undefined;
}
/** A save the notes said no to, with their reason: the page changed since, the notes moved, it is Zirma's. Only the
 * user can settle that. Any other failure may pass by itself, and is tried again: the home node not reached or broken,
 * but also a no that is not about the page (this browser locked, a disk that is full or may not be written). */
export function saveRefused(error: unknown): error is ApiError {
  return notesReason(error) !== undefined;
}

/** What POST /api/notes/connect/save answers when the save is started (modules/notes connect.ts `askConnect`). */
export type ConnectStart = { ok: true; id: string };

export interface NotesAddresses {
  /** A page's text, made from the version `base`. Refused (an `ApiError`, refusals.md §3.3) when the file changed
   * since (`changedPage` has it as it is now), the notes moved to another library (`state`), or it is Zirma's; any
   * other failure throws too, and `saveRefused` tells them apart. */
  save(body: { library: string; id: string; base: string | null; text: string }): Promise<SaveAnswer>;
  /** Tidies a page as it was when the user pressed (its `fp`). Refused with why (`notesReason`); a failed request
   * throws as well. */
  tidy(body: { library: string; id: string; fp: string; material?: string; pasted?: string }): Promise<Extract<TidyStart, { ok: true }>>;
  /** A file put in a page: the name to embed it by, whether it is a picture, and for a PDF or text file what was
   * read of it. */
  attach(file: File, page: string): Promise<{ name: string; path: string; image: boolean; file?: FileInfo }>;
  /** Starts a batch of files put on a page, one page each (notes-study.md 4). Refused with why (`notesReason`). */
  batch(body: { library: string; parent: string; items: Array<{ path: string; title: string; into?: string | null }> }): Promise<BatchStart>;
  /** Saves a conversation about some pages as a new page of the user's (notes-study.md 5.3): the run that writes it is
   * started. Refused with why (`notesReason`). */
  /** A web page's words kept in the notes as a text file, beside the page they are asked about (Zirma's square on a web
   * card, notes-interaction.md §7.3): what Zirma reads, and what stays when the site changes or goes. Refused when the
   * web is switched off (`web_off`), or there was nothing to keep (`unreadable`, `empty`). */
  keepWeb(body: { url: string; page: string | null }): Promise<{ ok: true; name: string; path: string; title: string; file: FileInfo }>;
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
      return (await api.moduleRoute<SaveAnswer>("/api/notes/save", body)).body;
    },
    async tidy(body) {
      return (await api.moduleRoute<Extract<TidyStart, { ok: true }>>("/api/notes/tidy", body)).body;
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
      return (await api.moduleRoute<BatchStart>("/api/notes/batch", body)).body;
    },
    async keepWeb(body) {
      return (await api.moduleRoute<{ ok: true; name: string; path: string; title: string; file: FileInfo }>("/api/notes/web", body)).body;
    },
    async connectSave(body) {
      return (await api.moduleRoute<ConnectStart>("/api/notes/connect/save", body)).body;
    },
    async connectRetry(id) {
      return (await api.moduleRoute<ConnectStart>("/api/notes/connect/retry", { id })).body;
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
