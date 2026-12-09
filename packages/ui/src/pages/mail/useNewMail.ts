/** Mail that answers nothing here: a new letter the user writes, one Zirma is asked to write, and the draft open in
 * the pane when it is not under a message. */
import { useEffect, useState } from "react";
import type { MailMessage, SendInput } from "@zirma/module-mail/types";
import { newRequestId } from "../../api.ts";
import type { PageLine } from "../../shell/about.ts";
import { t } from "../../i18n/index.ts";
import { COMPOSE, messageKey, type Draft, type OwnDraft } from "./model.ts";
import type { Drafts } from "./useDrafts.ts";
import type { MailView } from "./useMailView.ts";
import type { OwnDrafts } from "./useOwnDrafts.ts";
import type { WritingRuns } from "./useWritingRuns.ts";

type Own = Extract<Draft, { kind: "own" }>;

export interface NewMailState {
  /** The draft open in the pane by itself. */
  open: Draft | undefined;
  /** That draft, when it is a new letter the user is writing: it gets the whole form (to, subject, text). */
  letter: Own | undefined;
  /** Zirma is writing a new email. */
  composing: boolean;
  sending(key: string): boolean;
  /** Opens a blank letter (the one already there, if it was left blank). */
  start(): void;
  send(draft: OwnDraft, input: SendInput): Promise<void>;
  /** Puts "a new email" in the bar under the page: the next words there are what Zirma should write. */
  ask(): void;
}

export function useNewMail({ messages, senders, drafts, own, line, view, runs, sendOwn }: {
  messages: readonly MailMessage[];
  /** The accounts mail can be sent from. */
  senders: readonly string[];
  drafts: Drafts; own: OwnDrafts; line: PageLine; view: MailView; runs: WritingRuns;
  sendOwn(draft: OwnDraft): Promise<void>;
}): NewMailState {
  const { picked } = view;
  const [sending, setSending] = useState<string[]>([]);
  const open = picked?.startsWith("d:") ? drafts.all.find((draft) => `d:${draft.key}` === picked) : undefined;
  const letter = open?.kind === "own" && open.key.startsWith("compose:") ? open : undefined;
  const composing = runs.writing(COMPOSE, COMPOSE);

  // A draft that is not under a message (a new email) is followed by the run that writes it: the pane waits while
  // Zirma writes, then shows what it made; a new version takes the place of the one it changed.
  const composeRun = runs.runFor(COMPOSE);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when what is being written changes, not at each new letter
  useEffect(() => {
    if (!picked?.startsWith("d:") || open || composing) return;
    const made = drafts.all.find((draft) => draft.kind === "zirma" && draft.proposal.runId === composeRun);
    const under = made && drafts.answers(made);
    view.pick(made ? (under && messages.some((message) => messageKey(message) === under) ? under : `d:${made.key}`) : null);
  }, [picked, open, composing, composeRun, drafts.all]);

  return {
    open, letter, composing,
    sending: (key) => sending.includes(key),
    start() {
      line.attach(null);
      const blank = own.own.find(({ key, input }) => key.startsWith("compose:") && !input.to.some(Boolean) && !input.cc.some(Boolean) && !input.subject && !input.body);
      const key = blank?.key ?? `compose:${newRequestId()}`;
      if (!blank) own.put({ key, at: new Date().toISOString(), input: { account: senders[0] ?? "", to: [], cc: [], subject: "", body: "" } });
      view.showDraft(key);
    },
    async send(draft, input) {
      if (sending.includes(draft.key)) return;
      const requestId = draft.requestId ?? newRequestId();
      // Keep the receipt key with the draft so retrying after a lost response cannot send it twice.
      own.put({ key: draft.key, at: draft.at, input: { ...draft.input, account: input.account }, requestId });
      setSending((keys) => [...keys, draft.key]);
      try {
        await sendOwn({ ...draft, input, requestId });
        view.unpick(`d:${draft.key}`);
      } finally {
        setSending((keys) => keys.filter((key) => key !== draft.key));
      }
    },
    ask: () => line.attach(line.about === "mail:compose" ? null : {
      key: "mail:compose", label: t("mail.compose.about"), placeholder: t("mail.compose.placeholder"),
      async send(words) {
        runs.following(COMPOSE)(await line.ask(t("mail.goal.compose", { text: words }), { id: COMPOSE, title: t("mail.compose.about") }));
        view.showDraft("new");
      },
    }),
  };
}
