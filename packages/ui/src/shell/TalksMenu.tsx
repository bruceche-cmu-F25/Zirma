/** 「N 段对话」 and the list it opens, newest first (docs/design/workbench.md §16.17 3 on a thing's overview, §16.18 4
 * on a page on its desk; talk-views.md §2.1 1 beside a conversation's name): one picked is opened where the place it
 * stands in opens a conversation, and 「新对话」 at the foot, where the place can start one, empties it for the next
 * question. A press elsewhere or Esc shuts the list. The button's look and words are the place's own. */
import type { ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import type { PageTalk } from "./pageTalks.ts";
import { ago } from "./talkTime.ts";
import { useMenu } from "./useMenu.ts";
import "./talks-menu.css";

export interface TalkList { list: readonly PageTalk[]; current: string | null; open(id: string): void }

export function TalksMenu({ talks, what, className, onFresh, fresh, children }: {
  talks: TalkList;
  /** What the list is, said to a screen reader and under the pointer. */
  what: string;
  /** The button's class: the place's own look. */
  className: string;
  /** Starts a new conversation here: 「新对话」 at the list's foot. */
  onFresh?(): void;
  /** What that is called there, when it is something else (a theme's main thread: 「重新开始」). */
  fresh?: string;
  children: ReactNode;
}) {
  const { open, at, toggle, shut } = useMenu();
  return (
    <span className="nt-menu-wrap talks-menu-wrap" ref={at}>
      <button type="button" className={className} aria-expanded={open} onClick={toggle} title={what}>{children}</button>
      {open && (
        <div className="nt-menu talks-menu" role="menu" aria-label={what}>
          {talks.list.map((one) => (
            <button type="button" role="menuitem" key={one.id} aria-current={one.id === talks.current || undefined} onClick={() => { shut(); talks.open(one.id); }}>
              <span>{one.title || t("desk.talk")}</span><small>{ago(one.updatedAt)}</small>
            </button>
          ))}
          {onFresh && (
            <button type="button" role="menuitem" className="talks-menu-fresh" aria-current={talks.current === null || undefined} onClick={() => { shut(); onFresh(); }}>
              <Icon name="plus" /><span>{fresh ?? t("conv.new")}</span>
            </button>
          )}
        </div>
      )}
    </span>
  );
}
