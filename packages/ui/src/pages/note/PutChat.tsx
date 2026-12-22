/** 「放进笔记」 on a conversation in the Chats page (docs/design/notes-links-chats.md §4): a page chosen, and the
 * conversation's card put at its end, as the user's own line (the notes module's `note.append`). The bottom line says
 * where it went, with a way there and a way to take it back. */
import type { NotesSnapshot, NotePage } from "@zirma/module-notes/types";
import { chatLine } from "@zirma/protocol";
import { useMemo } from "react";
import { t } from "../../i18n/index.ts";
import { useClient } from "../../client.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { refusedCode } from "../../failure.ts";
import { putWhy, undoWhy } from "./notesModel.ts";
import { hasWords } from "./pickLinks.ts";
import { PickCard } from "./PickCard.tsx";

/** The pages a conversation can be put in: the user's own, the latest changed first. */
export function putTargets(snapshot: NotesSnapshot | undefined): NotePage[] {
  return (snapshot?.pages ?? []).filter((page) => page.file && !page.zirma).toSorted((a, b) => b.mtime - a.mtime);
}

type Answer = { entry?: string | null };

export function PutChat({ chat, pages, go, onClose }: {
  chat: { id: string; title: string };
  pages: readonly NotePage[];
  /** Goes to a page (the bottom line's 「去看看」). */
  go(page: string, item?: string): void;
  onClose(): void;
}) {
  const api = useClient();
  const tell = useTell();
  const shown = useMemo(() => pages.map((page) => ({ ...page, where: page.parent ?? "" })), [pages]);
  const put = async (page: NotePage) => {
    onClose();
    try {
      const answer = await api.op("note.append", { id: page.id, text: chatLine(chat.id, chat.title) })
        .then(({ result }) => result as Answer, (error: unknown) => ({ refused: refusedCode(error) }));
      if ("refused" in answer) { tell.say({ text: t(putWhy(answer.refused)) }); return; }
      const entry = answer.entry;
      tell.say({
        text: t("chat.putIn.done", { page: page.title }),
        look: () => go("note.list", page.id),
        ...(entry ? { undo: () => void api.op("note.undo", { entry }).then(() => null, refusedCode).then((why) => { if (why !== null) tell.say({ text: t(undoWhy(why)) }); }, (error: unknown) => tell.failed(error)) } : {}),
      });
    } catch (error) {
      tell.failed(error, { retry: () => void put(page) });
    }
  };
  return (
    <PickCard items={shown} one matches={(page, query) => hasWords(page.id, query)} onPut={([page]) => void put(page)} onClose={onClose}
      row={(page) => ({ icon: "page", title: page.title, sub: page.where })}
      words={{ title: t("chat.putIn.title"), find: t("notes.moveFilter"), none: t("chat.putIn.none"), chosen: () => "" }} />
  );
}
