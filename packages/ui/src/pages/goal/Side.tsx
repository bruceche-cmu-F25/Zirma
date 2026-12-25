/** What the goals' sides are made of (docs/design/desk.md §17.1). An open theme's (ThemeSide.tsx) has the way back above,
 * then rows, two of which hold what is the theme's; the shelf's (ShelfSide.tsx) has the same. The first rows are as large
 * and stand where the pages of the other modes do (`.nav-item`); what is under one is a tree, further in, its rows the
 * notes' own (shell/side-tree.css), as the notes' tree stands among them. What else can be done with a row is at its
 * end while the pointer or the cursor is on it. */
import type { CSSProperties, DragEventHandler, ReactNode } from "react";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import type { DropProps } from "./drag.ts";
import type { Fold } from "./folds.ts";

export function Side({ label, back, onBack, end, children }: {
  label: string;
  /** Where the way back leads. */
  back: string;
  onBack(): void;
  /** Across from it. */
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <nav className="gl-nav" aria-label={label}>
      <div className="gl-up">
        <button type="button" className="side-back gl-back" onClick={onBack} title={back}><Icon name="back" /><span>{back}</span></button>
        {end}
      </div>
      <div className="gl-nav-scroll">{children}</div>
    </nav>
  );
}

/** The small name over rows of one kind. */
export const SideLabel = ({ children }: { children: ReactNode }) => <p className="nav-label">{children}</p>;

/** What is under one of the first rows. */
export const SideKids = ({ children }: { children: ReactNode }) => <div className="gl-kids" role="group">{children}</div>;

const Twist = () => <Icon name="forward" />;

/** One of the first rows that holds things of one kind: the icon of the module they are from, in that module's colour, its
 * name, which folds them away and out again once there are any, and at the right the way to add one. */
export function SideGroup({ icon, hue, name, add, onAdd, acts, drop, fold, has, lit, children }: {
  icon: IconName; hue: string; name: string; add: string;
  onAdd(by: HTMLElement): void;
  acts?: ReactNode; drop?: DropProps;
  fold: Fold;
  /** Whether there is anything in it. */
  has: boolean;
  /** What is in use is in it, which only it says while it is folded. */
  lit?: boolean;
  children?: ReactNode;
}) {
  const what = <><span className="gl-mark" data-k={hue}><Icon name={icon} /></span><span className="gl-group-name">{name}</span></>;
  return (
    <section className="gl-group" aria-label={name}>
      <div className="gl-group-h" data-lit={(lit && !fold.open) || undefined} {...drop}>
        {has
          ? <button type="button" className="gl-group-fold" aria-expanded={fold.open} onClick={fold.onToggle}>{what}<Twist /></button>
          : <span className="gl-group-fold">{what}</span>}
        {has && fold.open && acts}
        <button type="button" className="nt-ib" aria-haspopup="dialog" onClick={(event) => onAdd(event.currentTarget)} aria-label={add} title={add}><Icon name="plus" /></button>
      </div>
      {has && fold.open && <SideKids>{children}</SideKids>}
    </section>
  );
}

export function SideRow({ mark, name, under, title, depth, open, onToggle, current, lit, gone, onOpen, onDrag, onMenu, end, drop }: {
  mark?: ReactNode;
  name: string;
  /** A small line under the name: the theme it is in. */
  under?: string;
  /** Said under the pointer; the name itself when there is nothing more to say. */
  title?: string;
  /** In a tree: how far in it stands; one of the first rows has none. And for one with rows under it, whether they show
   * and the triangle that says so. */
  depth?: number;
  open?: boolean;
  onToggle?(): void;
  /** The one in use. */
  current?: boolean;
  /** Out beside the one in use. */
  lit?: boolean;
  /** No longer there: it opens nothing. */
  gone?: boolean;
  onOpen(): void;
  onDrag?: DragEventHandler<HTMLElement>;
  /** Its menu, beside the button pressed: a right-click and the row's ···. */
  onMenu?(by: HTMLElement): void;
  /** After the name. */
  end?: ReactNode;
  drop?: DropProps;
}) {
  const twist = onToggle && <button type="button" className="nt-tw" data-open={open || undefined} aria-expanded={!!open} onClick={onToggle} aria-label={t("shelf.unfold", { name })}><Twist /></button>;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dragging and the right button are more ways to do what its buttons do
    <div className="nt-node gl-row" data-first={depth === undefined || undefined} data-plain={!mark || undefined} data-two={under !== undefined || undefined} data-current={current || undefined} data-lit={lit || undefined} data-gone={gone || undefined} style={depth ? { "--d": depth } as CSSProperties : undefined}
      draggable={!!onDrag} onDragStart={onDrag} onContextMenu={onMenu && ((event) => { event.preventDefault(); onMenu(event.currentTarget); })} {...drop}>
      {depth !== undefined && (twist ?? <span className="nt-tw-space" />)}
      <button type="button" className="nt-node-main" aria-current={current ? "page" : undefined} aria-disabled={gone || undefined} title={title ?? name} onClick={() => { if (!gone) onOpen(); }}>
        {mark}<span className="nt-name">{name}{under !== undefined && <small>{under}</small>}</span>{end}
      </button>
      {depth === undefined && twist}
      {onMenu && <button type="button" className="nt-add" onClick={(event) => onMenu(event.currentTarget)} aria-haspopup="menu" aria-label={t("desks.more", { name })} title={t("desks.moreShort")}><Icon name="more" /></button>}
    </div>
  );
}
