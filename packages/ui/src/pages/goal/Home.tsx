/** A long-term thing's Home (docs/design/desk.md v0.3 §2, §3, §14): what opening its folder shows first, a plain page
 * of the app with no picture and no colour of its own (§3.4). At the top the thing's name and, if the user wrote one,
 * what it is for; under it 「上次打开」, one line saying what the Desk was left with and the way back to it
 * (「接着做」), only once the Desk has been used; then the materials the user keeps here. In this first step those are
 * still the components of the folder's cover page (Cover.tsx `CoverCards`); the next step makes them a shelf, single
 * lines and opened pieces the user arranges (§3.2). Nothing counts down and nothing is scored (§13).
 *
 * At the head's right, 「N 段对话」: the conversations about the thing as a whole; one picked, or a question asked in the
 * bar under the page, opens at the Home's right (Inside.tsx).
 *
 * Nothing here is kept or asked of a model: 「上次打开」 reads what is out on the Desk as this device keeps it
 * (onDesk.ts), and the materials are the cover's. */
import { useState, type ReactNode } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { type TalkList, TalksMenu } from "../../shell/TalksMenu.tsx";
import { dayOf } from "../note/notesModel.ts";
import { nameOf, ThingGlyph } from "./names.tsx";
import { besideOf, inUse, isTalk, isWeb, usedAt, type OnDesk } from "./onDesk.ts";
import "./home.css";

/** What the cover's cards are handed by the Home they stand on. */
export interface HomeHands {
  /** At the right of the head: where 「摆桌子」 goes. */
  arrange: HTMLElement | null;
  /** The Home itself, still however far it is scrolled: what lies over it (the cover's history) is put here. */
  over: HTMLElement | null;
}

export function Home({ thing, line, desk, titles, talkName, status, lead, onResume, talks, cards }: {
  thing: GoalSummary;
  /** What the thing is for: the user's sentence; empty while they have not written one. */
  line: string;
  /** What is out on the Desk, as this device keeps it. */
  desk: OnDesk;
  titles: ReadonlyMap<string, NotePage>;
  /** A conversation's name, for one left in use on the Desk. */
  talkName(id: string): string;
  /** What a talk about several pages is doing (the side's `status`), said over the page. */
  status: ReactNode;
  /** Before the name: the folder's, the way to its pages, while its side is folded away. */
  lead: ReactNode;
  /** To the Desk, as it was left. */
  onResume(): void;
  /** The conversations about the thing as a whole; null while there are none. */
  talks: TalkList | null;
  /** The cover's components, as cards. */
  cards(hands: HomeHands): ReactNode;
}) {
  const [over, setOver] = useState<HTMLDivElement | null>(null);
  const [arrange, setArrange] = useState<HTMLSpanElement | null>(null);
  return (
    <div className="hm" data-k={thing.hue} ref={setOver}>
      {/* The folder's name while the side is folded away, where it stands on the Desk (in the head row of the page at
          the left), over the page, taking no room: the title stands where a page's title does on the Desk, so going
          between the two moves nothing up or down (the user, 2026-12-16). */}
      {lead && <div className="hm-strip">{lead}</div>}
      {status}
      <div className="hm-scroll">
        <div className="hm-in">
          <header className="hm-head">
            <div className="hm-title">
              <h1>{thing.name}</h1>
              {line && <p>{line}</p>}
            </div>
            <span className="hm-right">
              {talks && <TalksMenu talks={talks} what={t("home.talks.what")} className="chip hm-talks"><Icon name="chat" /><span>{t("home.talks", { n: talks.list.length })}</span></TalksMenu>}
              <span className="ov-tools" ref={setArrange} />
            </span>
          </header>
          <Last desk={desk} at={usedAt(thing.id)} titles={titles} talkName={talkName} onResume={onResume} />
          {cards({ arrange, over })}
        </div>
      </div>
    </div>
  );
}

/** 「上次打开」: what was in use on the Desk when it was left, what stood beside it, when the Desk was last in use, and
 * 「接着做」. Nothing while the Desk has not been used (§2: no empty row). */
function Last({ desk, at, titles, talkName, onResume }: { desk: OnDesk; at: number | null; titles: ReadonlyMap<string, NotePage>; talkName(id: string): string; onResume(): void }) {
  const used = inUse(desk);
  if (!used) return null;
  const next = besideOf(desk);
  const name = (thing: string) => nameOf(thing, titles.get(thing), desk.web, talkName);
  const page = isWeb(used) || isTalk(used) ? undefined : titles.get(used);
  const when = at === null ? null : dayOf(at);
  return (
    <section className="hm-last" aria-label={t("home.last")}>
      <span className="hm-last-label"><Icon name="clock" />{t("home.last")}</span>
      <span className="hm-last-at">
        <ThingGlyph thing={used} known={page} />
        <b>{name(used)}</b>
        {next && <small>{t("home.with", { title: name(next) })}</small>}
      </span>
      {when && <small className="hm-last-when">{when.day === "today" ? t("home.today", { at: when.at }) : when.at}</small>}
      <button type="button" className="hm-go" onClick={onResume}>{t("home.go")}<Icon name="forward" /></button>
    </section>
  );
}
