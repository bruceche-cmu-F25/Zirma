/** The notes module's own addresses (modules/notes/src/routes.ts), as the notes pages use them: saving a page's text,
 * tidying a page, putting a file in a page, showing the folder on the Mac. They go through the home node's client
 * (`moduleRoute`), so they are handed it like everything else that talks to the home node. */
import { useMemo } from "react";
import type { TidyStart } from "@zirma/module-notes/types";
import type { Client } from "../../api.ts";
import { useClient } from "../../client.tsx";

export type SaveAnswer =
  | { ok: true; fp: string }
  | { ok: false; reason: "library" | "zirma" }
  | { ok: false; reason: "changed"; current: { text: string; fp: string } | null };

export interface NotesAddresses {
  /** A page's text, made from the version `base`; "offline" when the home node could not be asked or failed. */
  save(body: { library: string; id: string; base: string | null; text: string }): Promise<SaveAnswer | "offline">;
  /** Tidies a page as it was when the user pressed (its `fp`); null when the home node could not be asked. */
  tidy(body: { library: string; id: string; fp: string }): Promise<TidyStart | null>;
  /** A file put in a page: the name to embed it by, and whether it is a picture. */
  attach(file: File, page: string): Promise<{ name: string; image: boolean }>;
  /** Shows the notes folder, or one page's file, in the Finder (only on the Mac the home node runs on). */
  reveal(page?: string): Promise<void>;
}

export function notesAddresses(api: Pick<Client, "moduleRoute">): NotesAddresses {
  return {
    async save(body) {
      try { return (await api.moduleRoute<SaveAnswer>("/api/notes/save", body, [409])).body; } catch { return "offline"; }
    },
    async tidy(body) {
      try { return (await api.moduleRoute<TidyStart>("/api/notes/tidy", body, [409])).body; } catch { return null; }
    },
    async attach(file, page) {
      const path = `/api/notes/attach?page=${encodeURIComponent(page)}&name=${encodeURIComponent(file.name || "file")}`;
      const { body } = await api.moduleRoute<{ name?: string; image?: boolean }>(path, file);
      if (!body.name) throw new Error("The file was not kept");
      return { name: body.name, image: !!body.image };
    },
    async reveal(page) {
      await api.moduleRoute("/api/notes/reveal", page ? { id: page } : {}).catch(() => {});
    },
  };
}

/** The notes' addresses over the client this page was handed. */
export function useNotesAddresses(): NotesAddresses {
  const api = useClient();
  return useMemo(() => notesAddresses(api), [api]);
}
