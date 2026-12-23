/** Work Zirma handed to a development session (docs/design/dev-mode.md §4.6), as a card under its reply: which project,
 * the brief it wrote, and the button that opens a new session with the brief in its input. Nothing is sent by it. */
import { createContext, useContext } from "react";
import type { HandOff } from "@zirma/protocol";
import { t } from "../i18n/index.ts";
import { Icon } from "../shell/icons.tsx";
import "./hand-off.css";

/** Opens the new-session screen with this brief in its input (workspace/useConversations.ts `openHandOff`). */
export const HandOffContext = createContext<((hand: HandOff & { id: string }) => void) | null>(null);

export function HandOffCard({ hand }: { hand: HandOff & { id: string } }) {
  const open = useContext(HandOffContext);
  return (
    <section className="hand-off" aria-label={t("hand.label")}>
      <p className="hand-title"><Icon name="code" /><b>{hand.name ? t("hand.in", { name: hand.name }) : t("hand.any")}</b></p>
      <p className="hand-brief">{hand.brief}</p>
      {open && (
        <div className="hand-foot">
          <button type="button" onClick={() => open(hand)}>{t("hand.open")}</button>
          <span>{t("hand.hint")}</span>
        </div>
      )}
    </section>
  );
}
