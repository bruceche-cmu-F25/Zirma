/** The head of a conversation with Zirma, the same wherever one is open (docs/design/talk-views.md §2.1 1, V1): Zirma's
 * panel beside a page, a talk on a goal's desk or its Home, the Chats page. What the conversation is called (a new
 * one says so); beside it a ⌄ while the place has more than this one, to change to another or start anew; under it the
 * place it was opened, with that page's icon, and the pages of the notes it is used in; across from it the place's own
 * buttons. No rule under it: the turns fade out under the head (`.talk-paper .turns`). */
import type { ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { Icon, type IconName } from "../shell/icons.tsx";
import { TalksMenu, type TalkList } from "../shell/TalksMenu.tsx";

/** Where a conversation was opened: the page's icon and its name, the thing's first (「笔记 · 学习计划」). */
export interface TalkPlace { icon: IconName; text: string }

export type TalkChoice = TalkList & { fresh?(): void; freshName?: string };

export function TalkHead({ title, place, used, talks, lead, children }: {
  title: string;
  place?: TalkPlace | null;
  /** The pages of the notes it is used in (shell/UsedIn.tsx), under where it was opened. */
  used?: ReactNode;
  /** The place's conversations, when there is more than one to change to; `fresh` adds 「新对话」 at the foot, or what
   * `freshName` calls it. */
  talks?: TalkChoice | null;
  /** Before the name: Zirma's figure in the panel, the way back to the list on a narrow Chats page. */
  lead?: ReactNode;
  /** Across from the name: the place's own buttons. */
  children?: ReactNode;
}) {
  const name = <><b className="talk-head-title">{title}</b>{talks && <Icon name="down" />}</>;
  return (
    <header className="talk-head">
      {lead}
      <div className="talk-head-name">
        {talks
          ? <TalksMenu talks={talks} what={t("talk.switch")} className="talk-head-pick" onFresh={talks.fresh} fresh={talks.freshName}>{name}</TalksMenu>
          : <span className="talk-head-pick">{name}</span>}
        {place && <small className="talk-head-place"><Icon name={place.icon} /><span>{place.text}</span></small>}
        {used}
      </div>
      {children && <div className="talk-head-tools">{children}</div>}
    </header>
  );
}
