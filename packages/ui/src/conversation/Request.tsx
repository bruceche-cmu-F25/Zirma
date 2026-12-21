/** What a run asks of the user while it waits: a permission (allow once, for the session, always, or not), or a
 * question with choices and words of their own; once answered, what was said. Drawn under a turn, in the ask bar and
 * in the inbox. */
import { useState } from "react";
import type { Run, RunRequest } from "@zirma/protocol";
import { useClient } from "../client.tsx";
import { t, type Key } from "../i18n/index.ts";
import { Diff } from "./Diff.tsx";
import { Linked } from "../markdown/Linked.tsx";
import { MicButton } from "../voice/MicButton.tsx";
import { appendDictation } from "../voice/wav.ts";
import { useProblem } from "../shell/Problem.tsx";
import { siteOf } from "../site.ts";

/** What the user answered a permission with, in words. */
export const PERMISSION_ANSWER: Record<string, Key> = {
  allow: "run.allowed", deny: "run.denied", always: "run.always", allow_session: "run.allowSession",
};

/** The "always" button of a permission: what it keeps, and for how long. */
function alwaysWords(request: RunRequest, siteName: string): { label: string; title: string } {
  const grant = request.grant ?? "";
  switch (request.detailKind) {
    case "command": return { label: t("req.alwaysCommand"), title: t("req.alwaysCommandTitle", { command: grant }) };
    case "site": return { label: t("req.alwaysSite"), title: t("req.alwaysSiteTitle", { site: siteName }) };
    case "folder": return { label: t("req.alwaysFolder"), title: t("req.alwaysFolderTitle", { folder: grant }) };
    case "tool": return { label: t("req.alwaysTool"), title: t("req.alwaysToolTitle", { tool: grant.replace("/", " · ") }) };
    default: return { label: t("req.always"), title: t("req.alwaysTitle") };
  }
}

export function Request({ run, request, showQuestion = true, onAnswered }: {
  run: Run; request: RunRequest; showQuestion?: boolean; onAnswered?(): void;
}) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useProblem();
  const answer = (value: string) => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    api.respond(run.id, request.id, value.trim()).then(() => onAnswered?.()).catch((reason: Error) => { setError(reason); setBusy(false); });
  };
  const permission = request.kind === "permission";
  const command = request.detailKind === "command";
  const site = request.detailKind === "site";
  const siteName = site && request.detail ? siteOf(request.detail) ?? "" : "";
  // What "always" keeps, in words: by what the question is about (runs.ts answerRequest).
  const always = alwaysWords(request, siteName);
  return (
    <div className="request" data-notice-item={`r:${run.id}`} data-kind={request.kind} role="group" aria-label={t(permission ? "req.permission" : "req.input")}>
      {showQuestion && <p className="request-question"><Linked text={request.question} /></p>}
      {request.detail && (command || site ? <pre className="request-command">{request.detail}</pre> : <Diff patch={request.detail} />)}
      <div className="request-options">
        {permission ? (
          <>
            <button type="button" disabled={busy} onClick={() => answer("allow")}>{t("common.allow")}</button>
            {request.options.includes("always") && (
              <button type="button" className="ghost" disabled={busy} onClick={() => answer("always")} title={always.title}>{always.label}</button>
            )}
            {request.options.includes("allow_session") && (
              <button type="button" className="ghost" disabled={busy} onClick={() => answer("allow_session")} title={t("mode.edits.hint")}>{t("mode.edits")}</button>
            )}
            <button type="button" className="ghost" disabled={busy} onClick={() => answer("deny")}>{t("common.deny")}</button>
          </>
        ) : request.options.map((option) => (
          <button type="button" key={option} disabled={busy} onClick={() => answer(option)}>{option}</button>
        ))}
      </div>
      {!permission && (
        <form className="request-free" onSubmit={(event) => { event.preventDefault(); answer(text); }}>
          <span className="with-mic">
            <input value={text} onChange={(event) => setText(event.target.value)} placeholder={t("req.free")} aria-label={t("req.answer")} maxLength={2000} disabled={busy} />
            <MicButton className="small" disabled={busy} onText={(words) => setText((now) => appendDictation(now, words))} />
          </span>
        </form>
      )}
      {error && <p className="problem small" role="alert">{error}</p>}
    </div>
  );
}
