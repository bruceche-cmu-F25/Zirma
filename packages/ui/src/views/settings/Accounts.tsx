/** Settings → Accounts: Google, connected with one click (docs/design/settings-and-connections.md §3.1).
 *
 * Connecting opens Google's consent page in the system browser (the Mac app sends window.open there; a plain browser
 * may block it, so the waiting card has a link too). Google redirects back to the home node, which keeps the token in
 * the keychain. This page only starts the sign-in and watches it finish. Only on the Mac that holds the credentials.
 *
 * With two or more accounts each has a name, the one Mail and Calendar call it by, and with two or more that can send
 * one is where a new email goes from (docs/design/mail-accounts.md §4.6). Both are settings kept by address.
 */
import { useEffect, useRef, useState } from "react";
import { defaultMailbox, mailboxNames, type ConnectFlow, type ConnectStart, type GoogleAccount, type GoogleCapability, type GoogleCheck as Check, type MailboxSettings } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import { ACCOUNTS } from "../../coreReads.ts";
import { useRead } from "../../useRead.ts";
import { Logo } from "../../brand/Logo.tsx";
import { GoogleClientSetup } from "./GoogleClientSetup.tsx";
import { localeTag, t, useLocale, type Key } from "../../i18n/index.ts";
import { said as failureSaid, useProblem } from "../../shell/Problem.tsx";
import { failureWhy } from "../../failure.ts";

const CAPS: GoogleCapability[] = ["calRead", "calWrite", "mailRead", "mailModify", "mailSend"];
const capName = (id: GoogleCapability) => t(`settings.cap.${id}` as Key);
const capNote = (id: GoogleCapability) => t(`settings.cap.${id}.note` as Key);
type CheckState = { reading: true } | { error: string } | { result: Check };

const account = (email: string, action: string) => `/api/connections/google/${encodeURIComponent(email)}/${action}`;

/** What happened, kept as data so it is said again in the right language after a switch. */
type Said =
  | { kind: "connected"; email: string; missing: GoogleCapability[] }
  | { kind: "disconnected"; email: string; revoked: boolean };
function say(said: Said): string {
  if (said.kind === "disconnected") return t(said.revoked ? "settings.disconnected" : "settings.disconnected.local", { email: said.email });
  const missing = said.missing.length ? t("settings.notGranted", { caps: said.missing.map(capName).join(t("list.sep")), n: said.missing.length }) : "";
  return `${t("settings.connected", { email: said.email })}${missing ? ` ${missing}` : ""}`;
}

/** A sign-in in progress: which account it is for ("new" for another one), and its link. */
interface Pending { flow: ConnectStart; for: string }

/** What an account is called. Left empty it goes by the name worked out from its address, shown as the hint. Kept
 * when the field is left, or on Enter; `onSave` answers whether it was (a name that was not stays in the field). */
function AccountName({ label, name, worked, onSave }: { label: string; name: string; worked: string; onSave(next: string): Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const keep = () => {
    if (draft === null) return;
    if (draft.trim() === name) setDraft(null);
    else void onSave(draft.trim()).then((saved) => { if (saved) setDraft(null); });
  };
  return <input className="model-input set-account-name" aria-label={label} maxLength={40} autoComplete="off" placeholder={worked} value={draft ?? name}
    onChange={(event) => setDraft(event.target.value)} onBlur={keep}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); else if (event.key === "Escape") setDraft(null); }} />;
}

/** `setup`: inside the first run (shell/FirstRun.tsx), only connecting; `onConfigured` hears how many accounts there are.
 * `mailboxes`: the names the user gave their accounts, and the one a new email goes from (the settings). */
export function Accounts({ setup, onConfigured, mailboxes }: { setup?: boolean; onConfigured?(n: number): void; mailboxes?: MailboxSettings } = {}) {
  const api = useClient();
  const locale = useLocale();
  const read = useRead(ACCOUNTS);
  const data = read.data ?? null;
  const [error, setError] = useProblem();
  const [said, setSaid] = useState<Said | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // What a new connection asks for: reading by default; changing and sending only if ticked now (or switched on later).
  const [pick, setPick] = useState<GoogleCapability[]>(["calRead", "mailRead"]);
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const load = read.again;

  // Watch the sign-in until Google sends the browser back (or the user gives up).
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      api.request<ConnectFlow>(`/api/connections/flows/${pending.flow.id}`).then((flow) => {
        if (!alive.current || flow.status === "waiting") return;
        setPending(null);
        if (flow.status === "done") setSaid({ kind: "connected", email: flow.account, missing: flow.missing });
        else if (flow.status === "failed") setError(t("settings.failed", { error: flow.error }));
        void load();
      }, () => { setPending(null); void load(); });
    }, 1000);
    return () => clearInterval(timer);
  }, [pending, load]);

  const connect = (capabilities: GoogleCapability[], email?: string) => {
    setError(null);
    setSaid(null);
    api.request<{ flow: ConnectStart }>("/api/connections/google/connect", { capabilities, ...(email ? { account: email } : {}) }).then(({ flow }) => {
      setPending({ flow, for: email ?? "new" });
      const opened = window.open(flow.url, "_blank");
      if (opened) opened.opener = null;
    }, (reason: Error) => setError(reason));
  };
  const cancel = () => {
    if (!pending) return;
    void api.request(`/api/connections/flows/${pending.flow.id}/cancel`, {}).finally(() => setPending(null));
  };
  const toggle = (item: GoogleAccount, cap: GoogleCapability) => {
    if (item.capabilities.includes(cap)) api.request(account(item.email, "disable"), { capability: cap }).then(load, (reason: Error) => setError(reason));
    else connect([cap], item.email);
  };
  const check = (email: string) => {
    setChecks((current) => ({ ...current, [email]: { reading: true } }));
    api.request<Check>(account(email, "check")).then(
      (result) => setChecks((current) => ({ ...current, [email]: { result } })),
      (reason: Error) => { setChecks((current) => ({ ...current, [email]: { error: failureWhy(reason) } })); void load(); },
    );
  };
  const disconnect = (email: string) => {
    setConfirming(null);
    api.request<{ revoked: boolean }>(account(email, "disconnect"), {}).then(({ revoked }) => {
      setSaid({ kind: "disconnected", email, revoked });
      void load();
    }, (reason: Error) => setError(reason));
  };

  const checkLines = (state: CheckState): string[] => {
    if ("reading" in state) return [t("settings.check.reading")];
    if ("error" in state) return [t("settings.check.failed", { error: state.error })];
    const lines = [
      ...(state.result.calendar !== undefined ? [`✓ ${t("settings.check.calendar", { n: state.result.calendar })}`] : []),
      ...(state.result.gmail !== undefined ? [`✓ ${t("settings.check.gmail", { n: state.result.gmail.toLocaleString(localeTag(locale)) })}`] : []),
    ];
    return lines.length ? lines : [t("settings.check.none")];
  };

  const waitingCard = (where: string) => pending?.for === where && (
    <div className="set-flow">
      <div className="set-flow-head"><span className="pulse" />{t("settings.flow.waiting")}</div>
      <div className="set-actions">
        <a className="set-button" href={pending.flow.url} target="_blank" rel="noopener noreferrer">{t("settings.flow.open")}</a>
        <button type="button" className="set-button ghost" onClick={cancel}>{t("common.cancel")}</button>
      </div>
    </div>
  );

  const google = data?.google;
  const accounts = google ? google.accounts.length : null;
  const emails = google?.accounts.map((item) => item.email) ?? [];
  const given = mailboxes?.names ?? {};
  /** The name `email` goes by when the user gives it none: worked out among all the accounts, the others' names kept. */
  const worked = (email: string) => {
    const { [email.toLowerCase()]: _own, ...others } = given;
    return mailboxNames(emails, others).get(email) ?? email;
  };
  const rename = (email: string, name: string) => {
    const names = { ...given, [email.toLowerCase()]: name };
    if (!name) delete names[email.toLowerCase()];
    return api.settings({ mailboxes: { names } }).then(() => { setError(null); return true; }, (reason: Error) => { setError(reason); return false; });
  };
  // The same rule as the mail module's: the one chosen while it can send, else the first that can.
  const senders = (google?.accounts ?? []).filter((item) => item.capabilities.includes("mailSend")).map((item) => item.email).sort();
  const sendsFrom = defaultMailbox(senders, mailboxes?.defaultFrom);
  const sendFrom = (email: string) => { api.settings({ mailboxes: { defaultFrom: email } }).then(() => setError(null), (reason: Error) => setError(reason)); };
  // biome-ignore lint/correctness/useExhaustiveDependencies: says the count when it changes
  useEffect(() => { if (accounts !== null) onConfigured?.(accounts); }, [accounts]);
  return (
    <section className="set-section">
      {!setup && <h2>{t("settings.accounts")}</h2>}
      {!setup && <p className="quiet">{t("settings.accounts.sub")}</p>}
      {error && <p className="problem small" role="alert">{error}</p>}
      {!data && !!read.failed && !error && <p className="problem small" role="alert">{failureSaid(read.failed)}</p>}
      {said && <p className="set-message" role="status">{say(said)}</p>}

      {!setup && google?.accounts.map((item) => (
        <div className="set-rows" key={item.email}>
          <div className="set-row has-logo">
            <span className="set-logo" data-k="gray"><Logo name="google" /></span>
            <span className="set-name">{item.email}</span>
            <span className="set-note">{t("settings.googleAccount")}</span>
            <span className="set-end">
              {item.broken
                ? <span className="set-status need">{t("settings.status.reconnect")}</span>
                : <span className="set-status on">{t("settings.status.connected")}</span>}
              {item.broken
                ? <button type="button" className="set-button" onClick={() => connect(item.capabilities, item.email)}>{t("settings.reconnect")}</button>
                : <button type="button" className="set-button ghost" onClick={() => check(item.email)}>{t("settings.try")}</button>}
              <button type="button" className="set-button ghost" onClick={() => setConfirming(item.email)}>{t("settings.disconnect")}</button>
            </span>
          </div>
          {confirming === item.email && (
            <div className="set-flow">
              {t("settings.disconnect.confirm")}
              <div className="set-actions">
                <button type="button" className="set-button" onClick={() => disconnect(item.email)}>{t("settings.disconnect")}</button>
                <button type="button" className="set-button ghost" onClick={() => setConfirming(null)}>{t("common.cancel")}</button>
              </div>
            </div>
          )}
          {checks[item.email] && <div className="set-check small">{checkLines(checks[item.email]).map((line) => <div key={line}>{line}</div>)}</div>}
          {waitingCard(item.email)}
          {emails.length > 1 && (
            <div className="set-row sub has-logo set-account-called">
              <span className="set-name">{t("settings.mailbox.name")}</span>
              <span className="set-note">{t("settings.mailbox.name.note")}</span>
              <span className="set-end">
                {senders.length > 1 && senders.includes(item.email) && (
                  <button type="button" className="chip" aria-pressed={item.email === sendsFrom} title={t("settings.mailbox.default.note")}
                    onClick={() => { if (item.email !== sendsFrom) sendFrom(item.email); }}>
                    {t(item.email === sendsFrom ? "settings.mailbox.default" : "settings.mailbox.makeDefault")}
                  </button>
                )}
                <AccountName label={`${t("settings.mailbox.name")} · ${item.email}`} name={given[item.email.toLowerCase()] ?? ""} worked={worked(item.email)} onSave={(next) => rename(item.email, next)} />
              </span>
            </div>
          )}
          {CAPS.map((cap) => {
            const on = item.capabilities.includes(cap);
            return (
              <div className="set-row sub has-logo" key={cap}>
                <Logo name={cap.startsWith("cal") ? "google-calendar" : "gmail"} />
                <span className="set-name">{capName(cap)}</span>
                <span className="set-note">{capNote(cap)}</span>
                <span className="set-end">
                  <button type="button" className="switch" role="switch" aria-checked={on} aria-label={capName(cap)}
                    disabled={!!pending || item.broken} onClick={() => toggle(item, cap)} />
                </span>
              </div>
            );
          })}
        </div>
      ))}

      <div className="set-hero">
        <div className="set-hero-head">
          <span className="set-logo" data-k="gray"><Logo name="google" /></span>
          <div>
            <b>{google?.accounts.length ? t("settings.google.another") : "Google"}</b>
            <p className="quiet small">{t("settings.google.blurb")}</p>
          </div>
        </div>
        {google && !google.client.configured ? (
          <GoogleClientSetup onSaved={() => void load()} />
        ) : pending?.for === "new" ? waitingCard("new") : (
          <>
            <div className="chips set-chips">
              {CAPS.map((cap) => (
                <button type="button" key={cap} className="chip" aria-pressed={pick.includes(cap)}
                  onClick={() => setPick((current) => (current.includes(cap) ? current.filter((item) => item !== cap) : CAPS.filter((item) => item === cap || current.includes(item))))}>{capName(cap)}</button>
              ))}
            </div>
            <div className="set-actions">
              <button type="button" className="set-button" disabled={!google || !!pending || pick.length === 0}
                onClick={() => connect(pick)}>{t("settings.google.connect")}</button>
            </div>
          </>
        )}
        <p className="quiet small">{t("settings.google.privacy")}</p>
      </div>
    </section>
  );
}
