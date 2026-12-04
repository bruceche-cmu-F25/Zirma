/** What opens over the calendar, one at a time: an event's details, the event being typed, the question before a delete. */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CalendarEvent, CalendarOp, CalendarPending } from "@zirma/module-calendar/types";
import { useClient } from "../../client.tsx";
import { Linked, OutLink } from "../../markdown/Linked.tsx";
import { t } from "../../i18n/index.ts";
import { calendarRefusal } from "../../shell/calendarRefusal.ts";
import { Select } from "../../shell/Select.tsx";
import { addDays, key, clock, minutesIn, dayDiff, draftWhen, eventWhen, sameWhen, whenText, type Shown, type Draft, type Target } from "./model.ts";
import { useProblem } from "../../shell/Problem.tsx";

/** What opens over the calendar: a card in the middle of the window, the page blurred behind it. One event's details,
 * the event being typed, and the question before a delete are all shown this way, one at a time in the same place.
 * Escape, or a click beside the card, puts it away. */
export function Pop({ onClose, children }: { onClose(): void; children: ReactNode }) {
  useEffect(() => {
    const escape = (press: KeyboardEvent) => { if (press.key === "Escape" && !press.isComposing) onClose(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  });
  return createPortal(
    <div className="ev-pop" role="presentation" onMouseDown={(down) => { if (down.target === down.currentTarget) onClose(); }}>{children}</div>,
    document.body,
  );
}

export function EventCard({ event, onClose, onEdit, onDelete, onSay }: { event: Shown; onClose(): void; onEdit?: () => void; onDelete?: () => void; onSay?: () => void }) {
  const api = useClient();
  const when = whenText(event);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useProblem();
  /** Yes or no to Zirma's proposal, from where it would land. */
  const decide = (yes: boolean) => {
    if (!event.proposed) return;
    setBusy(true);
    setError(null);
    (yes ? api.accept(event.proposed.id) : api.decline(event.proposed.id)).then(onClose, (reason: Error) => { setError(reason); setBusy(false); });
  };
  return (
    <div className="ev-edit ev-view" data-k={event.k} role="dialog" aria-modal="true" aria-label={event.title}>
      <div className="ev-card-head">
        <b><span className="mark" data-k={event.k} />{event.title}</b>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")} autoFocus>×</button>
      </div>
      <p>{when}</p>
      {event.location && <p><Linked text={event.location} /></p>}
      <p className="quiet">
        {event.calendar}
        {event.attendees > 1 && ` · ${t("cal.attendees", { n: event.attendees })}`}
        {event.response === "declined" && ` · ${t("cal.declined")}`}
        {event.response === "needsAction" && ` · ${t("cal.unanswered")}`}
      </p>
      <p className="ev-card-links">
        {onEdit && <button type="button" className="link" onClick={onEdit}>{t("cal.edit")}</button>}
        {/* Words about it go in the line under the page: the card steps aside. */}
        {onSay && <button type="button" className="link" onClick={onSay}>{t("say.open")}</button>}
        {onDelete && <button type="button" className="link ev-delete" onClick={onDelete}>{t("cal.delete")}</button>}
        {event.meeting && <OutLink href={event.meeting}>{t("cal.join")}</OutLink>}
        {event.link && <OutLink href={event.link}>{t("cal.open")}</OutLink>}
        {event.pending && <span className="quiet">{t("cal.pending")}</span>}
      </p>
      {event.proposed && (
        <>
          <p className="quiet">{t("cal.proposed")}</p>
          <div className="ev-foot">
            <span className={error ? "ev-error" : undefined} role={error ? "alert" : undefined}>{error}</span>
            <button type="button" className="ghost" disabled={busy} onClick={() => decide(false)}>{t("common.no")}</button>
            <button type="button" disabled={busy} onClick={() => decide(true)}>{event.proposed.steps > 1 ? t("inbox.acceptN", { n: event.proposed.steps }) : t("inbox.accept")}</button>
          </div>
        </>
      )}
    </div>
  );
}

/** Deleting an event cannot be taken back from here, so it is asked once, in the same kind of card over the page:
 * what goes, when it was, and who hears of it. */
export function DeleteAsk({ event, onClose, onDeleted }: { event: CalendarEvent; onClose(): void; onDeleted(change: CalendarPending): void }) {
  const api = useClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useProblem();
  const remove = () => {
    setBusy(true);
    setError(null);
    api.op("calendar.delete", { account: event.account, id: event.id }).then((response) => {
      const result = response.result as { error?: string };
      if (result.error && result.error !== "gone") return setError(calendarRefusal(result));
      onDeleted({ id: event.id, account: event.account, calendarId: event.calendarId, added: false, removed: true });
      onClose();
    }).catch((reason: Error) => setError(reason)).finally(() => setBusy(false));
  };
  const hint = event.attendees > 1 ? t("cal.tellsGuests", { n: event.attendees - 1 }) : event.recurring ? t("cal.deleteOne") : "";
  return (
    <div className="ev-edit ev-ask" data-k={event.k} role="alertdialog" aria-modal="true" aria-label={t("cal.deleteAsk", { title: event.title })}>
      <b>{t("cal.deleteAsk", { title: event.title })}</b>
      <p>{whenText(event)}{hint && ` · ${hint}`}</p>
      <div className="ev-foot">
        <span className={error ? "ev-error" : undefined} role={error ? "alert" : undefined}>{error}</span>
        <button type="button" className="ghost" onClick={onClose} autoFocus>{t("common.cancel")}</button>
        <button type="button" className="danger" disabled={busy} onClick={remove}>{t(busy ? "cal.deleting" : "cal.delete")}</button>
      </div>
    </div>
  );
}

/** The event being typed: its title, when it is, where it goes, and Save. Saving is the user's yes: it goes to Google
 * with no proposal in between, and `onSaved` gets what to draw until Google answers. */
export function EventEditor({ draft, targets, k, range, onChange, onClose, onSaved, onDelete }: {
  draft: Draft; targets: Target[]; k: string; range: { from: string; to: string };
  onChange(next: Draft): void; onClose(): void; onSaved(change: CalendarPending): void; onDelete?: () => void;
}) {
  const api = useClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useProblem();
  const event = draft.event;
  const when = draftWhen(draft);
  const set = (fields: Partial<Draft>) => { setError(null); onChange({ ...draft, ...fields }); };
  /** Moving the start keeps the length. */
  const setStart = (start: string) => {
    if (!/^\d\d:\d\d$/.test(start) || !/^\d\d:\d\d$/.test(draft.start) || !/^\d\d:\d\d$/.test(draft.end)) return set({ start });
    const length = (minutesIn(draft.end) - minutesIn(draft.start) + 1440) % 1440 || 60;
    set({ start, end: clock((minutesIn(start) + length) % 1440) });
  };
  const setDate = (date: string) => set({ date, endDate: date && draft.date && draft.endDate >= draft.date ? addDays(date, dayDiff(draft.date, draft.endDate)) : date });
  const wraps = !draft.allDay && !draft.span && !!when && draft.end <= draft.start;

  const save = (submit?: FormEvent) => {
    submit?.preventDefault();
    const title = draft.title.trim(), location = draft.location.trim(), notes = draft.notes?.trim();
    if (!when || !title || saving) return;
    let op: CalendarOp, input: Record<string, unknown>, change: CalendarPending;
    if (event) {
      const changes = {
        ...(title !== event.title ? { title } : {}), ...(sameWhen(when, eventWhen(event)) ? {} : { when }),
        ...(location !== (event.location ?? "") ? { location } : {}), ...(notes !== undefined && notes !== draft.notesWere.trim() ? { notes } : {}),
      };
      if (!Object.keys(changes).length) return onClose();
      op = "calendar.edit";
      input = { account: event.account, id: event.id, ...changes };
      change = { id: event.id, account: event.account, calendarId: event.calendarId, added: false, ...changes };
    } else {
      op = "calendar.create";
      input = { account: draft.account, calendarId: draft.calendarId, title, when, ...(location ? { location } : {}), ...(notes ? { notes } : {}) };
      change = { id: "", account: draft.account, calendarId: draft.calendarId, added: true, title, when, ...(location ? { location } : {}) };
    }
    setSaving(true);
    setError(null);
    api.op(op, input).then((response) => {
      const result = response.result as { id?: string; k?: string; error?: string };
      if (result.error && result.error !== "nothing") return setError(calendarRefusal(result));
      if (!result.error) onSaved({ ...change, id: result.id ?? change.id, ...(result.k ? { k: result.k } : {}) });
      onClose();
    }).catch((reason: Error) => setError(reason)).finally(() => setSaving(false));
  };

  const hint = event && event.attendees > 1 ? t("cal.tellsGuests", { n: event.attendees - 1 }) : event?.recurring ? t("cal.onlyThis") : "";
  return (
    <form className="ev-edit" data-k={k} role="dialog" aria-modal="true" aria-label={t(event ? "cal.edit" : "cal.newEvent")} onSubmit={save}
      onKeyDown={(press) => { if (!press.nativeEvent.isComposing && press.key === "Enter" && (press.metaKey || press.ctrlKey)) save(); }}>
      <div className="ev-card-head">
        <input className="ev-title" value={draft.title} onChange={(change) => set({ title: change.target.value })} placeholder={t("cal.title")} aria-label={t("cal.title")} maxLength={300} autoFocus />
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button>
      </div>
      <div className="ev-when">
        <input type="date" value={draft.date} min={event ? undefined : range.from} max={event ? undefined : range.to} onChange={(change) => setDate(change.target.value)} aria-label={t("cal.date")} required />
        {draft.allDay ? (
          <><span>–</span><input type="date" value={draft.endDate} min={draft.date} onChange={(change) => set({ endDate: change.target.value })} aria-label={t("cal.endDate")} required /></>
        ) : (
          <>
            <span className="ev-times">
              <input type="time" value={draft.start} onChange={(change) => setStart(change.target.value)} aria-label={t("cal.start")} required />
              <span>–</span>
              <input type="time" value={draft.end} onChange={(change) => set({ end: change.target.value })} aria-label={t("cal.end")} required />
            </span>
            {wraps && <span className="quiet">{t("cal.nextDay")}</span>}
            {draft.span > 0 && <span className="quiet">{t("cal.plusDays", { n: draft.span })}</span>}
          </>
        )}
        <label className="ev-allday"><input type="checkbox" aria-label={t("cal.allDay")} checked={draft.allDay} onChange={(change) => set({ allDay: change.target.checked, span: 0, endDate: draft.endDate >= draft.date ? draft.endDate : draft.date })} />{t("cal.allDay")}</label>
      </div>
      {!event && targets.length > 1 && (
        <Select className="ev-field field-select" value={`${draft.account}|${draft.calendarId}`} label={t("cal.calendar")}
          onChange={(next) => { const target = targets.find((candidate) => key({ account: candidate.account, calendarId: candidate.id }) === next); if (target) set({ account: target.account, calendarId: target.id }); }}
          options={targets.map((target) => ({ value: `${target.account}|${target.id}`, label: `${target.name}${targets.some((other) => other.account !== target.account) ? ` · ${target.account}` : ""}` }))} />
      )}
      <input className="ev-field" value={draft.location} onChange={(change) => set({ location: change.target.value })} placeholder={t("cal.location")} aria-label={t("cal.location")} maxLength={300} />
      <textarea className="ev-field" rows={2} value={draft.notes ?? ""} disabled={draft.notes === null} onChange={(change) => set({ notes: change.target.value })} placeholder={t("cal.notes")} aria-label={t("cal.notes")} maxLength={4000} />
      <div className="ev-foot">
        {onDelete && <button type="button" className="ghost ev-delete" onClick={onDelete}>{t("cal.delete")}</button>}
        <span className={error ? "ev-error" : "quiet"} role={error ? "alert" : undefined}>{error ?? hint}</span>
        <button type="button" className="ghost" onClick={onClose}>{t("common.cancel")}</button>
        <button type="submit" disabled={!when || !draft.title.trim() || saving}>{t(saving ? "cal.saving" : "cal.save")}</button>
      </div>
    </form>
  );
}
