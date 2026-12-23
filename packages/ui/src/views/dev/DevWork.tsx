/** What a development session's panel does with its work (docs/design/dev-mode.md D5): commit the changes, push them
 * with a pull request, and the background processes (dev servers) Zirma or the user started in it.
 *
 * Committing is local and uses the files and diff selected in the commit card. Pushing and opening a pull request leave the computer and
 * cannot be taken back, so the card says exactly what will be sent where, every time, before it is sent.
 */
import { ASSISTANT_ACTOR } from "@zirma/protocol";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { commitPreview, sessionBranch, sessionPullRequest } from "../../coreReads.ts";
import { useRead } from "../../useRead.ts";
import type { SessionBranch, SessionChanges, SessionProcess, SessionPullRequest } from "@zirma/protocol";
import { ApiError } from "../../api.ts";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { said, useProblem } from "../../shell/Problem.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { quietly } from "../../failure.ts";

const errorOf = (reason: unknown) => (reason instanceof ApiError && reason.code && reason.code.startsWith("git_") && reason.code !== "git_failed"
  ? t(`git.${reason.code.slice(4)}` as Parameters<typeof t>[0]) : reason);

/** What the publish card sends: the branch and commit as they were read when it opened (or was renewed), and the pull
 * request it updates, if one is open. */
interface Review { branch: string; main: string | null; review: NonNullable<SessionBranch["publish"]>; pr: SessionPullRequest["pr"] }

/** Whether GitHub is asked about the branch's pull request: a pushed branch that is not the main one. */
const mayHavePr = (branch: SessionBranch | null): branch is SessionBranch & { branch: string } => !!branch?.branch && branch.branch !== branch.main && branch.upstream;

/** Whether the branch can go out with a pull request: not the main one, somewhere to push it, and something new on it. */
const publishable = (branch: SessionBranch | null): branch is SessionBranch & { branch: string; publish: NonNullable<SessionBranch["publish"]> } =>
  !!branch?.branch && !!branch.publish && branch.branch !== branch.main && branch.remote && (branch.ahead > 0 || !branch.upstream);

/** Commit and pull request: two buttons under the changes, and a line on where the branch stands. */
export function Ship({ id, title, changes, onChanged }: { id: string; title: string; changes: SessionChanges | null; onChanged(): void }) {
  const api = useClient();
  const tell = useTell();
  // Where the branch stands, and its pull request, followed (coreReads.ts). A branch that cannot be read hides the line.
  const branchRead = useRead(sessionBranch(id));
  const branch = branchRead.data ?? null;
  const prRead = useRead(mayHavePr(branch) ? sessionPullRequest(id, branch.branch) : null);
  const pr = prRead.data?.pr;
  // Freeze the review while the card is open, even if the panel refreshes behind it.
  const [card, setCard] = useState<"commit" | Review | null>(null);
  const [opening, setOpening] = useState(false);
  const files = changes?.files.length ?? 0;
  /** What the publish card is to send, read fresh: the panel's reading may be minutes old, and Zirma may have committed
   * since. Null when the branch can no longer go out: the line under the buttons is then read again, and says why. */
  const review = async (): Promise<Review | null> => {
    const next = await api.branch(id);
    if (!publishable(next)) { void branchRead.again(); return null; }
    // GitHub could not be asked: said, and the card does not open (sending would need GitHub too).
    const found = mayHavePr(next) ? (await api.pullRequest(id)).pr : null;
    return { branch: next.branch, main: next.main, review: next.publish, pr: found };
  };
  const openPublish = () => {
    setOpening(true);
    review().then((fresh) => { if (fresh) setCard((open) => open ?? fresh); }, (error: unknown) => tell.failed(error)).finally(() => setOpening(false));
  };
  /** The branch changed under the open card: it shows where the branch stands now, unless it was closed meanwhile. */
  const renew = () => review().then((fresh) => {
    if (fresh) setCard((open) => (open && open !== "commit" ? fresh : open));
    return fresh;
  });

  if (!changes || changes.gone || !changes.branch) return null;
  const onMain = !!branch && branch.branch === branch.main;
  return (
    <>
      <div className="dev-ship">
        <button type="button" className="dev-ship-btn" disabled={files === 0} onClick={() => setCard("commit")}><Icon name="check" />{t("ship.commit")}</button>
        <button type="button" className="dev-ship-btn" disabled={!publishable(branch) || opening} onClick={openPublish}
          title={onMain ? t("ship.onMain", { branch: branch?.branch ?? "" }) : !branch?.remote ? t("git.no_remote") : undefined}>
          <Icon name="branch" />{pr?.state === "OPEN" ? t("ship.push") : t("ship.pr")}
        </button>
      </div>
      {branch && (
        <p className="small quiet dev-ship-state">
          {branch.ahead > 0 && <span>{t(branch.upstream ? "ship.ahead" : "ship.local", { n: branch.ahead })}</span>}
          {pr && <a className="dev-link" href={pr.url} target="_blank" rel="noopener noreferrer">PR #{pr.number}{pr.state !== "OPEN" ? ` · ${pr.state.toLowerCase()}` : ""} ↗</a>}
          {onMain && <span>{t("ship.onMain", { branch: branch.branch ?? "" })}</span>}
          {!onMain && !branch.remote && <span>{t("ship.noRemote")}</span>}
        </p>
      )}
      {card === "commit" && <CommitCard id={id} title={title} changes={changes} onClose={() => setCard(null)} onDone={() => { setCard(null); onChanged(); void branchRead.again(); }} />}
      {card && card !== "commit" && (
        <PublishCard id={id} title={title} {...card} renew={renew} onChanged={onChanged} onClose={() => setCard(null)} onDone={() => { setCard(null); void branchRead.again(); void prRead.again(); }} />
      )}
    </>
  );
}

function CommitCard({ id, title, changes, onClose, onDone }: { id: string; title: string; changes: SessionChanges; onClose(): void; onDone(): void }) {
  const api = useClient();
  const [message, setMessage] = useState(title);
  const [files, setFiles] = useState(changes.files);
  const [paths, setPaths] = useState(changes.suggested ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useProblem();
  // What committing the files ticked now would be: read for each set of them, and not again while it is shown.
  const preview = useRead(paths.length ? commitPreview(id, paths) : null);
  const current = paths.length ? preview.data : undefined;
  const problem = error ?? (preview.failed ? said(errorOf(preview.failed)) : null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!message.trim() || !current || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.commit(id, message.trim(), paths, current.token);
      onDone();
    } catch (reason) {
      setError(errorOf(reason));
      // The files moved under the card: those still changed stay ticked, and what they would commit is read again
      // before it can be sent (a set of them that is another one is read as it is shown).
      if (reason instanceof ApiError && (reason.code === "git_changed" || reason.code === "git_nothing")) {
        try {
          const next = await api.changes(id);
          const kept = paths.filter((path) => next.files.some((file) => file.path === path));
          setFiles(next.files);
          setPaths(kept);
          if (kept.length === paths.length) await preview.again();
        } catch (refreshError) { setError(errorOf(refreshError)); }
      }
      setBusy(false);
    }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit ship-card" role="dialog" aria-modal="true" aria-label={t("ship.commit")} onSubmit={submit}>
        <div className="ev-card-head"><b>{t("ship.commitTitle", { n: paths.length })}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        <ul className="ship-files">{files.map((file) => <li key={file.path}><label>
          <input type="checkbox" disabled={busy} checked={paths.includes(file.path)} onChange={(event) => {
            setError(null);
            setPaths(event.target.checked ? [...paths, file.path] : paths.filter((path) => path !== file.path));
          }} /><span className="p" title={file.path}>{file.path}</span>
        </label></li>)}</ul>
        {current && <pre className="diff ship-patch" tabIndex={0} aria-label={t("ship.preview")}>{current.patch}</pre>}
        <textarea className="ev-field" value={message} onChange={(event) => setMessage(event.target.value)} rows={2} maxLength={5000} aria-label={t("ship.message")} placeholder={t("ship.message")} autoFocus />
        <div className="ev-foot">
          <span className={problem ? "ev-error" : "quiet"} role={problem ? "alert" : undefined}>{problem ?? t("ship.commitNote")}</span>
          <button type="button" className="ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" disabled={!message.trim() || busy || !current}>{busy ? t("ship.committing") : t("ship.commit")}</button>
        </div>
      </form>
    </Pop>
  );
}

function PublishCard({ id, title, branch, main, review, pr, renew, onChanged, onClose, onDone }: Review & {
  id: string; title: string;
  /** Reads the branch again and shows it here; null when it can no longer go out. */
  renew(): Promise<Review | null>;
  /** The session's changes may have moved too. */
  onChanged(): void;
  /** Sent: the branch and its pull request are read again. */
  onClose(): void; onDone(): void;
}) {
  const api = useClient();
  const update = pr?.state === "OPEN";
  const [stale, setStale] = useState(false);
  const [name, setName] = useState(title);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useProblem();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy || stale) return;
    setBusy(true);
    setError(null);
    api.publish(id, name.trim(), body, review.token).then((done) => {
      onDone();
      if (done.url) window.open(done.url, "_blank", "noopener");
    }, (reason) => {
      if (!(reason instanceof ApiError && reason.code === "git_changed")) { setError(errorOf(reason)); setBusy(false); return; }
      // Committed, switched or pointed elsewhere since it was read: nothing went out. The card now shows the branch as
      // it stands, to be checked and sent again; if it can no longer go out, it says so and sends nothing.
      onChanged();
      renew().then((fresh) => {
        setStale(!fresh);
        setError(t(fresh ? "ship.renewed" : "ship.changed"));
      }, () => { setStale(true); setError(t("ship.changed")); }).finally(() => setBusy(false));
    });
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit ship-card" role="dialog" aria-modal="true" aria-label={t("ship.pr")} onSubmit={submit}>
        <div className="ev-card-head"><b>{update ? t("ship.pushTitle", { n: pr!.number }) : t("ship.prTitle")}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        {/* What leaves the computer, said before it does. */}
        <p className="ship-out">{update ? t("ship.pushWhat", { branch }) : t("ship.prWhat", { branch, main: main ?? "main" })} <code title={review.commit}>{review.commit.slice(0, 10)}</code></p>
        {!update && (
          <>
            <input className="ev-field" value={name} onChange={(event) => setName(event.target.value)} maxLength={256} aria-label={t("ship.prName")} placeholder={t("ship.prName")} autoFocus />
            <textarea className="ev-field" value={body} onChange={(event) => setBody(event.target.value)} rows={4} maxLength={20_000} aria-label={t("ship.prBody")} placeholder={t("ship.prBody")} />
          </>
        )}
        <div className="ev-foot">
          <span className={error ? "ev-error" : "quiet"} role={error ? "alert" : undefined}>{error ?? t("ship.outward")}</span>
          <button type="button" className="ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" disabled={!name.trim() || busy || stale}>{busy ? t("ship.sending") : update ? t("ship.push") : t("ship.prSend")}</button>
        </div>
      </form>
    </Pop>
  );
}

/** A session's background processes, read again every few seconds while the session is open. */
export function useProcesses(id: string): { list: SessionProcess[]; reload(): void } {
  const api = useClient();
  const [list, setList] = useState<SessionProcess[]>([]);
  const reload = useCallback(() => { void quietly(api.processes(id).then((next) => setList(next.processes)), "refresh"); }, [id]);
  useEffect(() => {
    reload();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") reload(); }, 3000);
    return () => window.clearInterval(timer);
  }, [reload]);
  return { list, reload };
}

/** The panel's section: each process with its state, its address (opened in the browser pane when there is one), its
 * output, and a stop; under them, a command to start one (the user's own, on the Mac Zirma runs on). */
export function Processes({ id, mode, processes, onOpen, onLogs }: {
  id: string; mode: string; processes: { list: SessionProcess[]; reload(): void }; onOpen(url: string): void; onLogs(process: SessionProcess): void;
}) {
  const api = useClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useProblem();
  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setError(null);
    api.startProcess(id, draft.trim()).then(() => { setDraft(""); processes.reload(); }, (reason) => {
      setError(reason instanceof ApiError && reason.code === "local_only" ? t("proc.localOnly") : reason);
    });
  };
  const stop = (process: SessionProcess) => { setError(null); api.stopProcess(id, process.id).then(processes.reload, (reason: unknown) => setError(reason)); };
  return (
    <>
      {processes.list.length === 0 ? <p className="small quiet">{t(mode === "plan" ? "proc.nonePlan" : "proc.none")}</p> : (
        <ul className="dev-procs">
          {processes.list.map((process) => (
            <li key={process.id} data-ended={process.exit !== null || undefined}>
              <span className="st" aria-hidden="true">{process.exit === null ? <span className="pulse" /> : <span className="mark" data-k={process.exit === 0 ? undefined : "warm"} />}</span>
              <button type="button" className="dev-proc-name" onClick={() => onLogs(process)} title={`$ ${process.command}`}>
                <b>{process.name}</b>
                <span>{process.exit === null ? t(process.by === ASSISTANT_ACTOR ? "proc.byZirma" : "proc.byYou") : t("proc.exited", { code: process.exit })}</span>
              </button>
              {process.url && process.exit === null && <button type="button" className="dev-proc-url" onClick={() => onOpen(process.url!)} title={process.url}>{process.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</button>}
              <button type="button" className="icon-btn" onClick={() => stop(process)} aria-label={t(process.exit === null ? "proc.stop" : "proc.forget", { name: process.name })} title={t(process.exit === null ? "proc.stop" : "proc.forget", { name: process.name })}>
                {process.exit === null ? <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 6.5h7v7h-7z" /></svg> : "×"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="dev-proc-add" onSubmit={start}>
        <Icon name="play" />
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t("proc.placeholder")} aria-label={t("proc.start")} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
      </form>
      {error && <p className="problem small" role="alert">{error}</p>}
    </>
  );
}

/** What a process printed, in the session's drawer; read again while it runs and the window is in view, and only
 * taken when there is something new. Once it has ended and nothing more comes, it is not asked again. */
export function ProcessLogs({ id, process }: { id: string; process: SessionProcess }) {
  const api = useClient();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    /** How much it had printed at the last reading (a home node that does not say reads it all each time). */
    let seen: number | undefined;
    const load = () => api.processLogs(id, process.id, seen).then((next) => {
      if (!alive) return;
      if (!next.unchanged) setText(next.text);
      seen = next.printed;
      // Ended, and a reading after that found nothing new: what is shown is all there will be.
      if (next.process.exit !== null && next.unchanged) window.clearInterval(timer);
    }, () => { seen = undefined; if (alive) setText(""); });
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 2000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [id, process.id]);
  return (
    <>
      <p className="small quiet mono dev-proc-cmd">$ {process.command}</p>
      <pre className="dev-logs">{text === null ? "…" : text || t("proc.silent")}</pre>
    </>
  );
}
