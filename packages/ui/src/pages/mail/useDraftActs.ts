/** What can be done with a draft (send it, have Zirma change it, keep typing, drop it), and how a reply to a
 * message is begun. Nothing goes out without a press on send: Zirma's draft as it stands is its proposal accepted,
 * anything else is the user's own `mail.send`. */
import type { MailMessage, SendInput } from "@zirma/module-mail/types";
import { useClient } from "../../client.tsx";
import { outcomeText } from "../../shell/inbox.ts";
import type { PageLine, Picked } from "../../shell/about.ts";
import { t } from "../../i18n/index.ts";
import { COMPOSE, replySubject, messageKey, pickedOf, short, type Acts, type Draft, type OwnDraft } from "./model.ts";
import type { Drafts } from "./useDrafts.ts";
import type { MailView } from "./useMailView.ts";
import type { Notice } from "./useNotice.ts";
import type { OwnDrafts } from "./useOwnDrafts.ts";
import type { WritingRuns } from "./useWritingRuns.ts";
import { Explained, opResult } from "../../failure.ts";

/** Drafts saved before versions had ids can already be open in two tabs. Use their original
 * key and creation time so both agree, without putting an address in a request id. */
async function legacySendId({ key, at }: OwnDraft): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([key, at]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "legacy." + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface DraftActs {
  acts: Acts;
  /** Sends a draft of the user's own, and forgets it once it has gone. */
  sendOwn(draft: OwnDraft, input?: SendInput): Promise<void>;
  /** Asks Zirma for a reply to a message; `words` is what it should say, if the user gave any. */
  draftReply(message: MailMessage): (words?: string) => Promise<void>;
  /** Starts the user's own reply, empty or from a failed send. */
  ownReply(message: MailMessage): (retry?: SendInput) => void;
}

export function useDraftActs({ messages, drafts, own, line, view, runs, notice }: {
  messages: readonly MailMessage[]; drafts: Drafts; own: OwnDrafts; line: PageLine;
  view: Pick<MailView, "pick">; runs: Pick<WritingRuns, "following">; notice: Pick<Notice, "say">;
}): DraftActs {
  const api = useClient();
  const { put, drop } = own;
  const { answers } = drafts;
  const thingOf = (draft: Draft) => answers(draft) ?? COMPOSE;
  const pickedFor = (draft: Draft): Picked => {
    const message = messages.find((candidate) => messageKey(candidate) === answers(draft));
    return message ? pickedOf(message) : { id: COMPOSE, title: t("mail.compose.about") };
  };

  const sendOwn = async (draft: OwnDraft, input = draft.input) => {
    const requestId = draft.requestId ?? await legacySendId(draft);
    opResult(await api.op("mail.send", input, requestId));
    drop(draft);
    if (!draft.input.replyTo) notice.say(t("mail.sent.queued"));
  };

  const acts: Acts = {
    async send(draft, text) {
      const body = text.trim();
      if (draft.kind === "own") return sendOwn(draft);
      if (body === draft.input.body.trim()) {
        const { proposal } = await api.accept(draft.proposal);
        if (proposal.state !== "executed") throw new Explained(outcomeText(proposal));
        if (!draft.input.replyTo) notice.say(t("mail.sent.queued"));
        return;
      }
      // The user's own wording: Zirma's version gives way, and theirs goes as their own. It is kept here first, so
      // a send that fails leaves it to try again.
      const mine = put({ key: answers(draft) ?? `new:${Date.now()}`, at: new Date().toISOString(), input: { ...draft.input, body } });
      if (!answers(draft)) view.pick(`d:${mine.key}`);
      await api.decline(draft.proposal.id);
      await sendOwn(mine);
    },
    async discard(draft) {
      if (draft.kind === "own") drop(draft);
      else await api.decline(draft.proposal.id);
    },
    change(draft, text) {
      const key = `mail:change:${draft.key}`;
      if (line.about === key) { line.attach(null); return; }
      const body = text.trim(), thing = thingOf(draft), about = pickedFor(draft);
      line.attach({
        key, label: t("mail.change.about"), placeholder: t("mail.change.placeholder"),
        chips: [t("mail.chip.shorter"), t("mail.chip.warmer"), t("mail.chip.direct")],
        async send(words) {
          if (draft.kind === "zirma") {
            // What the user already changed by hand is where the new version starts.
            const edited = body !== draft.input.body.trim();
            runs.following(thing)(await line.revise(draft.proposal.id, edited ? `${words}\n${t("mail.change.mine")}\n${body}` : words, about));
          } else {
            runs.following(thing)(await line.ask(t("mail.goal.rework", { to: draft.input.to.join(", "), subject: short(draft.input.subject, 80), text: words, draft: body }), about));
            drop(draft);
          }
          if (thing === COMPOSE) view.pick("d:new");
        },
      });
    },
    keep(draft, body) { if (draft.kind === "own") put({ key: draft.key, at: draft.at, input: { ...draft.input, body } }); },
  };

  return {
    acts, sendOwn,
    draftReply: (message) => async (words) => {
      const names = { who: message.from, subject: short(message.subject, 80) };
      runs.following(messageKey(message))(await line.ask(words ? t("mail.goal.reply", { ...names, text: words }) : t("mail.goal.draft", names), pickedOf(message)));
    },
    ownReply: (message) => (retry) => put({
      key: messageKey(message), at: new Date().toISOString(),
      input: retry ?? {
        account: message.account, to: [message.fromEmail.trim().toLowerCase()], cc: [], body: "",
        subject: replySubject(message), replyTo: { id: message.id, threadId: message.threadId },
      },
    }),
  };
}
