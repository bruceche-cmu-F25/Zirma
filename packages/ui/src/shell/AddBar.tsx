import { useRef, type ReactNode } from "react";

/** The small pills that go with what is being set (a day, an hour, an area, a topic): quiet until they are set. The
 * line they first sat in (the add bar of the todo and link pages) is gone; the file keeps its name until goal mode,
 * which imports it too, has left zirma (docs/design/goals-branch.md). */

const ICONS = {
  day: <path d="M3.5 5.5h13v11h-13zM3.5 8.5h13M7 3.5v3M13 3.5v3" />,
  hour: <><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.5" /></>,
  tag: <><path d="M3.5 3.5h6l7 7-6 6-7-7z" /><circle cx="7" cy="7" r="1" /></>,
  clear: <path d="M6.5 6.5l7 7M13.5 6.5l-7 7" />,
};

/** A pill with a picker lying unseen over it: our Select, or a date or time field (opened with the system's own picker). */
export function Pill({ icon, text, set, k, label, onClear, children }: {
  icon: keyof typeof ICONS; text: string; set: boolean; k?: string; label: string; onClear?: () => void; children: ReactNode;
}) {
  return (
    <span className="add-pill" data-set={set || undefined} data-k={set ? k : undefined} title={label}>
      <svg viewBox="0 0 20 20" aria-hidden="true">{ICONS[icon]}</svg>
      <span className="add-pill-text">{text}</span>
      {children}
      {set && onClear && (
        <button type="button" className="add-pill-clear" onClick={onClear} aria-label={label}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{ICONS.clear}</svg>
        </button>
      )}
    </span>
  );
}

/** A date or an hour, picked with the system's own picker. */
export function PickerPill({ type, value, onChange, icon, empty, text, label, k }: {
  type: "date" | "time"; value: string; onChange(value: string): void; icon: keyof typeof ICONS; empty: string; text?: string; label: string; k?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Pill icon={icon} text={value ? text ?? value : empty} set={!!value} k={k} label={label} onClear={() => onChange("")}>
      <input ref={input} type={type} value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}
        onClick={() => { try { input.current?.showPicker(); } catch { /* not every browser has it; the field still takes typing */ } }} />
    </Pill>
  );
}
