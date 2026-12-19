import { t, type Key } from "../i18n/index.ts";
import { conversationState, type ConversationState, type StatusOf } from "./conversationState.ts";

/** The status hues of tokens.css: amber needs you, red went wrong, green done, a faint grey nothing (never the page's
 * own colour). Running breathes in Zirma's colour. */
const HUE = { waiting: "warm", failed: "now", unread: "ok", quiet: "gray" } as const;
const LABEL: Record<Exclude<ConversationState, "quiet">, Key> = {
  waiting: "nav.state.waiting", running: "nav.state.running", failed: "nav.state.failed", unread: "nav.unreadReply",
};

export function StatusDot({ state }: { state: ConversationState }) {
  if (state === "quiet") return <span className="st" data-state={state} aria-hidden="true"><span className="mark dim" data-k={HUE.quiet} /></span>;
  const label = t(LABEL[state]);
  return (
    <span className="st" data-state={state} role="img" aria-label={label} title={label}>
      {state === "running" ? <span className="pulse" /> : <span className="mark" data-k={HUE[state]} />}
    </span>
  );
}

/** The same dot beside a conversation in the sidebar, on the Chats page and on the Code page. */
export function ConversationStatus({ conversation }: { conversation: StatusOf }) {
  return <StatusDot state={conversationState(conversation)} />;
}
