/** Where a page's contents would be, when reading them did not work and there is nothing else to show
 * (docs/design/errors.md §4.4): "Couldn't load", or "Not connected", and Retry. Reading again does no harm, so Retry
 * is there either way; a page already showing something keeps it and says nothing (failure.ts `refresh`). */
import { failureText } from "../failure.ts";
import { t } from "../i18n/index.ts";
import "./tell.css";

export function ReadFailed({ error, retry }: { error: unknown; retry(): void }) {
  const said = failureText(error);
  return (
    <p className="read-failed" role="status">
      <span title={said.detail}>{said.kind === "offline" ? t("fail.offline") : t("fail.read")}</span>
      <button type="button" onClick={retry}>{t("fail.retry")}</button>
    </p>
  );
}
