/** A long-term thing's overview (docs/design/workbench.md §16.17; V1): what opening its folder shows first, and what
 * follows the whole thing, kept apart from the desk where the work is done. A plain page of the app: no tabs, no
 * folder's colour behind it. At the top the thing's name and what it is for, with how many days are left
 * to its deadline and 「摆桌子」 across from them; then cards: 「接着」, what the desk was left with and the way back to it, and how far along the thing is
 * (Progress.tsx); then the components of its cover (Cover.tsx `CoverCards`), each a card, in the page's order. Every
 * row has the same columns, three on a wide page, two, then one.
 *
 * At the head's right, 「N 段对话」 (§16.17 2): the conversations about the thing as a whole, begun on its overview;
 * one picked opens at the overview's right (OpenDesk.tsx), as a question asked in the bar under it does.
 *
 * Nothing here is kept or asked of a model: 「接着」 reads what is out on the desk as this device keeps it
 * (onDesk.ts), and the cards are the cover's. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PageTalk } from "../../shell/pageTalks.ts";
import { ago } from "../../shell/talkTime.ts";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { useWidgetWorld } from "../note/widgets/world.ts";
import { snapshotOf } from "../../modules.ts";
import { localDate } from "../../time.ts";
import { daysLeft } from "./benchHands.ts";
import { beside, inUse, isWeb, type OnDesk } from "./onDesk.ts";
import { Progress } from "./Progress.tsx";
import "./overview.css";

/** What the cover's cards are handed by the overview they stand on. */
export interface OverviewHands {
  /** At the right of the head: where 「摆桌子」 goes. */
  arrange: HTMLElement | null;
  /** The overview itself, still however far it is scrolled: what lies over it (the cover's history) is put here. */
  over: HTMLElement | null;
}

/** The conversations about the thing as a whole, and the one open at the overview's right. */
export interface OverviewTalks { list: readonly PageTalk[]; current: string | null; open(id: string): void }

export function Overview({ thing, line, desk, titles, status, onResume, talks, cards }: {
  thing: GoalSummary;
  /** What the thing is for, with its deadline: the user's sentence; empty while they have not said. */
  line: string;
  /** What is out on the desk, as this device keeps it. */
  desk: OnDesk;
  titles: ReadonlyMap<string, NotePage>;
  /** What a talk about several pages is doing (the side's `status`), said over the page. */
  status: ReactNode;
  /** To the desk, as it was left. */
  onResume(): void;
  /** The conversations about the thing as a whole; null while there are none. */
  talks: OverviewTalks | null;
  /** The cover's components, as cards. */
  cards(hands: OverviewHands): ReactNode;
}) {
  const [over, setOver] = useState<HTMLDivElement | null>(null);
  const [arrange, setArrange] = useState<HTMLSpanElement | null>(null);
  const today = snapshotOf(useWidgetWorld(), "todo")?.today ?? localDate();
  const left = daysLeft(thing.deadline, today);
  return (
    <div className="ov" data-k={thing.hue} ref={setOver}>
      {status}
      <div className="ov-scroll">
        <div className="ov-in">
          <header className="ov-head">
            <div className="ov-title">
              <h1>{thing.name}</h1>
              {line ? <p>{line}</p> : <p className="ov-quiet">{t("goals.obj.none")}</p>}
            </div>
            <span className="ov-right">
              {talks && <Talks talks={talks} />}
              {left !== null && <span className="ov-left" data-late={left < 0 || undefined}>{left < 0 ? t("desk.progress.late", { n: -left }) : left === 0 ? t("desk.progress.today") : t("desk.progress.left", { n: left })}</span>}
              <span className="ov-tools" ref={setArrange} />
            </span>
          </header>
          <div className="ov-top">
            <Next desk={desk} titles={titles} onResume={onResume} />
            <Progress goal={thing} />
          </div>
          {cards({ arrange, over })}
        </div>
      </div>
    </div>
  );
}

/** 「N 段对话」 and the list it opens, newest first: one picked opens at the overview's right. A press elsewhere or Esc
 * shuts the list. */
function Talks({ talks }: { talks: OverviewTalks }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (down: PointerEvent) => { if (!at.current?.contains(down.target as Node)) setOpen(false); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [open]);
  return (
    <span className="nt-menu-wrap ov-talks" ref={at}>
      <button type="button" className="chip ov-talks-btn" aria-expanded={open} onClick={() => setOpen((was) => !was)} title={t("ov.talks.what")}>
        <Icon name="chat" /><span>{t("ov.talks", { n: talks.list.length })}</span>
      </button>
      {open && (
        <div className="nt-menu ov-talks-menu" role="menu" aria-label={t("ov.talks.what")}>
          {talks.list.map((one) => (
            <button type="button" role="menuitem" key={one.id} aria-current={one.id === talks.current || undefined} onClick={() => { setOpen(false); talks.open(one.id); }}>
              <span>{one.title || t("desk.talk")}</span><small>{ago(one.updatedAt)}</small>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** 「接着」: what was in use on the desk when it was left, what stood beside it and when it was last written in, and
 * the way back to it. With nothing in the desk's middle it says how many things are out there; with nothing out at
 * all, how a page comes to the desk. */
function Next({ desk, titles, onResume }: { desk: OnDesk; titles: ReadonlyMap<string, NotePage>; onResume(): void }) {
  const used = inUse(desk), next = beside(desk);
  const name = (thing: string) => (isWeb(thing) ? desk.web?.[thing]?.title || hostOf(desk.web?.[thing]?.url ?? thing) : titles.get(thing)?.title ?? thing.slice(thing.lastIndexOf("/") + 1));
  const label = <p className="ov-label"><Icon name="play" />{t("ov.next")}</p>;
  if (!used) {
    return (
      <section className="ov-card ov-next" aria-label={t("ov.next")}>
        {label}
        {desk.row.length
          ? <><p className="ov-next-at">{t("ov.next.out", { n: desk.row.length })}</p><button type="button" className="nt-btn nt-pri ov-go" onClick={onResume}><Icon name="desk" />{t("ov.next.desk")}</button></>
          : <><p className="ov-next-at ov-quiet">{t("ov.next.none")}</p><p className="ov-next-sub">{t("ov.next.noneHint")}</p></>}
      </section>
    );
  }
  const page = isWeb(used) ? undefined : titles.get(used);
  const when = page && dayOf(page.mtime);
  const meta = [when && (when.day === "today" ? t("ov.today", { at: when.at }) : when.at), next && t("ov.next.beside", { title: name(next) })].filter(Boolean).join(" · ");
  return (
    <section className="ov-card ov-next" aria-label={t("ov.next")}>
      {label}
      <p className="ov-next-at">
        {isWeb(used) ? <Icon name="globe" /> : <PageGlyph name={page?.icon} size={18} />}
        <span>{name(used)}</span>
      </p>
      {isWeb(used) ? <p className="ov-next-sub">{hostOf(desk.web?.[used]?.url ?? used)}</p> : page?.first ? <p className="ov-next-sub">{page.first}</p> : null}
      {meta && <p className="ov-next-meta">{meta}</p>}
      <button type="button" className="nt-btn nt-pri ov-go" onClick={onResume}><Icon name="forward" />{t("ov.next.go")}</button>
    </section>
  );
}
