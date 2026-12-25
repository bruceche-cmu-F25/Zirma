/** What every part of the notes page does things with: the home node, the notes' own addresses, the bottom line, and a
 * notes op answered with what it did. */
import type { NoteOp } from "@zirma/module-notes/types";
import { ApiError } from "../../api.ts";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useNotesAddresses } from "./addresses.ts";

/** What a notes op answers when it is done (a refusal is thrown: refusals.md §3.3): what was made or moved, the change
 * in the page's history, how much was added, whether it no longer fitted the page. */
export type OpAnswer = { id?: string; entry?: string | null; added?: number; stale?: true };

export function useNoteOps() {
  const api = useClient();
  const notes = useNotesAddresses();
  const tell = useTell();
  const act = useAct();
  /** A notes op, answered with what it did (`{}` when it says nothing). A refusal is thrown (refusals.md 3.3). */
  const op = (name: NoteOp, input: unknown) => api.op(name, input).then(({ result }) => (result ?? {}) as OpAnswer);
  /** A move or rename refused because another page has the name is said as that; any other failure goes on, for
   * `act` to say. */
  const nameTaken = (error: unknown): null => {
    if (!(error instanceof ApiError && error.code === "exists")) throw error;
    tell.say({ text: t("notes.renameExists") });
    return null;
  };
  return { api, notes, tell, act, op, nameTaken };
}

export type NoteOps = ReturnType<typeof useNoteOps>;
