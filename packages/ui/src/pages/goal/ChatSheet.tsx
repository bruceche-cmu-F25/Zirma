/** A conversation with Zirma in the middle of a goal (docs/design/desk.md §17.3, §17.4): its main thread, a page like the
 * others in its side, or one begun about a page, beside that page. Its head is every conversation's (talk-views.md §2.1 1):
 * its name, the goal's other chats to change to, what it was asked about; across from that, 「记进笔记」 (the conversation
 * saved as a page of the folder, as 规整 saves one, note/Connect.tsx) and the middle's own buttons. It is on the paper
 * every conversation is on. Its turns are the conversation's own; its words are written in the ask bar at its foot, which
 * is the app's one bar drawn there (PageLine.placeAsk), so it has no composer of its own. The main thread draws more than
 * its turns say (thread.ts): what Zirma found, kept and drafted there, under the turn that did. */
import { useContext, useMemo, useState, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Conversation } from "../../conversation/Conversation.tsx";
import { TalkHead, type TalkChoice, type TalkPlace } from "../../conversation/TalkHead.tsx";
import type { PageLine } from "../../shell/about.ts";
import { CrashGuard } from "../../shell/Crash.tsx";
import { Icon } from "../../shell/icons.tsx";
import { useTell } from "../../shell/Tell.tsx";
import type { ChatProps } from "../../views/chats/Chats.tsx";
import { useNotesAddresses } from "../note/addresses.ts";
import { SaveCard, saveTalk } from "../note/Connect.tsx";
import { sheetFrame, type SheetPlace } from "./sheetFrame.ts";
import { ThreadContext } from "./thread.ts";
import { drawnHere } from "./ThreadTurn.tsx";

/** What a conversation on the folder is drawn with (the Chats page's own, PageProps.chat). */
export type SheetChat = Pick<ChatProps, "highlighted" | "pageTitle" | "automationTitle" | "onEvent" | "onView">;

/** Where 「记进笔记」 saves it: the notes' library, the pages the saving reads besides the conversation (what it was
 * about), what the page is first called after, and the page it goes under. */
export interface ChatToNotes { library: string; pages: readonly NotePage[]; reads: string[]; name: string; parent: string | null }

export function ChatSheet({ id, title, place, chats, sheet, foot, chat, line, toNotes, start, end }: {
  /** Null for a main thread nothing has been said in yet. */
  id: string | null;
  /** What it is called. */
  title: string;
  /** What it was asked about; null for the main thread, and for one asked elsewhere. */
  place: TalkPlace | null;
  /** The goal's conversations, when there are others to change to. */
  chats: TalkChoice | null;
  /** Where it stands in the middle. */
  sheet: SheetPlace;
  /** Where the ask bar goes, at its foot, while it is the one asked in. */
  foot?: (place: HTMLDivElement | null) => void;
  chat: SheetChat;
  line: PageLine | undefined;
  /** Where it is saved by 「记进笔记」; null while there is nowhere (no page to read with it). */
  toNotes: ChatToNotes | null;
  /** The middle's own buttons (MiddleSheets.tsx): at the head's right, and before its name. */
  end: ReactNode;
  start?: ReactNode;
}) {
  const notes = useNotesAddresses();
  const tell = useTell();
  const [saving, setSaving] = useState(false);
  const outside = useMemo(() => ({ quote: (text: string) => line?.bring({ text }) }), [line]);
  const main = useContext(ThreadContext), thread = main?.id === id ? main : null;
  const save = async (input: { title: string; parent: string | null; ask: string }) => {
    if (!toNotes || !id) return;
    await saveTalk(notes, tell, { library: toNotes.library, conversation: id, pages: toNotes.reads, ...input }, () => {
      setSaving(false);
      tell.say({ text: t("notes.connect.saving", { title: input.title }) });
    });
  };
  const head = (
    <TalkHead title={title} place={place} talks={chats} lead={start}>
      {toNotes && id && <button type="button" className="dk-talk-keep" onClick={() => setSaving(true)}><Icon name="page" /><span>{t("desk.talk.keep")}</span></button>}
      {end}
    </TalkHead>
  );
  return (
    <section className="dk-sheet dk-talk talk-paper" aria-label={title} {...sheetFrame(sheet)}>
      {head}
      {id === null ? <div className="dk-talk-blank">{thread?.blank}</div> : (
        <CrashGuard part="panel" resetKey={id}>
          <Conversation key={id} id={id} highlighted={chat.highlighted} slim suggestions={[]} pageTitle={chat.pageTitle} automationTitle={chat.automationTitle}
            onEvent={chat.onEvent} onView={chat.onView} onStarted={() => undefined} outside={outside} under={thread?.under} drawn={thread ? drawnHere : undefined} said={thread?.said} />
        </CrashGuard>
      )}
      <div className="dk-ask" ref={foot} />
      {saving && toNotes && id && (
        <SaveCard pages={toNotes.pages} active={{ scope: { title: toNotes.name, pages: toNotes.reads }, name: toNotes.name, parent: toNotes.parent, conversation: id }} into={null}
          onClose={() => setSaving(false)} onSave={save} />
      )}
    </section>
  );
}
