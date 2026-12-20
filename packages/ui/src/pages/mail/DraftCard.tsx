/** A draft where it will go, and what stands in its place: one being written, and one that was sent. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MailSent } from "@zirma/module-mail/types";
import { MicButton } from "../../voice/MicButton.tsx";
import { appendDictation } from "../../voice/wav.ts";
import { t } from "../../i18n/index.ts";
import { when, type Acts, type Draft } from "./model.ts";
import { ProposalSteps } from "../../shell/ProposalSteps.tsx";
import { useDecisionProblem } from "../../shell/Problem.tsx";
import { useAction } from "../../shell/useAction.ts";
/** One draft, where it will go: who it is for, its text (changed by hand, if it is the only thing to decide), and
 * send, change, or not. */
export function DraftCard({ draft, acts, changing, heading, written, onWritten }: {
  draft: Draft; acts: Acts; changing: boolean; heading?: boolean;
  /** Zirma has just written it: its text is written out in front of the user, once. */
  written?: boolean;
  onWritten?(): void;
}) {
  const { input } = draft;
  const others = draft.kind === "zirma" ? draft.proposal.steps.filter((_, index) => index !== draft.index) : [];
  const stale = draft.kind === "zirma" && !!draft.proposal.stale;
  // A proposal with more steps is accepted as it was shown; its words change through Zirma.
  const editable = others.length === 0 && !stale;
  const [typed, setText] = useState(input.body);
  // An own draft is kept at each key press, so its words are the kept ones, which another tab may have changed.
  const text = draft.kind === "own" ? input.body : typed;
  const [error, setError] = useDecisionProblem();
  const { busy, act: run } = useAction(setError);
  const root = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [shown, writing, finish] = useWritten(input.body, !!written);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the card first shows
  useEffect(() => {
    // A draft the user just started is theirs to type in.
    if (draft.kind === "own" && !input.body) field.current?.focus();
  }, []);
  // A draft being written under the mail is kept in sight as it grows; once written it is the user's to change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the writing starts or ends
  useEffect(() => {
    if (!written) return;
    root.current?.scrollIntoView({ block: "nearest", behavior: writing ? "smooth" : "auto" });
    if (!writing) onWritten?.();
  }, [writing]);
  const act = (action: () => Promise<void>) => void run(action);
  const write = (next: string) => { setText(next); if (draft.kind === "own") acts.keep(draft, next); };
  return (
    <section className="mail-draft" ref={root} data-own={draft.kind === "own" || undefined} data-on={changing || undefined} aria-label={t(draft.kind === "own" ? "mail.draft.own" : "mail.draft.zirma")}>
      <p className="mail-draft-head">
        <b>{t(draft.kind === "own" ? "mail.draft.own" : "mail.draft.zirma")}</b>
        {draft.kind === "zirma" && <span>{t("mail.from")} {input.account}</span>}
        <span>{t("mail.to")} {input.to.join(", ")}{input.cc.length > 0 && ` · ${t("mail.cc")} ${input.cc.join(", ")}`}</span>
      </p>
      {(heading || draft.kind === "zirma") && <p className="mail-draft-subject">{input.subject || t("mail.nosubject")}</p>}
      {writing ? (
        <p className="mail-draft-typing" aria-live="off" onClick={finish}>{shown}<i className="mail-caret" aria-hidden="true" /></p>
      ) : editable ? (
        <span className="with-mic">
          <textarea ref={field} value={text} onChange={(event) => write(event.target.value)} rows={Math.min(14, Math.max(3, text.split("\n").length + 1))} maxLength={20_000}
            placeholder={t("mail.own.placeholder")} aria-label={t("mail.draft.text")} disabled={busy} />
          <MicButton className="small" disabled={busy} onText={(words) => write(appendDictation(text, words))} />
        </span>
      ) : <p className="mail-draft-text">{input.body}</p>}
      {others.length > 0 && <ProposalSteps steps={others} />}
      {stale && <p className="problem small">{t("inbox.staleWarn")}</p>}
      <div className="inbox-actions">
        {!stale && (
          <button type="button" disabled={busy || writing || !text.trim()} onClick={() => act(() => acts.send(draft, text))}>
            {others.length ? t("inbox.acceptN", { n: others.length + 1 }) : t("mail.send")}
          </button>
        )}
        <button type="button" className="ghost" disabled={busy || writing || !text.trim()} aria-pressed={changing} onClick={() => acts.change(draft, text)}>{t("mail.change")}</button>
        <button type="button" className="ghost" disabled={busy || writing} onClick={() => act(() => acts.discard(draft))}>{t("mail.discard")}</button>
      </div>
      {error && <p className="problem small" role="alert">{error}</p>}
    </section>
  );
}

/** A text written out as if by hand, when `on`: what is written so far, whether it is still going, and a way to
 * have the rest at once (a click). It takes one to two and a half seconds whatever the length, and none at all for
 * someone who asked for less motion. */
function useWritten(text: string, on: boolean): [string, boolean, () => void] {
  const chars = useMemo(() => Array.from(text), [text]);
  /** How much is written so far; null once it all is (and from the start, when it is not written out at all). */
  const [count, setCount] = useState<number | null>(() => (on && chars.length > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : null));
  // biome-ignore lint/correctness/useExhaustiveDependencies: typed out once, over the text it began with
  useEffect(() => {
    if (count === null) return;
    const total = Math.min(2400, Math.max(900, chars.length * 24));
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const next = Math.ceil(((now - began) / total) * chars.length);
      if (next >= chars.length) { setCount(null); return; }
      setCount((had) => (had === null ? null : Math.max(had, next)));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const finish = useCallback(() => setCount(null), []);
  return [count === null ? text : chars.slice(0, count).join(""), count !== null, finish];
}

/** Zirma is writing: the draft's card is already where it will be, with lines being written in it. */
export function Writing({ to }: { to?: string }) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => { root.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  return (
    <section className="mail-draft" data-writing ref={root} role="status">
      <p className="mail-draft-head"><b className="working-label">{t("mail.writing")}</b>{to && <span>{t("mail.to")} {to}</span>}</p>
      <div className="mail-draft-lines" aria-hidden="true"><i /><i /><i /></div>
    </section>
  );
}

/** A reply that was sent from here, or is on its way, under the mail it answers. */
export function SentCard({ sent, onAgain }: { sent: MailSent; onAgain?(): void }) {
  const label = sent.state === "done" ? `${t("mail.sent.done")} · ${when(sent.at)}`
    : sent.state === "failed" ? `${t("mail.sent.failed")}${sent.error ? `：${sent.error}` : ""}`
    : sent.state === "unknown" ? t("mail.sent.unknown") : t("mail.sent.going");
  return (
    <section className="mail-sent" data-state={sent.state}>
      <p className="mail-draft-head"><b>{label}</b></p>
      <p className="mail-draft-text">{sent.body}</p>
      {sent.state === "failed" && onAgain && <div className="inbox-actions"><button type="button" className="ghost" onClick={onAgain}>{t("mail.sent.again")}</button></div>}
    </section>
  );
}
