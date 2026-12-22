/** The event Zirma proposes for a line typed under a page: when it is, why it was not just written in, and one tap to
 * put it in the calendar or not (docs/design/one-line.md 2.4). On the todo page it is on the row of its todo, on Today
 * where what waits on the user is. A proposal that is more than that one event (several steps, or an event that
 * repeats) lists every step it would do, as the home node words them, so the yes and the no are about exactly what is
 * shown. */
import { useState } from "react";
import { useClient } from "../client.tsx";
import { t } from "../i18n/index.ts";
import { Icon } from "./icons.tsx";
import { slipReasons, slipWhen, type Slip } from "./said.ts";
import "./eventSlip.css";

export function EventSlip({ slip, title, today, onError }: { slip: Slip; title: string; today: string; onError(problem: unknown): void }) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const decide = (action: () => Promise<unknown>) => {
    setBusy(true);
    onError(null);
    action().catch((problem: unknown) => onError(problem)).finally(() => setBusy(false));
  };
  const { steps } = slip.proposal;
  return (
    <span className="todo-slip" data-notice-item={`p:${slip.proposal.id}`} onClick={(event) => event.stopPropagation()}>
      {slip.alone ? (
        <span className="todo-slip-what">
          <Icon name="cal" />{slipWhen(slip.when, today)}
          {slipReasons(slip).map((reason) => <span key={reason} className="todo-slip-clash">{reason}</span>)}
        </span>
      ) : (
        <ol className="todo-slip-all">
          {/* biome-ignore lint/suspicious/noArrayIndexKey: a proposal's steps have no ids, and never change places */}
          {steps.map((step, n) => <li key={n}>{step.preview}</li>)}
        </ol>
      )}
      <span className="keep-drop">
        {!slip.proposal.stale && (
          <button type="button" className="keep" disabled={busy} onClick={() => decide(() => api.accept(slip.proposal))} aria-label={slip.alone ? t("todo.slip.addIt", { title }) : undefined}>
            {steps.length > 1 ? t("todo.slip.addN", { n: steps.length }) : t("todo.slip.add")}
          </button>
        )}
        <button type="button" className="drop" disabled={busy} onClick={() => decide(() => api.decline(slip.proposal.id))} aria-label={slip.alone ? t("todo.slip.noIt", { title }) : undefined}>{steps.length > 1 ? t("todo.slip.noN") : t("todo.slip.no")}</button>
      </span>
    </span>
  );
}
