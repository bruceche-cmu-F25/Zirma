/** A conversation with Zirma on a long-term thing's folder (docs/design/workbench.md §16.17 6, 7; V2): on its desk, a
 * sheet of its own beside the sheet it was asked about; on its overview, a page of its own at the right. Its head says
 * it is a talk with Zirma and what about; across from that, 「记进笔记」 (the conversation saved as a page of the
 * folder, as 规整 saves one, note/Connect.tsx) and the way out (on the desk back into its tab, on the overview
 * closed). Its turns are the conversation's own; its words are written in the ask bar at its foot, which is the
 * app's one bar drawn there (PageLine.placeAsk), so it has no composer of its own. */
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Conversation } from "../../conversation/Conversation.tsx";
import type { PageLine } from "../../shell/about.ts";
import { CrashGuard } from "../../shell/Crash.tsx";
import { Icon } from "../../shell/icons.tsx";
import { useTell } from "../../shell/Tell.tsx";
import type { ChatProps } from "../../views/chats/Chats.tsx";
import { useNotesAddresses } from "../note/addresses.ts";
import { SaveCard } from "../note/Connect.tsx";

/** What a conversation on the folder is drawn with (the Chats page's own, PageProps.chat). */
export type DeskTalk = Pick<ChatProps, "highlighted" | "pageTitle" | "automationTitle" | "onEvent" | "onView">;

/** Where 「记进笔记」 saves it: the notes' library, the pages the saving reads besides the conversation (what it was
 * about), what the page is first called after, and the page it goes under. */
export interface KeepTalk { library: string; pages: readonly NotePage[]; reads: string[]; name: string; parent: string | null }

export function TalkSheet({ id, about, kind, sheet, foot, talk, line, keep, end }: {
  id: string;
  /** What it was asked about, by name; empty for nothing in particular. */
  about: string;
  /** On the desk a sheet among the others; on the overview a page at its right. */
  kind: "desk" | "overview";
  /** On the desk: which side it stands on, whether it is in use, and a press inside it making it so. */
  sheet?: { at: number; two: boolean; active: boolean; onUse(): void };
  /** Where the ask bar goes, at its foot, while it is the one asked in. */
  foot?: (place: HTMLDivElement | null) => void;
  talk: DeskTalk;
  line: PageLine | undefined;
  /** Where it is saved by 「记进笔记」; null while there is nowhere (no page to read with it). */
  keep: KeepTalk | null;
  /** The way out, at the head's right. */
  end: ReactNode;
}) {
  const notes = useNotesAddresses();
  const tell = useTell();
  const [saving, setSaving] = useState(false);
  const outside = useMemo(() => ({ quote: (text: string) => line?.bring({ text }) }), [line]);
  const save = async (input: { title: string; parent: string | null; ask: string }) => {
    if (!keep) return;
    const go = async () => {
      const answer = await notes.connectSave({ library: keep.library, conversation: id, pages: keep.reads, title: input.title, parent: input.parent, ...(input.ask.trim() ? { ask: input.ask.trim() } : {}) });
      if (!answer.ok) { tell.say({ text: t(`notes.connect.refused.${answer.reason}`) }); return; }
      setSaving(false);
      tell.say({ text: t("notes.connect.saving", { title: input.title }) });
    };
    await go().catch((error: unknown) => tell.failed(error, { retry: () => void go() }));
  };
  const head = (
    <header className="dk-talk-head">
      <Icon name="chat" />
      <span className="dk-talk-name"><b>{t("desk.talk")}</b>{about && <small>{t("desk.talk.about", { title: about })}</small>}</span>
      {keep && <button type="button" className="dk-talk-keep" onClick={() => setSaving(true)}><Icon name="page" /><span>{t("desk.talk.keep")}</span></button>}
      {end}
    </header>
  );
  const body = (
    <>
      {head}
      <CrashGuard part="panel" resetKey={id}>
        <Conversation key={id} id={id} highlighted={talk.highlighted} slim suggestions={[]} pageTitle={talk.pageTitle} automationTitle={talk.automationTitle}
          onEvent={talk.onEvent} onView={talk.onView} onStarted={() => undefined} outside={outside} />
      </CrashGuard>
      {foot && <div className="dk-ask" ref={foot} />}
      {saving && keep && (
        <SaveCard pages={keep.pages} active={{ scope: { title: keep.name, pages: keep.reads }, name: keep.name, parent: keep.parent, conversation: id }} into={null}
          onClose={() => setSaving(false)} onSave={save} />
      )}
    </>
  );
  if (kind === "overview") return <section className="ov-talk dk-talk" aria-label={t("desk.talk")}>{body}</section>;
  const { at = 0, two = false, active = false, onUse } = sheet ?? {};
  return (
    <section className="dk-sheet dk-talk" aria-label={t("desk.talk")} data-use={active || undefined} data-side={two ? (at ? "right" : "left") : undefined} style={{ order: at * 2 } as CSSProperties}
      onPointerDownCapture={onUse} onFocusCapture={onUse}>
      {body}
    </section>
  );
}
