import { useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons.tsx";
import { matching } from "./matching.ts";

export interface Choice {
  value: string;
  label: string;
  /** A shorter name for the trigger on a narrow bar; the menu always shows `label`. */
  short?: string;
  disabled?: boolean;
}

interface SelectProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange" | "children"> {
  /** Names the control for screen readers and heads the open menu. */
  label: string;
  value: string;
  options: Choice[];
  onChange(value: string): void;
  icon?: ReactNode;
  /** What the closed trigger shows in place of the chosen option's name. */
  children?: ReactNode;
  /** The trigger lies unseen over its parent (a pill, a phone title), which draws what is chosen. */
  cover?: boolean;
  /** A long list (pages of the notes): a field at the top of the open menu finds options by words in their names.
   * `placeholder` is the field's hint; `none` what the menu says when no name has the words. */
  search?: { placeholder: string; none: string };
}

/** The highlight of an open menu in which nothing is left to highlight (a search that found nothing). */
const NOTHING = "\u0000";

/**
 * Our own select, in place of the browser's: a native <select> opens the system's menu (on a Mac, an NSMenu with
 * its blue highlight), which no page style reaches and which differs on every computer the web app runs on.
 * A select-only combobox: focus stays on the trigger, so Tab follows the page's normal order; the menu is portalled
 * to the body and placed above or below the trigger, wherever there is more room.
 */
export function Select({ label, value, options, onChange, icon, children, cover, search, className, title, disabled, ...rest }: SelectProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", time: 0 });
  const followKeyboard = useRef(true);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const open = highlight !== null;
  const searchable = !!search;
  // What the menu lists: every option, or those a search found.
  const visible = search && query ? matching(options, query) : options;
  const enabled = visible.filter((option) => !option.disabled);
  const selected = options.find((option) => option.value === value);
  const initial = highlight === NOTHING ? undefined : selected && !selected.disabled && visible.includes(selected) ? selected : enabled[0];
  const active = enabled.find((option) => option.value === highlight) ?? initial;
  const activeIndex = active ? visible.indexOf(active) : -1;
  const shown = selected?.label ?? value;
  const close = () => { setHighlight(null); setQuery(""); };
  /** The search's words changed: the first option that has them is the one Enter takes. */
  const find = (words: string) => {
    setQuery(words);
    followKeyboard.current = true;
    setHighlight(matching(options, words).find((option) => !option.disabled)?.value ?? NOTHING);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: placed while it is open; the listeners act on the menu as it is then
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!;
    const popup = menu.current!;
    const position = () => {
      const anchor = button.getBoundingClientRect();
      if (anchor.bottom <= 0 || anchor.top >= window.innerHeight) { close(); return; }
      const inset = 8, gap = 5;
      const above = anchor.top - inset - gap, below = window.innerHeight - anchor.bottom - inset - gap;
      popup.style.minWidth = `${Math.min(window.innerWidth - inset * 2, Math.max(156, anchor.width))}px`;
      popup.style.maxHeight = `${Math.max(0, Math.min(324, Math.max(above, below)))}px`;
      // Its laid-out size: getBoundingClientRect would measure it shrunk while it scales in (styles.css choice-in).
      const box = { width: popup.offsetWidth, height: popup.offsetHeight };
      const roomBelow = below >= Math.min(box.height, 200);
      const under = roomBelow || below >= above;
      popup.dataset.side = under ? "below" : "above";
      popup.style.top = `${under ? anchor.bottom + gap : anchor.top - gap - box.height}px`;
      popup.style.left = `${Math.max(inset, Math.min(anchor.left, window.innerWidth - box.width - inset))}px`;
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.contains(target) && !popup.contains(target)) close();
    };
    const scrolled = (event: Event) => { if (!popup.contains(event.target as Node)) position(); };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(button);
    resize.observe(popup);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", position);
    return () => {
      resize.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", position);
      typed.current.text = "";
      followKeyboard.current = true;
    };
  }, [open]);

  // With a search, the cursor goes to its field when the menu opens (after a letter typed on the trigger, past it).
  useLayoutEffect(() => {
    if (!open || !searchable) return;
    const input = field.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }, [open, searchable]);

  useLayoutEffect(() => {
    if (open && followKeyboard.current && activeIndex >= 0) {
      document.getElementById(`${id}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex, id]);

  const choose = (option: Choice) => {
    close();
    // The search field goes with the menu: the cursor comes back to the trigger.
    if (search) trigger.current?.focus();
    if (option.value !== value) onChange(option.value);
  };
  /** Keys in the search field: arrows move through what it found, Enter takes it, Escape and Tab close the menu. */
  const fieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const key = event.key;
    followKeyboard.current = true;
    if (key === "ArrowDown" || key === "ArrowUp") {
      if (!enabled.length) return;
      const at = active ? enabled.indexOf(active) : -1;
      const next = at + (key === "ArrowDown" ? 1 : -1);
      setHighlight(enabled[Math.max(0, Math.min(next, enabled.length - 1))].value);
    } else if (key === "Enter") {
      if (active) choose(active);
    } else if (key === "Escape" || key === "Tab") {
      close();
      trigger.current?.focus();
      // The search is portalled to the body. Continue the normal tab order from its trigger.
      if (key === "Tab") return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey || !active) return;
    followKeyboard.current = true;
    const key = event.key;
    if (key === "Tab") { close(); return; }
    if (key === "Escape") { if (!open) return; close(); }
    else if (key === "Enter" || key === " ") {
      if (open) choose(active);
      else setHighlight(active.value);
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      const next = enabled.indexOf(active) + (key === "ArrowDown" ? 1 : -1);
      setHighlight(open ? enabled[Math.max(0, Math.min(next, enabled.length - 1))].value : active.value);
    } else if (key === "Home" || key === "End") {
      if (!open) return;
      setHighlight(enabled[key === "Home" ? 0 : enabled.length - 1].value);
    } else if (key.length === 1 && search && key !== " ") {
      find(key);
    } else if (key.length === 1) {
      const now = Date.now(), letter = key.toLocaleLowerCase();
      const prefix = now - typed.current.time < 600 && typed.current.text !== letter ? typed.current.text + letter : letter;
      typed.current = { text: prefix, time: now };
      const from = enabled.indexOf(active) + (prefix.length === 1 ? 1 : 0);
      const match = [...enabled.slice(from), ...enabled.slice(0, from)].find((option) => option.label.toLocaleLowerCase().startsWith(prefix));
      if (match) { if (open) setHighlight(match.value); else choose(match); }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return <>
    <button type="button" {...rest} ref={trigger} className={`choice-trigger${cover ? " choice-cover" : ""}${className ? ` ${className}` : ""}`} role={searchable && open ? undefined : "combobox"}
      aria-label={`${label}: ${shown}`} title={title ?? (cover ? undefined : `${label}: ${shown}`)} disabled={disabled || !options.some((option) => !option.disabled)}
      aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? id : undefined}
      aria-activedescendant={!searchable && open && activeIndex >= 0 ? `${id}-${activeIndex}` : undefined}
      onClick={(event) => { event.currentTarget.focus(); if (open) close(); else setHighlight(initial?.value ?? NOTHING); }}
      onBlur={(event) => { if (!menu.current?.contains(event.relatedTarget as Node)) close(); }} onKeyDown={keyDown}>
      {!cover && <>
        {icon}
        {children ?? <span className="choice-value">{selected?.short ? <><span className="choice-long">{selected.label}</span><span className="choice-short">{selected.short}</span></> : shown}</span>}
        <svg className="caret" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
      </>}
    </button>
    {open && createPortal(
      <div ref={menu} className="choice-menu"
        onMouseDown={(event) => { if (event.target !== field.current) event.preventDefault(); }}>
        <div className="choice-heading" aria-hidden="true">{label}</div>
        {search && (
          <input ref={field} className="choice-search" type="search" role="combobox" value={query} placeholder={search.placeholder} aria-label={search.placeholder}
            aria-autocomplete="list" aria-expanded="true" aria-controls={id} aria-activedescendant={activeIndex >= 0 ? `${id}-${activeIndex}` : undefined} autoComplete="off" spellCheck={false}
            onChange={(event) => find(event.target.value)} onKeyDown={fieldKeyDown}
            onBlur={(event) => { if (event.relatedTarget !== trigger.current && !menu.current?.contains(event.relatedTarget as Node)) close(); }} />
        )}
        {search && visible.length === 0 && <div className="choice-none" role="status">{search.none}</div>}
        <div id={id} role="listbox" aria-label={label}>
          {visible.map((option, index) => (
            <button type="button" role="option" key={option.value} id={`${id}-${index}`} tabIndex={-1}
              className="choice-option" aria-selected={option.value === value} disabled={option.disabled}
              aria-disabled={option.disabled || undefined} data-active={index === activeIndex || undefined}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse" && !option.disabled && index !== activeIndex) {
                  followKeyboard.current = false;
                  setHighlight(option.value);
                }
              }}
              onClick={() => choose(option)}>
              <span>{option.label}</span>{option.value === value && <Icon name="check" />}
            </button>
          ))}
        </div>
      </div>, document.body,
    )}
  </>;
}
