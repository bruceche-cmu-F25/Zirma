/** 「N 段对话」 and the list it opens, newest first (docs/design/workbench.md §16.17 3 on a thing's overview, §16.18 4
 * on a page on its desk): one picked is opened where the place it stands in opens a conversation. A press elsewhere or
 * Esc shuts the list. The button's look and words are the place's own. */
import type { ReactNode } from "react";
import { t } from "../i18n/index.ts";
import type { PageTalk } from "./pageTalks.ts";
import { ago } from "./talkTime.ts";
import { useMenu } from "./useMenu.ts";

export interface TalkList { list: readonly PageTalk[]; current: string | null; open(id: string): void }

export function TalksMenu({ talks, what, className, children }: {
  talks: TalkList;
  /** What the list is, said to a screen reader and under the pointer. */
  what: string;
  /** The button's class: the place's own look. */
  className: string;
  children: ReactNode;
}) {
  const { open, at, toggle, shut } = useMenu();
  return (
    <span className="nt-menu-wrap" ref={at}>
      <button type="button" className={className} aria-expanded={open} onClick={toggle} title={what}>{children}</button>
      {open && (
        <div className="nt-menu talks-menu" role="menu" aria-label={what}>
          {talks.list.map((one) => (
            <button type="button" role="menuitem" key={one.id} aria-current={one.id === talks.current || undefined} onClick={() => { shut(); talks.open(one.id); }}>
              <span>{one.title || t("desk.talk")}</span><small>{ago(one.updatedAt)}</small>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
