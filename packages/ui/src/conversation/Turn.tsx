/** One turn of a conversation: the message, its reply as it is written, the steps it took, what it changed and what
 * it spent; with the versions of the last one, and a message still on its way. */
import { memo, useLayoutEffect, useState } from "react";
import type { CoreEvent, FileInfo, Run } from "@zirma/protocol";
import { runIs } from "@zirma/protocol";
import { useLiveDoing, useLiveText } from "../live.ts";
import { useClient } from "../client.tsx";
import { pointTurn } from "../shell/turnHover.ts";
import { Logo, modelMark } from "../brand/Logo.tsx";
import { t } from "../i18n/index.ts";
import { describeReceipt, listedReceipts, memoryReceipt } from "./receipts.ts";
import { KeptReceipt } from "./KeptReceipt.tsx";
import { RunFailure } from "./RunFailure.tsx";
import { MessageBubble, MessageEditor } from "./MessageBubble.tsx";
import { exactTime } from "../shell/talkTime.ts";
import { ReadAloud } from "../speech/ReadAloud.tsx";
import { ConversationReply } from "./ConversationReply.tsx";
import { Markdown } from "../markdown/Markdown.tsx";
import { CopyButton } from "../shell/CopyButton.tsx";
import { usePutIn } from "../shell/putIn.ts";
import { useTransient } from "../transient.ts";
import { Icon } from "../shell/icons.tsx";
import { SentFiles, AskedAbout, SentLinks } from "./attach.tsx";
import type { SentTurn } from "./sentTurn.ts";
import { useProblem } from "../shell/Problem.tsx";
import { useNow } from "../shell/useNow.ts";
import { HandOffCard } from "./HandOff.tsx";
import { compact, dollars, handOffs, num, phase, shownViews, spent, spentLines, steps, took, type Step } from "./turnFacts.ts";
import { PERMISSION_ANSWER, Request } from "./Request.tsx";
import { useAction } from "../shell/useAction.ts";
import { Fold } from "./Fold.tsx";

/** A command as a step: the command itself, how it ended, and what it printed, folded away. */
function CommandStep({ step }: { step: Step }) {
  const ended = step.status === "done" || step.status === "failed";
  const how = !ended ? null : step.exit === null || step.exit === undefined ? t("cmd.stopped") : step.exit === 0 ? null : t("cmd.exit", { code: step.exit });
  const line = (
    <>
      <span aria-hidden="true">{STEP_MARK[step.status] ?? "·"}</span> <code className="step-command">{step.about}</code>
      {(how || step.ms !== undefined) && <span className="step-end">{[how, step.ms !== undefined ? took(step.ms) : null].filter(Boolean).join(" · ")}</span>}
    </>
  );
  if (!step.output) return <li data-status={step.status}>{line}</li>;
  return (
    <li data-status={step.status}>
      <Fold className="step-output" head={line}><pre>{step.output}</pre></Fold>
    </li>
  );
}

/** More steps than this, and a turn's steps fold under one line once it is done: its reply is what is read then. */
const STEPS_SHOWN = 6;

/** A turn's steps, one a line. Many of them fold under a line that counts them (and those that did not go through):
 * open while the turn works, shut once it is done, and as the reader leaves it after that. */
function Steps({ steps, working }: { steps: Step[]; working: boolean }) {
  const list = (
    <ol className="steps" aria-label={t("run.steps")}>
      {steps.map((step) => step.command ? <CommandStep key={step.id} step={step} /> : (
        <li key={step.id} data-status={step.status}><span aria-hidden="true">{STEP_MARK[step.status] ?? "·"}</span> {step.label}{step.about ? `：${step.about}` : ""}</li>
      ))}
    </ol>
  );
  if (steps.length <= STEPS_SHOWN) return list;
  const failed = steps.filter((step) => step.status === "failed").length;
  return (
    <Fold className="steps-fold" open={working} head={<>
      <span>{t("run.stepCount", { n: steps.length })}</span>
      {failed > 0 && <span className="steps-failed">{t("run.stepsFailed", { n: failed })}</span>}
      <Icon name="down" />
    </>}>{list}</Fold>
  );
}

/** `interrupted`: let through, and the run ended before the engine said how it went (core gate.ts). */
const STEP_MARK: Record<string, string> = { started: "…", done: "✓", failed: "✗", declined: "—", interrupted: "?" };

/** The last turn's versions (docs/design/chat-regenerate.md): whether it can be regenerated or edited now, and its
 * versions oldest first when there is more than one, with whether switching is open (nothing is running). */
export interface TurnVersions { again: boolean; group: Run[]; canSwitch: boolean }
/** Opens a page a run put a link to, and names it in the current language. */
export interface TurnLinks { open(module: string, view: string): void; title(key: string): string | undefined }

/** One turn. It follows its own reply as it is written (live.ts), so a word arriving redraws this turn and no other;
 * `onGrow` says the reply got longer, for the list to keep its end in view. */

/** `pause`: the time over the turn, when the talk paused before it (notes-agent.md §3.1b). */
export const Turn = memo(function Turn({ run, receipts, activity, files, highlighted, askedOn, startedBy, latest, unread, held, versions, pause, links, onGrow }: { run: Run; unread: boolean; receipts: CoreEvent[]; activity: CoreEvent[]; files?: FileInfo[]; highlighted: boolean; askedOn?: string; startedBy?: string; latest: boolean; held: boolean; versions?: TurnVersions; pause?: string; links?: TurnLinks; onGrow(): void }) {
  const api = useClient();
  // The stream ends a moment before the finished reply loads. The words stay up for that moment, so the reply does
  // not empty and fill again.
  const live = useLiveText(run.id, runIs(run.state, "going"));
  useLayoutEffect(() => { if (live !== undefined) onGrow(); }, [live, onGrow]);
  const [error, setError] = useProblem();
  const action = useAction(setError);
  const busy = action.busy;
  const act = (work: () => Promise<unknown>) => void action.act(work);
  // The message being edited, before it is sent as another version; null when not editing.
  const [editing, setEditing] = useState<string | null>(null);
  const outcome = run.outcome;
  const runSteps = steps(activity);
  const pages = links ? shownViews(activity) : [];
  const answers = activity.filter((event) => event.kind === "run.answered");
  const added = activity.filter((event) => event.kind === "run.steered");
  // Words added while it worked belong to that version: regenerating offers them in the edit box instead of
  // dropping them silently.
  const regenerate = () => {
    if (added.length) setEditing([run.goal, ...added.map((event) => String(event.payload.text))].join("\n"));
    else act(() => api.again(run.id));
  };
  const index = versions ? versions.group.findIndex((member) => member.id === run.id) : -1;
  // biome-ignore lint/correctness/useHookAtTopLevel: api.useVersion is a request (use this version), not a React hook
  const switchTo = (member: Run | undefined) => { if (member) act(() => api.useVersion(member.id)); };
  const usage = activity.filter((event) => event.kind === "run.usage").at(-1);
  const working = runIs(run.state, "going");
  const now = useNow(1000, working);
  const doing = useLiveDoing(working ? run.id : undefined);
  const { dot, label } = phase(run, live, runSteps, held, doing);
  const elapsed = working ? Math.max(0, now - Date.parse(run.createdAt)) : num(usage?.payload.durationMs) || Math.max(0, Date.parse(run.updatedAt) - Date.parse(run.createdAt));

  const model = typeof usage?.payload.model === "string" ? usage.payload.model : null;
  const mark = modelMark(model);
  const total = usage ? spent([usage]) : null;
  const meta = !working && usage ? [
    ...(model ? [model.split("/").at(-1)!] : []),
    took(elapsed),
    ...(total && (total.input || total.output) ? [`↑${compact(total.input)} ↓${compact(total.output)}`] : []),
    ...(total && dollars(total.cost) ? [dollars(total.cost)!] : []),
  ] : [];
  const metaTitle = usage ? [model, `${t("stats.time")} ${took(elapsed)}`, ...(total && (total.input || total.output) ? spentLines(total) : [])].filter(Boolean).join("\n") : undefined;

  return (
    <li className="turn" data-highlighted={highlighted || undefined} data-latest={latest || undefined} id={`run-${run.id}`}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") pointTurn(run.id); }} onPointerLeave={() => pointTurn(null)}>
      {pause && <p className="turn-when"><time dateTime={run.createdAt}>{pause}</time></p>}
      {askedOn && <p className="asked-on">{askedOn}</p>}
      {/* An automation's run: nobody said anything; say which automation started it, and when. */}
      {startedBy ? <p className="asked-on auto-from" title={run.goal}>{startedBy}</p>
        : editing !== null ? <MessageEditor initial={editing} busy={busy} onCancel={() => setEditing(null)} onSend={(text) => act(async () => { await api.again(run.id, text); setEditing(null); })} />
        : <><AskedAbout selection={run.context?.selection} /><MessageBubble text={run.goal} time={exactTime(run.createdAt)} onEdit={versions?.again ? () => setEditing(run.goal) : undefined} /></>}
      <SentFiles files={files} />
      <SentLinks links={run.context?.links} />
      {editing === null && added.map((event) => <MessageBubble key={event.id} text={String(event.payload.text)} added />)}
      <div className="reply-row">
        <span className="turn-dot" data-phase={dot} data-latest={latest || undefined} aria-hidden="true" />
        <div className="reply-col">
          <div className="reply" data-state={run.state} data-notice-item={outcome ? `result:${run.id}` : undefined}>
            {runSteps.length > 0 && <Steps steps={runSteps} working={working} />}
            {answers.map((event) => (
              <p className="answered small" key={event.id}>{String(event.payload.question)} → {event.payload.kind === "permission" ? t(PERMISSION_ANSWER[String(event.payload.answer)] ?? "run.denied") : String(event.payload.answer)}</p>
            ))}
            {run.request && <Request key={run.request.id} run={run} request={run.request} />}
            {working && !run.request && (label || !live) && (
              <p className="working" role="status"><span className="working-label">{label ?? t("run.writing")}</span>{!(held && run.state === "queued") && <span className="elapsed">{took(elapsed).replace(/\.\d/, "")}</span>}</p>
            )}
            {live && !outcome && <Markdown className="reply-text live" text={live} />}
            {outcome?.reply && <ConversationReply text={outcome.reply} conversationId={run.conversationId} runId={run.id} unread={unread} />}
            {links && pages.length > 0 && (
              <p className="turn-pages">
                {pages.map((page) => (
                  <button type="button" className="link" key={page.key} onClick={() => links.open(page.module, page.view)}>
                    {t("conv.openPage", { page: links.title(page.key) ?? page.key })}
                  </button>
                ))}
              </p>
            )}
            {!working && handOffs(activity).map((hand) => <HandOffCard key={hand.id} hand={hand} />)}
            <RunFailure run={run} />
            {run.state === "cancelled" && <p className="quiet">{t("run.cancelled")}</p>}
            {run.state === "interrupted" && <p className="problem">{t("run.interrupted")}</p>}
            {receipts.length > 0 && (
              <ul className="receipts" aria-label={t("run.receipts")}>
                {listedReceipts(receipts).map((event) => {
                  const memory = memoryReceipt(event);
                  return memory ? <KeptReceipt key={event.id} memory={memory} /> : <li key={event.id}>{describeReceipt(event)}</li>;
                })}
              </ul>
            )}
            {(run.state === "queued" || run.state === "running" || run.state === "interrupted" || run.request) && (
              <div className="turn-actions">
                {run.state === "interrupted" && <button type="button" disabled={busy} onClick={() => act(() => api.resume(run.id))}>{t("common.continue")}</button>}
                <button type="button" className="ghost" disabled={busy} onClick={() => act(() => api.cancel(run.id))}>{t("common.cancel")}</button>
              </div>
            )}
          </div>
          {(meta.length > 0 || outcome?.reply || versions?.again || (versions && versions.group.length > 1)) && (
            <div className="run-meta" title={metaTitle}>
              {versions && versions.group.length > 1 && index >= 0 && (
                <span className="versions" role="group" aria-label={t("conv.version", { n: index + 1, total: versions.group.length })}>
                  <button type="button" className="version-step" disabled={!versions.canSwitch || busy || index === 0} onClick={() => switchTo(versions.group[index - 1])}
                    aria-label={t("conv.prevVersion")} title={t("conv.prevVersion")}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
                  <span className="version-count" aria-hidden="true">{index + 1}/{versions.group.length}</span>
                  <button type="button" className="version-step" disabled={!versions.canSwitch || busy || index === versions.group.length - 1} onClick={() => switchTo(versions.group[index + 1])}
                    aria-label={t("conv.nextVersion")} title={t("conv.nextVersion")}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
                </span>
              )}
              {(outcome?.reply || versions?.again) && (
                <span className="reply-tools">
                  {outcome?.reply && <CopyButton className="reply-copy" text={() => outcome.reply!} label={t("conv.copyReply")} />}
                  {outcome?.reply && <ReadAloud id={`reply:${run.id}`} text={outcome.reply} />}
                  {outcome?.reply && <PutInButton reply={outcome.reply} run={run} />}
                  {versions?.again && editing === null && (
                    <button type="button" className="copy-btn reply-copy reply-again" disabled={busy} onClick={regenerate} aria-label={t("conv.regenerate")} title={t("conv.regenerate")}>
                      <Icon name="again" />
                    </button>
                  )}
                </span>
              )}
              {meta.map((part, index) => <span key={part} className="meta-part">{mark && index === 0 && <Logo name={mark} />}{part}</span>)}
            </div>
          )}
          {error && <p className="problem small" role="alert">{error}</p>}
        </div>
      </div>
    </li>
  );
});

/** 「放进这一页」 under a reply, while the page beside the panel takes answers (shell/putIn.ts). The page says what
 * went in, with undo; here the button only shows it is at work, and a tick for a moment after. */
function PutInButton({ reply, run }: { reply: string; run: Run }) {
  const putIn = usePutIn();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useTransient<true>(() => 1600);
  if (!putIn) return null;
  const label = t("conv.putIn");
  return (
    <button type="button" className="copy-btn reply-copy reply-put" disabled={busy} data-done={done ? "" : undefined}
      title={t("conv.putInto", { title: putIn.title })} aria-label={t("conv.putInto", { title: putIn.title })}
      onClick={() => {
        setBusy(true);
        void putIn.put({ text: reply, conversation: run.conversationId, run: run.id, question: run.goal })
          .then((went) => { if (went) setDone(true); }).finally(() => setBusy(false));
      }}>
      <Icon name={done ? "check" : "putin"} /><span>{label}</span>
    </button>
  );
}

/** A message on its way, or sent with its turn not loaded yet: the words, and a working line that says which. */
export function SentTurnView({ sent }: { sent: SentTurn }) {
  return (
    <li className="turn" data-sent={sent.runId ? "accepted" : "sending"}>
      <MessageBubble text={sent.goal} />
      <SentFiles files={sent.files} />
      <SentLinks links={sent.links} />
      <div className="reply-row">
        <span className="turn-dot" data-phase="busy" data-latest="true" aria-hidden="true" />
        <div className="reply-col">
          <div className="reply" data-state="queued">
            <p className="working" role="status"><span className="working-label">{t(sent.runId ? "run.thinking" : "run.sending")}</span></p>
          </div>
        </div>
      </div>
    </li>
  );
}
