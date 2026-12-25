/** The shelf's side (docs/design/desk.md §17.1), from the top: the search, every theme (the page beside it, and a tree of
 * them: ShelfTree.tsx), those put away, and the views lately open. The settings are at its foot, as on every page (the app's own). */
import type { RefObject } from "react";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Find, RecentRows, type FindTo, type Shelved } from "./Find.tsx";
import { ShelfTree } from "./ShelfTree.tsx";
import { SideRow } from "./Side.tsx";

export function ShelfSide({ shelved, to, field, archived, onAll, onGroup, onArchived }: {
  shelved: Shelved; to: FindTo;
  /** The search, for ⌘K. */
  field: RefObject<HTMLInputElement | null>;
  /** The folders put away are the ones beside it. */
  archived: boolean;
  onAll(): void; onGroup(group: string): void; onArchived(): void;
}) {
  return (
    <nav className="gl-nav" aria-label={t("page.goals")}>
      <Find shelved={shelved} to={to} field={field}>
        <ShelfTree shelved={shelved} to={to} current={!archived} onAll={onAll} onGroup={onGroup} />
        <SideRow mark={<span className="gl-mark"><Icon name="archive" /></span>} name={t("shelf.archived")} current={archived} onOpen={onArchived} />
        <RecentRows shelved={shelved} to={to} />
      </Find>
    </nav>
  );
}
