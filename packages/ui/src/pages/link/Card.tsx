/** One saved link, open: what the page says of itself, and what can be done with it. */
import { useCallback, useRef, useState } from "react";
import type { Area } from "@zirma/protocol";
import type { Clip, ClipState, LinkOp, Topic } from "@zirma/module-links/types";
import { classify } from "@zirma/module-links/url";
import { topicChain, topicTree } from "@zirma/module-links/tree";
import { playbackTime } from "./playback.ts";
import { t, type Key } from "../../i18n/index.ts";
import { FiledByZirma } from "./LinkAutoFile.tsx";
import { SiteIcon, linkFileUrl } from "./linkControls.tsx";
import { LinkDeleteDialog, onDeleteKey } from "./LinkDeleteDialog.tsx";
import { OutLink } from "../../markdown/Linked.tsx";
import { Icon } from "../../shell/icons.tsx";
import { copyText, useCopyFeedback } from "../../shell/CopyButton.tsx";
import { when } from "../../shell/Nav.tsx";
import { useRun } from "../../shell/useRun.ts";
import { platformName, WHY, STATES, GLYPH, cardTitle } from "./model.tsx";
import { TopicPick } from "./TopicPick.tsx";
import { Menu } from "./LinksTree.tsx";
import { Select } from "../../shell/Select.tsx";
import { UsedIn, useUsedIn } from "../../shell/UsedIn.tsx";

export function Card({ clip, topics, areas, open, fresh, onOpen, onError, onOpenPage }: {
  clip: Clip; topics: Topic[]; areas: Area[]; open: boolean; fresh: boolean; onOpen(): void; onError(problem: unknown): void;
  /** Open, the card says which pages of the notes use the link (notes-links-chats.md §6); this opens one. */
  onOpenPage?(id: string): void;
}) {
  const { busy, run } = useRun<LinkOp>(onError);
  const [confirming, setConfirming] = useState(false);
  const [failedCover, setFailedCover] = useState<string>();
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [copied, setCopied] = useCopyFeedback();
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const copyLabel = copied === "copied" ? t("conv.copied") : copied === "manual" ? t("conv.copyManually") : t("links.copy");
  const mainButton = useRef<HTMLButtonElement>(null);
  const coverUrl = linkFileUrl(clip.cover);
  const used = useUsedIn(open && onOpenPage ? clip.url : null);
  const topic = topics.find((candidate) => candidate.id === clip.topicId);
  const area = areas.find((candidate) => candidate.id === topic?.area);
  const untitled = clip.titleSource === "url";
  const title = cardTitle(clip);
  const looking = untitled && clip.fetch === "pending";
  // A Xiaohongshu note's cover is its own first picture, which stands upright.
  const tall = clip.platform === "xiaohongshu" && !!clip.cover && clip.cover !== failedCover;
  // Where it is: the platform when it is a known one, then who or which site, then when it was saved.
  const platform = platformName(clip.platform);
  const site = platform && (clip.site === classify(clip.url).host || clip.site.toLowerCase() === clip.platform) ? undefined : clip.site;
  const source = [platform, clip.author ?? site].filter(Boolean).join(" · ");
  const saved = when(clip.savedAt);
  const stateName = (state: ClipState) => clip.type === "video" && state === "unread" ? t("links.watchLater") : t(`links.state.${state}` as Key);
  const update = (patch: Record<string, unknown>) => run("link.update", { id: clip.id, patch });
  const editTitle = () => setTitleDraft(untitled ? "" : clip.title);
  const finishTitle = () => { setTitleDraft(null); mainButton.current?.focus(); };
  const saveTitle = () => {
    if (!titleDraft?.trim() || busy) return;
    void run("link.update", { id: clip.id, patch: { title: titleDraft.trim() } }, finishTitle);
  };
  return (
    <li className="lk-card" data-video={clip.type === "video" || undefined} data-cover={tall ? "tall" : undefined} data-open={open || undefined} data-fresh={fresh || undefined} data-k={area?.k ?? "gray"}>
      <button type="button" className="lk-main" ref={mainButton} onClick={() => { setTitleDraft(null); onOpen(); }} aria-expanded={open} aria-keyshortcuts="Delete Backspace"
        onKeyDown={(event) => onDeleteKey(event, () => !busy && setConfirming(true))}>
        <span className="lk-cover">
          {clip.cover && clip.cover !== failedCover
            ? <img src={coverUrl} alt="" loading="lazy" decoding="async" onError={() => setFailedCover(clip.cover)} />
            : <svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH[clip.type]}</svg>}
          {clip.durationSeconds && <span className="lk-runtime">{playbackTime(clip.durationSeconds)}</span>}
        </span>
        <span className="lk-text">
          <span className="lk-title" data-quiet={untitled || undefined}>{title}</span>
          <span className="lk-where">
            {clip.icon && <SiteIcon icon={clip.icon} fallback={null} />}
            <span className="lk-source" title={source}>
              {platform && clip.author ? <><span className="lk-platform">{platform} · </span>{clip.author}</> : source}
            </span>
            <span className="lk-saved-at"> · {saved}</span>
          </span>
          {clip.note && <span className="lk-note">{clip.note}</span>}
          <span className="lk-foot">
            {/* Open, the card's controls show its category and whether it was read: the foot does not say them twice. */}
            {!open && topic && <span className="tag">{topic.name}</span>}
            {!open && <span className="lk-state" data-s={clip.state}><i />{stateName(clip.state)}</span>}
            {looking && <span className="lk-looking"><span className="pulse" />{t("links.looking")}</span>}
            {clip.byZirma && <span className="by">{t("links.byZirma")}</span>}
          </span>
        </span>
      </button>
      {!open && <button type="button" className="lk-card-delete" disabled={busy} aria-label={t("links.deleteNamed", { title })}
        title={t("links.remove")} onClick={() => setConfirming(true)}><Icon name="trash" /></button>}
      {open && (
        <div className="lk-more">
          {clip.description && <p className="lk-desc"><span>{t("links.pageSays")}</span>{clip.description}</p>}
          {onOpenPage && <UsedIn pages={used} onOpen={onOpenPage} />}
          {clip.filedByZirma && topic && <FiledByZirma path={topicChain(topicTree(topics), topic.id).map((step) => step.name).join(" › ")} busy={busy} onPutBack={() => update({ topicId: "" })} />}
          {untitled && !looking && (
            <div className="lk-hint">
              <span>{t(clip.fetch === "failed" ? WHY[clip.fetchError ?? ""] ?? "links.why.other" : "links.noTitle")}</span>
              <button type="button" className="lk-btn quiet" disabled={busy} onClick={() => run("link.refetch", { id: clip.id })}>{t("links.retry")}</button>
            </div>
          )}
          {titleDraft !== null && (
            <form className="lk-title-form" onSubmit={(event) => { event.preventDefault(); saveTitle(); }}>
              <label>{t("links.title.label")}
                <input autoFocus maxLength={300} value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); finishTitle(); } }} />
              </label>
              <button type="submit" className="lk-btn solid" disabled={busy || !titleDraft.trim()}>{t("links.title.save")}</button>
              <button type="button" className="lk-btn quiet" disabled={busy} onClick={finishTitle}>{t("common.cancel")}</button>
            </form>
          )}
          <div className="lk-acts">
            <OutLink className="lk-btn solid" href={clip.url}>{t("links.open")} ↗</OutLink>
            <button type="button" className="lk-icon-btn lk-copy" data-done={copied ?? undefined} aria-label={copyLabel} title={copyLabel}
              onClick={() => void copyText(clip.url).then(setCopied)}>
              <Icon name={copied === "copied" ? "check" : "copy"} />
              <span className="sr-only" role="status">{copied ? copyLabel : ""}</span>
            </button>
            <span className="lk-end">
              <Select className="lk-pick" value={clip.state} disabled={busy} label={t("links.state.of")}
                icon={<i className="lk-dot" data-s={clip.state} />}
                options={STATES.map((state) => ({ value: state, label: stateName(state) }))} onChange={(state) => update({ state })} />
              <TopicPick topics={topics} areas={areas} value={clip.topicId ?? ""} disabled={busy} label={t("links.topic.of", { title })} onPick={update} />
              <span className="lk-more-wrap">
                <button type="button" className="lk-icon-btn" aria-label={t("links.more")} title={t("links.more")} aria-expanded={menu} disabled={busy}
                  // While the menu is open a press here only closes it: the menu's own click-away must not close it first
                  // for this click to open it again.
                  onMouseDown={(event) => { if (menu) event.stopPropagation(); }} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
                {menu && <Menu onClose={closeMenu}>
                  {titleDraft === null && <button type="button" role="menuitem" onClick={() => { closeMenu(); editTitle(); }}>{t(untitled ? "links.title.add" : "links.title.edit")}</button>}
                  {!untitled && clip.fetch === "failed" && <button type="button" role="menuitem" onClick={() => { closeMenu(); void run("link.refetch", { id: clip.id }); }}>{t("links.preview.retry")}</button>}
                  <button type="button" role="menuitem" className="danger" onClick={() => { closeMenu(); setConfirming(true); }}>{t("links.remove")}</button>
                </Menu>}
              </span>
            </span>
          </div>
        </div>
      )}
      {confirming && <LinkDeleteDialog title={title} onCancel={() => setConfirming(false)}
        onDelete={() => { setConfirming(false); void run("link.remove", { id: clip.id }); }} />}
    </li>
  );
}
