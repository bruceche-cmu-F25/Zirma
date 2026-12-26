/** 「放进这一页」 (notes-agent.md §3.4): an answer in Zirma's panel goes into the user's page open here, where the
 * cursor was, else under the part the question named, else at the end; it is Zirma's, marked, and can be taken back.
 * What Zirma wrote into the page when asked in words is said the same way, in the line at the page's top. */
import { useEffect, useRef, useState } from "react";
import type { CoreEvent, Run } from "@zirma/protocol";
import { refusedCode } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import type { PutReply } from "../../shell/putIn.ts";
import { putWhy, undoWhy } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import { useWrittenFromNotes, type PutFor } from "./tidying.ts";
import type { OpenPage } from "./useOpenPage.ts";

export function usePagePut({ open, line, runs, receipts }: {
  open: OpenPage;
  line: PageLine | undefined;
  runs: readonly Run[] | undefined;
  receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined;
}) {
  const { tell, act, op } = useNoteOps();
  const { at, detail, editor, saved, reload, history } = open;
  const putNow = useRef<(reply: PutReply) => Promise<boolean>>(async () => false);
  /** The answer last put into a page from here: its line at the top of that page (notes-agent.md §3.4). */
  const [putFor, setPutFor] = useState<PutFor | null>(null);
  // What Zirma wrote into a page asked in words from the bar or the panel: the same line, at the top of that page;
  // 「起草了这一页」 when it had no words before.
  useWrittenFromNotes(runs, receipts, (written) => setPutFor({ page: written.page, entry: written.entry, drafted: written.drafted }));
  const undoPut = act(async (put: { page: string; entry: string }) => {
    if (!await saved()) return;
    const why = await op("note.undo", { entry: put.entry }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    setPutFor(null);
    await reload(put.page);
    history.refresh();
  });
  putNow.current = async (reply) => {
    if (!detail || detail.zirma) return false;
    const id = detail.id;
    try {
      if (!await saved()) return false;
      const after = editor.current?.cursorBlock() ?? null;
      const answer = await op("note.put", { id, text: reply.text, after, near: reply.question, from: { conversation: reply.conversation, run: reply.run } })
        .catch((error: unknown) => ({ refused: refusedCode(error) }));
      if ("refused" in answer) { tell.say({ text: t(putWhy(answer.refused)) }); return false; }
      if (!answer.entry) { tell.say({ text: t("notes.put.same") }); return false; }
      await reload(id);
      history.refresh();
      // Said at the top of the page, with what else can be done with it there (§3.4).
      setPutFor({ page: id, entry: answer.entry, added: answer.added ?? 0, text: reply.text });
      return true;
    } catch (error) {
      tell.failed(error);
      return false;
    }
  };
  const putPage = detail && !detail.zirma && detail.id === at ? detail.id : null;
  const putTitle = putPage ? detail?.title ?? null : null;
  const offerPut = line?.offerPut;
  useEffect(() => {
    if (!offerPut || !putPage || putTitle === null) return;
    return offerPut({ page: putPage, title: putTitle, put: (reply) => putNow.current(reply), at: () => editor.current?.cursorBlock() ?? null });
  }, [offerPut, putPage, putTitle, editor]);

  return { putFor, setPutFor, undoPut };
}
