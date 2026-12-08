/** What one thing waiting on the user, or one result to read, says in its card on Today, with what can be done about
 * it. It was the Inbox page's reading pane; the page is gone (docs/design/status-and-speech.md §6). */
import { useEffect, useRef } from "react";
import type { MailSnapshot } from "@zirma/module-mail/types";
import { useChanged } from "../../changed.ts";
import { useClient } from "../../client.tsx";
import { Linked, OutLink } from "../../markdown/Linked.tsx";
import { RunResult } from "../../conversation/RunResult.tsx";
import { Request } from "../../conversation/Request.tsx";
import type { PageLine } from "../../shell/about.ts";
import { kindColour, kindName, outcomeText, type InboxItem } from "../../shell/inbox.ts";
import { when } from "../../shell/Nav.tsx";
import { editionDate } from "../../shell/automationText.ts";
import { localTime } from "../../time.ts";
import "./result-reading.css";
import { intlLocale, t } from "../../i18n/index.ts";
import { quietly } from "../../failure.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { useAction } from "../../shell/useAction.ts";

/** Older mail notices can still be matched to their sending account by the outbound record's id. */
function reviewLink(payload: Record<string, unknown>, mail?: MailSnapshot) {
  const email = payload.module === "mail" && payload.action === "send";
  if (!email && payload.module !== "calendar") return null;
  let account = payload.account;
  if (typeof account !== "string" && email) account = mail?.sent?.find((sent) => sent.id === payload.outboundId)?.account;
  if (typeof account !== "string" || !/^[^\s@/]+@[^\s@/]+$/.test(account)) return null;
  const id = encodeURIComponent(account);
  return email
    ? { href: `https://mail.google.com/mail/u/${id}/#sent`, label: t("inbox.openSent") }
    : { href: `https://calendar.google.com/calendar/?authuser=${id}`, label: t("inbox.openCalendar") };
}

/** One thing, in full, with what can be done about it: what a waiting row, a result or the advice on 今天 opens into,
 * in a card over the page (Today.tsx; docs/design/status-and-speech.md §6). */
export function Detail({ item, onDone, onOpenConversation, conversationTitle, line, mail }: {
  item: InboxItem; mail?: MailSnapshot; onDone(message?: string): void; onOpenConversation(conversationId: string, runId?: string): void; conversationTitle?: string; line: PageLine;
}) {
  const api = useClient();
  const [error, setError] = useProblem();
  const { busy, act: perform } = useAction(setError);
  if (useChanged(item.id)) setError(null);
  // Another item, or none: the words in the bar were about the one before.
  const lineNow = useRef(line);
  lineNow.current = line;
  useEffect(() => () => { if (lineNow.current.about?.startsWith("inbox:")) lineNow.current.attach(null); }, [item.id]);

  const act = (action: () => Promise<string | undefined | void>) => void perform(async () => { const message = await action(); onDone(message ?? undefined); });
  const { proposal, run, notice, edition } = item;
  const acknowledge = async () => { if (notice) await api.acknowledge(notice.id); };
  const outbound = notice?.kind === "outbound" ? notice.payload : undefined;
  const providerLink = outbound && reviewLink(outbound, mail);

  return (
    <article className="inbox-detail" data-k={kindColour(item.kind)} aria-label={item.title}>
      <header className="inbox-detail-head">
        <h2><Linked text={edition?.name ?? item.title} /></h2>
        <p className="inbox-kind">
          {!edition && <span className="tag" data-k={kindColour(item.kind)}>{kindName(item.kind)}</span>}
          <time dateTime={item.at}>{edition ? `${editionDate(item.at)} · ${localTime(new Date(item.at))}` : when(item.at)}</time>
          {!edition && item.conversationId && conversationTitle && (
            <button type="button" className="link" onClick={() => onOpenConversation(item.conversationId!, item.runId ?? undefined)}>{t("inbox.from", { title: conversationTitle })}</button>
          )}
        </p>
      </header>
      {edition
        ? <RunResult key={edition.runId} runId={edition.runId} run={edition.run} preview={edition.preview} sections={edition.sections} reading />
        : (proposal?.revising ? proposal.summary : item.summary) && <p className="inbox-summary"><Linked text={proposal?.revising ? proposal.summary : item.summary} /></p>}

      {proposal && (
        <>
          <div className="card">
            <p className="card-label">{proposal.revising ? t("inbox.stepsWas", { n: proposal.steps.length }) : proposal.stale ? t("inbox.stepsStale") : t("inbox.steps", { n: proposal.steps.length })}</p>
            <ol className="proposal-steps">{proposal.steps.map((step, n) => (
              <li key={n}><Linked text={step.preview} />{step.detail && <pre className="step-detail"><Linked text={step.detail} /></pre>}</li>
            ))}</ol>
          </div>
          {proposal.revising ? (
            <>
              <p className="inbox-revising" role="status"><span className="working-label">{t("inbox.revisingShort")}</span></p>
              {proposal.revising.request && <p className="quiet small inbox-revising-asked">{t("inbox.revising", { request: proposal.revising.request })}</p>}
              <div className="inbox-actions">
                {proposal.conversationId && <button type="button" className="ghost" onClick={() => onOpenConversation(proposal.conversationId!, proposal.revising!.runId)}>{t("inbox.openConversation")}</button>}
                <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.decline(proposal.id).then(() => undefined))}>{t("common.no")}</button>
              </div>
            </>
          ) : proposal.stale ? (
            <>
              <p className="problem small">{t("inbox.staleWarn")}</p>
              <div className="inbox-actions">
                <button type="button" disabled={busy} onClick={() => act(() => api.revise(proposal.id, t("inbox.lookAgainText")).then(() => t("inbox.lookingAgain")))}>{t("inbox.lookAgain")}</button>
                <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.decline(proposal.id).then(() => undefined))}>{t("common.no")}</button>
              </div>
            </>
          ) : (
            <div className="inbox-actions">
              <button type="button" disabled={busy} onClick={() => act(() => api.accept(proposal.id).then(({ proposal: done }) => outcomeText(done)))}>
                {proposal.steps.length > 1 ? t("inbox.acceptN", { n: proposal.steps.length }) : t("inbox.accept")}
              </button>
              {/* What to change is said in the bar under the page; the new version then lands in this list. */}
              <button type="button" className="ghost" disabled={busy} aria-pressed={line.about === `inbox:change:${proposal.id}`} onClick={() => line.attach(line.about === `inbox:change:${proposal.id}` ? null : {
                key: `inbox:change:${proposal.id}`, label: t("inbox.revise"), placeholder: t("inbox.revisePlaceholder"),
                send: async (words) => { await line.revise(proposal.id, words, { id: proposal.id, title: proposal.title.slice(0, 200) }); onDone(t("inbox.revised")); },
              })}>{t("inbox.revise")}</button>
              <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.decline(proposal.id).then(() => undefined))}>{t("common.no")}</button>
            </div>
          )}
          {!proposal.revising && <p className="quiet small">{t("inbox.expires", { date: new Date(proposal.expiresAt).toLocaleDateString(intlLocale(), { month: "long", day: "numeric" }) })}</p>}
        </>
      )}

      {run?.request && (
        <>
          <Request key={run.request.id} run={run} request={run.request} showQuestion={false} onAnswered={() => onDone()} />
          <div className="inbox-actions">
            <button type="button" className="ghost" onClick={() => onOpenConversation(run.conversationId, run.id)}>{t("inbox.answerInConversation")}</button>
          </div>
        </>
      )}

      {notice && outbound && Array.isArray(outbound.previews) && outbound.previews.length > 1 && (
        <div className="card">
          <ol className="proposal-steps">{outbound.previews.map((preview, n) => <li key={n}><Linked text={String(preview)} /></li>)}</ol>
        </div>
      )}
      {notice && outbound && (
        <div className="inbox-actions">
          {providerLink && <OutLink href={providerLink.href}>{providerLink.label}</OutLink>}
          <button type="button" disabled={busy} onClick={() => act(() => api.acknowledge(notice.id).then(() => undefined))}>
            {t(outbound.state === "unknown" ? "inbox.checked" : "common.gotIt")}
          </button>
        </div>
      )}

      {notice?.kind === "run_interrupted" && (
        <div className="inbox-actions">
          <button type="button" disabled={busy} onClick={() => act(async () => { await api.resume(String(notice.payload.runId)); await api.acknowledge(notice.id); return t("inbox.resumed"); })}>{t("inbox.resume")}</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.acknowledge(notice.id).then(() => undefined))}>{t("common.no")}</button>
        </div>
      )}
      {notice?.kind === "run_result" && (
        <div className="inbox-actions">
          {edition && <button type="button" disabled={busy} onClick={() => act(acknowledge)}>{t("common.gotIt")}</button>}
          {item.conversationId && <button type="button" className={edition ? "ghost" : undefined} onClick={() => { if (!edition) quietly(acknowledge(), "receipt"); onOpenConversation(item.conversationId!, item.runId ?? undefined); }}>{t("inbox.openConversation")}</button>}
          {!edition && <button type="button" className={item.conversationId ? "ghost" : undefined} disabled={busy} onClick={() => act(acknowledge)}>{t("common.gotIt")}</button>}
        </div>
      )}
      {error && <p className="problem small" role="alert">{error}</p>}
    </article>
  );
}
