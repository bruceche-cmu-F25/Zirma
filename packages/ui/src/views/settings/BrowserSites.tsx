/** Settings → Accounts, in the Mac app: the sites that may have the user signed in, in the web pages the app opens
 * (docs/design/dev-terminal-browser.md §5.5). Signing out of one clears what it keeps on this Mac. The app says only
 * their names, and says them to this page alone: nothing here goes to the home node. */
import { useState } from "react";
import { desktop } from "../../desktop.ts";
import { t } from "../../i18n/index.ts";
import type { Read } from "../../reads.ts";
import { said, useProblem } from "../../shell/Problem.tsx";
import { useRead } from "../../useRead.ts";

const app = desktop?.browser;
/** Read again when the window comes back to the front, as a page opened meanwhile may have been signed in to. */
const SITES: Read<string[]> | null = app?.sites ? { key: "app browser-sites", run: () => app.sites!(), looked: true } : null;

export function BrowserSites() {
  const read = useRead(SITES);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useProblem();
  if (!SITES) return null;

  const signOut = async (site: string | null) => {
    setBusy(true);
    setProblem(null);
    setConfirming(false);
    try { await app?.signOut?.(site); } catch (error) { setProblem(error); }
    await read.again();
    setBusy(false);
  };
  const sites = read.data;
  return (
    <section className="set-section">
      <h2>{t("sites.title")}</h2>
      <p className="quiet small">{t("sites.sub")}</p>
      {!!(problem || read.failed) && <p className="problem small" role="alert">{problem ?? said(read.failed)}</p>}
      {sites?.length === 0 && <p className="quiet small">{t("sites.none")}</p>}
      {!!sites?.length && (
        <>
          <div className="set-rows">
            {sites.map((site) => (
              <div className="set-row set-site" key={site}>
                <span className="set-name">{site}</span>
                <span className="set-end">
                  <button type="button" className="set-button ghost" disabled={busy} aria-label={t("sites.outOf", { site })} onClick={() => void signOut(site)}>{t("sites.out")}</button>
                </span>
              </div>
            ))}
          </div>
          {confirming ? (
            <div className="set-flow">
              {t("sites.all.confirm")}
              <div className="set-actions">
                <button type="button" className="set-button" onClick={() => void signOut(null)}>{t("sites.all")}</button>
                <button type="button" className="set-button ghost" onClick={() => setConfirming(false)}>{t("common.cancel")}</button>
              </div>
            </div>
          ) : (
            <div className="set-actions"><button type="button" className="set-button ghost" disabled={busy} onClick={() => setConfirming(true)}>{t("sites.all")}</button></div>
          )}
        </>
      )}
    </section>
  );
}
