import type { Run, RunState } from "@zirma/protocol";
import { runRead } from "../coreReads.ts";
import { useRead } from "../useRead.ts";
import { SectionsResult } from "../markdown/Sections.tsx";
import { Markdown } from "../markdown/Markdown.tsx";
import { t, type Key } from "../i18n/index.ts";
import { RunFailure } from "./RunFailure.tsx";
import { said } from "../shell/Problem.tsx";

const stateLabel: Record<RunState, Key> = {
  queued: "run.queued", running: "run.running", cancelling: "run.cancelling",
  waiting_permission: "auto.waiting", waiting_input: "auto.waiting", completed: "auto.completed",
  failed: "auto.failed", cancelled: "auto.cancelled", interrupted: "auto.interrupted",
};
export const resultStatus = (state: RunState) => t(stateLabel[state]);

/** The full persisted reply, also for a notice older than the recent runs in /state. */
/** `sections`: drawn in sections (an automation with `layout: sections`). */
export function RunResult({ runId, run, preview, reading = false, sections = false }: { runId: string; run?: Run; preview?: string; reading?: boolean; sections?: boolean }) {
  // Read whole only when what was handed in was cut short, or nothing was (a notice older than the runs in /state).
  const supplied = run?.outcome?.replyTruncated ? undefined : run;
  const read = useRead(supplied ? null : runRead(runId));
  const error = read.failed ? said(read.failed) : null;
  const className = reading ? "run-reading inbox-result-reading" : "run-reading";
  const result = supplied ?? read.data?.run ?? null;
  if (!result) return <div className={className}>
    {preview && <p>{preview}</p>}
    {error ? <p className="problem small" role="alert">{error} <button className="link" type="button" onClick={() => void read.again()}>{t("archive.retry")}</button></p>
      : <p className="quiet small" role="status">{t("auto.loading")}</p>}
  </div>;
  const reply = result.outcome?.reply;
  if (sections && result.state === "completed") return <SectionsResult key={result.id} run={result} />;
  return <div className={className}>
    {reply && <Markdown text={reply} reading={reading} />}
    <RunFailure key={result.id} run={result} />
    {result.state !== "completed" && result.state !== "failed" && <p className={result.state === "interrupted" ? "problem" : "quiet"} role="status">
      {result.state === "interrupted" ? t("run.interrupted") : resultStatus(result.state)}
    </p>}
    {result.state === "completed" && !reply && <p className="quiet">{t("auto.emptyResult")}</p>}
  </div>;
}
