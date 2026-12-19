/** A conversation with Zirma on a long-term thing's folder (docs/design/desk.md v0.3 §4, §6): on its Desk, a sheet of
 * its own in the place beside the page it was asked about, which it borrows (Desk.tsx); on its Home, a page of its own
 * at the right. Its head is
 * every conversation's (talk-views.md §2.1 1): its name, the thing's other talks to change to, where it was opened
 * (「面试 · 计划」); across from that, 「记进笔记」 (the conversation saved as a page of the folder, as 规整 saves one,
 * note/Connect.tsx) and the way out on the Home. It is on the paper every conversation is on. Its turns are the
 * conversation's own; its words are written in the ask bar at its foot, which is the app's one bar drawn there
 * (PageLine.placeAsk), so it has no composer of its own. When it is the thing's main thread, Zirma's drafts of its
 * big picture and its plan are drawn under the turns that wrote them (ThreadDrafts.tsx). */
import { useContext, useMemo, useState, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Conversation } from "../../conversation/Conversation.tsx";
import { TalkHead, type TalkPlace } from "../../conversation/TalkHead.tsx";
import type { PageLine } from "../../shell/about.ts";
import type { TalkList } from "../../shell/TalksMenu.tsx";
import { CrashGuard } from "../../shell/Crash.tsx";
import { Icon } from "../../shell/icons.tsx";
import { useTell } from "../../shell/Tell.tsx";
import type { ChatProps } from "../../views/chats/Chats.tsx";
import { useNotesAddresses } from "../note/addresses.ts";
import { SaveCard, saveTalk } from "../note/Connect.tsx";
import { sheetFrame, type SheetPlace } from "./sheetFrame.ts";
import { ThreadDraftsContext } from "./ThreadDrafts.tsx";

/** What a conversation on the folder is drawn with (the Chats page's own, PageProps.chat). */
export type DeskTalk = Pick<ChatProps, "highlighted" | "pageTitle" | "automationTitle" | "onEvent" | "onView">;

/** Where 「记进笔记」 saves it: the notes' library, the pages the saving reads besides the conversation (what it was
 * about), what the page is first called after, and the page it goes under. */
export interface KeepTalk { library: string; pages: readonly NotePage[]; reads: string[]; name: string; parent: string | null }

export function TalkSheet({ id, title, place, talks, kind, sheet, foot, talk, line, keep, start, end }: {
  id: string;
  /** What it is called. */
  title: string;
  /** Where it was opened: the thing, and the page it was asked about. */
  place: TalkPlace;
  /** The thing's conversations, when there are others to change to. */
  talks: TalkList | null;
  /** On the Desk a sheet among the others; on the Home a page at its right. */
  kind: "desk" | "home";
  /** On the Desk: which side it stands on, whether it is in use or out of sight (「专注」), and a press inside it making
   * it the one in use. */
  sheet?: SheetPlace;
  /** Where the ask bar goes, at its foot, while it is the one asked in. */
  foot?: (place: HTMLDivElement | null) => void;
  talk: DeskTalk;
  line: PageLine | undefined;
  /** Where it is saved by 「记进笔记」; null while there is nowhere (no page to read with it). */
  keep: KeepTalk | null;
  /** At the head's right: the way out on the Home; on the Desk, the desk's own buttons when it stands at the right
   * (Desk.tsx). */
  end: ReactNode;
  /** Before its name, on the Desk when it stands at the left: the folder's name while the side is folded, and the two
   * names while only one shows. */
  start?: ReactNode;
}) {
  const notes = useNotesAddresses();
  const tell = useTell();
  const [saving, setSaving] = useState(false);
  const outside = useMemo(() => ({ quote: (text: string) => line?.bring({ text }) }), [line]);
  const thread = useContext(ThreadDraftsContext);
  const drafts = thread?.thread === id ? thread : null;
  const save = async (input: { title: string; parent: string | null; ask: string }) => {
    if (!keep) return;
    await saveTalk(notes, tell, { library: keep.library, conversation: id, pages: keep.reads, ...input }, () => {
      setSaving(false);
      tell.say({ text: t("notes.connect.saving", { title: input.title }) });
    });
  };
  const head = (
    <TalkHead title={title} place={place} talks={talks} lead={start}>
      {keep && <button type="button" className="dk-talk-keep" onClick={() => setSaving(true)}><Icon name="page" /><span>{t("desk.talk.keep")}</span></button>}
      {end}
    </TalkHead>
  );
  const body = (
    <>
      {head}
      <CrashGuard part="panel" resetKey={id}>
        <Conversation key={id} id={id} highlighted={talk.highlighted} slim suggestions={[]} pageTitle={talk.pageTitle} automationTitle={talk.automationTitle}
          onEvent={talk.onEvent} onView={talk.onView} onStarted={() => undefined} outside={outside} under={drafts?.under} said={drafts?.said} />
      </CrashGuard>
      <div className="dk-ask" ref={foot} />
      {saving && keep && (
        <SaveCard pages={keep.pages} active={{ scope: { title: keep.name, pages: keep.reads }, name: keep.name, parent: keep.parent, conversation: id }} into={null}
          onClose={() => setSaving(false)} onSave={save} />
      )}
    </>
  );
  if (kind === "home") return <section className="hm-talk dk-talk talk-paper" aria-label={t("desk.talk")}>{body}</section>;
  return (
    <section className="dk-sheet dk-talk talk-paper" aria-label={t("desk.talk")} {...(sheet ? sheetFrame(sheet) : {})}>
      {body}
    </section>
  );
}
