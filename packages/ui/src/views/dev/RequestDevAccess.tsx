import type { RemoteResponse } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { useAction } from "../../shell/useAction.ts";

/** The same action is available in a locked coding session and in this device's settings. */
export function RequestDevAccess({ pending, onRequested }: {
  pending: boolean;
  onRequested?(remote: Extract<RemoteResponse, { local: false }>): void;
}) {
  const api = useClient();
  const [error, setError] = useProblem();
  const { busy, act } = useAction(setError);
  const request = () => act(async () => { const remote = await api.requestDevAccess(); onRequested?.(remote); });
  if (pending) return <span className="quiet small" role="status">{t("devices.dev.pending")}</span>;
  return (
    <>
      <button type="button" className="set-button" disabled={busy} onClick={request}>{t("devices.dev.request")}</button>
      {error && <span className="problem small" role="alert">{error}</span>}
    </>
  );
}
