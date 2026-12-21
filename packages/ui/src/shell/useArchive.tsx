import type { Conversation } from "@zirma/protocol";
import { useState, type ReactNode } from "react";
import { ApiError } from "../api.ts";
import { useClient } from "../client.tsx";
import { t } from "../i18n/index.ts";
import { Pop } from "./Pop.tsx";
import { useProblem } from "./Problem.tsx";

/** How many of the names Git ignores in a worktree the archive question shows; the rest are counted. */
const IGNORED_SHOWN = 4;

export type ArchiveConversation = (conversation: Conversation, worktree?: "keep" | "discard", archiveRuns?: "finish" | "stop") => Promise<void>;

/** Archiving a conversation, and the two questions it can raise: a session's worktree holds work not committed (keep
 * the folder or drop it), or a turn is still running (let it finish, or stop it). Shared by the sidebar's list and the
 * Chats page (docs/design/chat.md), so both ask the same way. Render `dialogs` once wherever it is used. */
export function useArchive(onArchive: ArchiveConversation): {
  archive: ArchiveConversation; archiving: boolean; archiveError: ReactNode; asking: boolean; dialogs: ReactNode;
} {
  const api = useClient();
  // A session whose worktree holds work not committed: archiving it asks whether to keep that folder or drop it.
  // `count`: files not committed; `ignored`: what Git ignores there, by name, which goes with the folder too.
  const [dirty, setDirty] = useState<{ conversation: Conversation; count: number; ignored: readonly string[] } | null>(null);
  const [unfinished, setUnfinished] = useState<{ conversation: Conversation; count: number } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useProblem();
  async function archive(conversation: Conversation, worktree?: "keep" | "discard", archiveRuns?: "finish" | "stop") {
    if (archiving) return;
    setArchiving(true);
    setArchiveError("");
    try {
      await onArchive(conversation, worktree, archiveRuns);
      setUnfinished(null);
      setDirty(null);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "git_dirty") {
        setUnfinished(null);
        const ignored = reason.ignored ?? [];
        setDirty({ conversation, count: reason.count ?? (ignored.length ? 0 : 1), ignored });
      } else if (reason instanceof ApiError && reason.code === "archive_busy") {
        setDirty(null);
        setUnfinished({ conversation, count: reason.count ?? Math.max(1, conversation.busy + conversation.attention) });
      } else {
        setArchiveError(reason);
      }
    } finally {
      setArchiving(false);
    }
  }
  const dialogs = (
    <>
        {unfinished && (
          <Pop onClose={() => setUnfinished(null)}>
            <div className="ev-edit archive-ask" role="alertdialog" aria-modal="true" aria-label={t("archive.unfinished", { n: unfinished.count })}>
              <div className="ev-card-head"><b>{t("archive.unfinished", { n: unfinished.count })}</b><button type="button" className="icon-btn" onClick={() => setUnfinished(null)} aria-label={t("common.close")}>×</button></div>
              <p>{t("archive.waitHint")}</p>
              {archiveError && <p className="problem" role="alert">{archiveError}</p>}
              <div className="ev-foot">
                {unfinished.conversation.archivePlan === "finish" && <button type="button" disabled={archiving} onClick={async () => {
                  setArchiving(true);
                  try { await api.updateConversation(unfinished.conversation.id, { archived: false }); setUnfinished(null); }
                  catch (reason) { setArchiveError(reason); }
                  finally { setArchiving(false); }
                }}>{t("archive.withdraw")}</button>}
                <span />
                <button type="button" className="danger" disabled={archiving} onClick={() => archive(unfinished.conversation, undefined, "stop")}>{t("archive.stop")}</button>
                <button type="button" disabled={archiving} autoFocus onClick={() => archive(unfinished.conversation, undefined, "finish")}>{t("archive.finish")}</button>
              </div>
            </div>
          </Pop>
        )}
        {dirty && (() => {
          // Only what Git ignores (node_modules/, an .env): no work is left uncommitted, but the folder still holds files
          // that go with it, so they are named and the choice is about the folder.
          const onlyIgnored = dirty.count === 0;
          const title = onlyIgnored ? t("archive.ignoredOnly") : t("archive.dirty", { n: dirty.count });
          const shown = dirty.ignored.slice(0, IGNORED_SHOWN);
          return (
            <Pop onClose={() => setDirty(null)}>
              <div className="ev-edit archive-ask" role="alertdialog" aria-modal="true" aria-label={title}>
                <div className="ev-card-head"><b>{title}</b><button type="button" className="icon-btn" onClick={() => setDirty(null)} aria-label={t("common.close")}>×</button></div>
                {!onlyIgnored && <p>{t("archive.dirtyWhy", { branch: dirty.conversation.branch ?? "" })}</p>}
                {shown.length > 0 && <p className="archive-ignored">{t(dirty.ignored.length > shown.length ? "archive.ignoredMore" : "archive.ignored", {
                  names: shown.join(t("list.sep")), n: dirty.ignored.length,
                })}</p>}
                {archiveError && <p className="problem" role="alert">{archiveError}</p>}
                <div className="ev-foot">
                  <span />
                  <button type="button" className="danger" disabled={archiving} onClick={() => archive(dirty.conversation, "discard")}>{onlyIgnored ? t("archive.discardFolder") : t("archive.discard")}</button>
                  <button type="button" disabled={archiving} onClick={() => archive(dirty.conversation, "keep")} autoFocus>{onlyIgnored ? t("archive.keepFolder") : t("archive.keep")}</button>
                </div>
              </div>
            </Pop>
          );
        })()}
    </>
  );
  return { archive, archiving, archiveError, asking: !!dirty || !!unfinished, dialogs };
}
