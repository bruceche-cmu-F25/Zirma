import { useState, type ReactNode } from "react";
import { useClient } from "../client.tsx";
import { Logo } from "../brand/Logo.tsx";
import { t } from "../i18n/index.ts";
import { useTell } from "./Tell.tsx";
import { localTime } from "../time.ts";

/** `name`: what the account is called (the user's own name for it, else one worked out from its address). */
export interface Source { account: string; name?: string; syncedAt: string | null; error: string | null; reconnect: boolean }


/** Where a mirrored page's data comes from, under that service's mark: not connected (go to Settings), can't be
 * read (why), or when it was read, with a button to read it again now. With more than one account, each that can't be
 * read is named, and the time is the oldest read: every account is at least that fresh. `children`: what the page chooses from that
 * source (the calendar's calendars), at the row's far end. */
export function SourceBar({ module, mark, sources, notConnected, children }: { module: string; mark: string; sources: Source[]; notConnected: string; children?: ReactNode }) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const tell = useTell();
  const refresh = () => {
    setBusy(true);
    api.syncModule(module).catch((error: unknown) => tell.failed(error, { retry: refresh })).finally(() => setBusy(false));
  };
  if (!sources.length) {
    return <p className="source-bar"><Logo name={mark} /><span>{notConnected}</span><a href="#p=core.settings">{t("src.connect")}</a></p>;
  }
  const several = sources.length > 1;
  const called = (source: Source) => source.name ?? source.account;
  const broken = sources.filter((source) => source.error);
  const reconnect = broken.filter((source) => source.reconnect);
  const read = sources.map((source) => source.syncedAt).filter((at): at is string => !!at).sort().at(0);
  return (
    <div className="source-bar" data-problem={broken.length ? true : undefined}>
      <Logo name={mark} />
      {reconnect.length > 0 && <>
        <span>{several ? t("src.reconnect.named", { names: reconnect.map(called).join(t("list.sep")), n: reconnect.length }) : t("src.reconnect")}</span>
        <a href="#p=core.settings">{t("src.connect")}</a>
      </>}
      {broken.filter((source) => !source.reconnect).map((source) => (
        <span key={source.account} title={source.account}>{several ? t("src.error.named", { name: called(source), error: source.error! }) : t("src.error", { error: source.error! })}</span>
      ))}
      {!broken.length && read && <span>{t("src.synced", { when: localTime(read) })}</span>}
      <button type="button" className="ghost small" disabled={busy} onClick={refresh}>{t(busy ? "src.refreshing" : "src.refresh")}</button>
      {children}
    </div>
  );
}
