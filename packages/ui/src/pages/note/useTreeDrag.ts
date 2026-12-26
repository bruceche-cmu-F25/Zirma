/** Dragging in the tree (notes.md 4.5): a page dropped on another's top or bottom edge goes before or after it, on its
 * middle inside it. Under another parent it moves (its file and the pages under it, links following), then takes its
 * place there. */
import { useState } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import type { TreeDrag } from "./NoteTree.tsx";
import { dropPlan } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import type { OrdersHere } from "./order.ts";
import type { OpenPage } from "./useOpenPage.ts";
import type { PageMoves } from "./usePageMoves.ts";

export function useTreeDrag({ pages, open, moves, orders, expand }: {
  pages: NotePage[];
  open: OpenPage;
  moves: PageMoves;
  /** This device's order for each level: a page put before or after another makes its level the user's own order. */
  orders: OrdersHere;
  /** Opens a page's row in the tree, so the page dropped into it is seen. */
  expand(page: string): void;
}): { drag: TreeDrag; /** The user's pages, in the order a drop just gave them. */ yours: NotePage[] } {
  const { tell, act, op, nameTaken } = useNoteOps();
  const { at, saved } = open;
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<TreeDrag["over"]>(null);
  // A drop shows its order at once; the page list from the home node takes over once it has it (put down while
  // rendering, so the order never flickers back).
  const [placed, setPlaced] = useState<{ parent: string | null; ids: string[] } | null>(null);
  if (placed && placed.ids.every((id, rank) => pages.find((one) => one.id === id)?.rank === rank)) setPlaced(null);
  const yours = pages.filter((one) => !one.zirma)
    .map((one) => (placed && one.parent === placed.parent && placed.ids.includes(one.id) ? { ...one, rank: placed.ids.indexOf(one.id) } : one));

  const dropPage = act(async () => {
    const id = held, target = over;
    setHeld(null);
    setOver(null);
    const plan = id && target ? dropPlan(pages, yours, id, target) : null;
    if (!id || !plan) return;
    let now = id;
    if (plan.move) {
      const opened = !!at && (at === id || at.startsWith(`${id}/`));
      if (opened && !await saved()) return;
      const moved = await op("note.move", { id, parent: plan.parent }).catch(nameTaken);
      if (!moved?.id) return;
      now = moved.id;
      tell.say({ text: plan.parent ? t("notes.moved", { to: plan.parent.split("/").pop()! }) : t("notes.movedTop") });
      if (opened) moves.openNew(now + at!.slice(id.length));
    }
    if (plan.into) { expand(plan.into); return; }
    const ids = plan.order(now);
    // Put before or after another: the user's own order for the pages there, so the tree shows them in that order.
    orders.set(plan.parent, "place");
    setPlaced({ parent: plan.parent, ids });
    await op("note.order", { parent: plan.parent, ids }).catch((error: unknown) => { setPlaced(null); throw error; });
  });

  return {
    yours,
    drag: {
      held, over,
      start: setHeld,
      hover: setOver,
      drop: () => void dropPage(),
      end: () => { setHeld(null); setOver(null); },
    },
  };
}
