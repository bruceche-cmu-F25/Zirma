/** One saved link, open: what the page says of itself, and what can be done with it. */
import { useRef, useState } from "react";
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
import { when } from "../../shell/Nav.tsx";
import { useRun } from "../../shell/useRun.ts";
import { platformName, WHY, STATES, GLYPH, cardTitle } from "./model.tsx";
import { TopicPick } from "./TopicPick.tsx";

export function Card({ clip, topics, areas, open, fresh, onOpen, onError, onKeep }: {
  clip: Clip; topics: Topic[]; areas: Area[]; open: boolean; fresh: boolean; onOpen(): void; onError(problem: unknown): void;
  /** 「记成笔记」: a page of the notes made from this link (links-notes.md §3); absent without the notes. */
  onKeep?(): void;
}) {
  const { busy, run } = useRun<LinkOp>(onError);
  const [confirming, setConfirming] = useState(false);
  const [failedCover, setFailedCover] = useState<string>();
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const coverUrl = linkFileUrl(clip.cover);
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
            {topic && <span className="tag">{topic.name}</span>}
            <span className="lk-state" data-s={clip.state}><i />{stateName(clip.state)}</span>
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
            {onKeep && <button type="button" className="lk-btn" disabled={busy} onClick={onKeep}>{t("links.keepNote")}</button>}
            {STATES.map((state) => (
              <button type="button" key={state} className="lk-btn" aria-pressed={clip.state === state} disabled={busy} onClick={() => update({ state })}>{stateName(state)}</button>
            ))}
            <TopicPick topics={topics} areas={areas} value={clip.topicId ?? ""} disabled={busy} label={t("links.topic.of", { title })} onPick={update} />
            {titleDraft === null && <button type="button" className="lk-btn quiet" disabled={busy} onClick={editTitle}>{t(untitled ? "links.title.add" : "links.title.edit")}</button>}
            {!untitled && clip.fetch === "failed" && <button type="button" className="lk-btn quiet" disabled={busy} onClick={() => run("link.refetch", { id: clip.id })}>{t("links.preview.retry")}</button>}
            <span className="grow" />
            <button type="button" className="lk-btn quiet" disabled={busy} onClick={() => setConfirming(true)}>{t("links.remove")}</button>
          </div>
        </div>
      )}
      {confirming && <LinkDeleteDialog title={title} onCancel={() => setConfirming(false)}
        onDelete={() => { setConfirming(false); void run("link.remove", { id: clip.id }); }} />}
    </li>
  );
}
