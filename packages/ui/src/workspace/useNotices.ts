import { useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AwayDigest, Notice } from "@zirma/protocol";
import { deviceId } from "../api.ts";
import { useClient } from "../client.tsx";
import { WindowAttention } from "../conversation/ConversationReply.tsx";
import { handed } from "../notices/handed.ts";
import { t } from "../i18n/index.ts";
import { inboxTarget, noticeLines } from "../notices/noticeText.ts";
import { useOutlet } from "../notices/outlet.ts";
import type { Said } from "../speech/useSpeech.ts";
import { welcomeLines } from "../notices/welcome.ts";
import { quietly } from "../failure.ts";

/** A run can stay selected while its panel is closed. Only a visible result counts as read. */
function noticeItemVisible(item: string): boolean {
  if (document.visibilityState !== "visible" || !document.hasFocus()) return false;
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-notice-item="${CSS.escape(item)}"]`)).some((element) => {
    const r = element.getBoundingClientRect();
    const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
    const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    return right > left && bottom > top && element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  });
}

/** A notice is shown in one place only, and the home node says where (docs/design/attention.md): this window shows
 * what was handed to it, while the user is looking at it. What happens in the open conversation is already on
 * screen, so seeing it counts as being told; a result or a question elsewhere is said by Zirma (shell/Says.tsx),
 * leading there.
 */
export function useNotices(notices: Notice[], onPresented: (notice: Notice) => void, ready: boolean): { shown: Notice[]; remove(notice: Notice): void; acknowledge(notice: Notice): void } {
  const api = useClient();
  const [shown, setShown] = useState<Notice[]>([]);
  const handled = useRef(new Set<string>());
  const attending = useContext(WindowAttention);
  useOutlet(attending);

  useEffect(() => {
    if (!attending || !ready) return;
    for (const notice of notices) {
      if (handled.current.has(notice.id)) continue;
      const mine = handed(notice, deviceId);
      if (!mine) continue;
      const show = () => {
        if (notice.kind === "run_result" && noticeItemVisible(`result:${notice.payload.runId}`))
          return api.acknowledge(notice.id).then(() => {});
        const target = inboxTarget(notice);
        if (target && noticeItemVisible(target)) return; // Its own actions are already in view.
        setShown((current) => current.some((item) => item.id === notice.id) ? current : [...current, notice]);
      };
      handled.current.add(notice.id);
      if (mine === "again") { void show(); continue; }
      api.present(notice.id)
        .then(() => { onPresented(notice); return show(); })
        // It is no longer this window's to show. If it is handed here again, it is shown then.
        .catch(() => { handled.current.delete(notice.id); });
    }
  }, [notices, attending, ready, onPresented]);

  // Another device may have already handled an item while its card was on screen.
  useEffect(() => {
    setShown((current) => current.filter((notice) => notices.some((remaining) => remaining.id === notice.id)));
  }, [notices]);

  const remove = useCallback((notice: Notice) => setShown((current) => current.filter((item) => item.id !== notice.id)), []);
  // A question is closed by answering it.
  const acknowledge = useCallback((notice: Notice) => { if (notice.kind !== "run_request") quietly(api.acknowledge(notice.id), "receipt"); }, []);
  return { shown, remove, acknowledge };
}

/** How long Zirma's card about a notice stays once said (never while the pointer is on it); it stays in 通知 after. */
const STAY_MS: Record<string, number> = { welcome: 15_000, run_result: 12_000, run_interrupted: 20_000, reminder: 30_000 };
export const noticeStayMs = (notice: Notice): number => STAY_MS[notice.kind] ?? 25_000;

/** What Zirma says in the app about a notice; the button is what can be done here. */
export function noticeSaid(notice: Notice, name: string | null, inInbox: boolean): Said {
  if (notice.kind === "welcome") {
    const { greeting, summary } = welcomeLines(notice.payload as unknown as AwayDigest, name);
    return { title: inInbox ? t("inbox.k.away") : greeting, body: summary, mood: "hello", action: t("common.gotIt") };
  }
  const { title, body, mood } = noticeLines(notice);
  const action = notice.kind === "proposal" ? t("notice.look")
    : notice.kind === "run_request" ? t("notice.answer") : t("notice.view");
  return { title, body, mood, action };
}
