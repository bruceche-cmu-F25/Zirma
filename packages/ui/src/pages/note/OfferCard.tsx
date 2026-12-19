/** 「Zirma 找来的」 (docs/design/notes-links-chats.md §5): the links, conversations and pages Zirma found for this page,
 * over the blurred page, in three groups, each with why it belongs, everything ticked. 「放进来 · N」 puts the ticked
 * ones in after the cursor, one line each; 「都不要」 turns them all down. What is unticked or turned down is never
 * brought to this page again (the home node keeps that). Closing the card decides nothing: the page offers it again.
 * The same card as the ones that pick links and conversations (PickCard.tsx), without the search: it is a short list
 * to look over, not to look through. */
import { useState } from "react";
import { t } from "../../i18n/index.ts";
import type { IconName } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { offerLeftOut, type OfferThing } from "./notesModel.ts";
import { PickItem } from "./PickCard.tsx";
import "./pick-card.css";

const GROUPS: ReadonlyArray<{ kind: OfferThing["kind"]; label: "notes.offer.links" | "notes.offer.chats" | "notes.offer.notes"; icon: IconName }> = [
  { kind: "link", label: "notes.offer.links", icon: "globe" },
  { kind: "chat", label: "notes.offer.chats", icon: "chat" },
  { kind: "note", label: "notes.offer.notes", icon: "page" },
];

export function OfferCard({ things, steps, titleOf, onPut, onNone, onClose }: {
  things: readonly OfferThing[];
  /** How many steps the offer has: one this card cannot show is left out of the yes (`offerLeftOut`). */
  steps: number;
  /** What the page itself calls a thing (a saved link's title, a conversation's), when it knows better. */
  titleOf?(thing: OfferThing): string | undefined;
  /** The yes, with the steps it leaves out: what was unticked, and any step not shown. */
  onPut(drop: readonly number[]): void;
  onNone(): void;
  onClose(): void;
}) {
  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set());
  const kept = things.filter((thing) => !off.has(thing.index)).length;
  const toggle = (index: number) => setOff((was) => {
    const next = new Set(was);
    if (!next.delete(index)) next.add(index);
    return next;
  });
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-linkpick nt-offer" role="dialog" aria-modal="true" aria-label={t("notes.offer.title")}>
        <div className="ev-card-head"><b>{t("notes.offer.title")}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        <div className="nt-offer-groups">
          {GROUPS.map((group) => {
            const mine = things.filter((thing) => thing.kind === group.kind);
            if (!mine.length) return null;
            return (
              <section key={group.kind}>
                <h3 className="nt-offer-group" id={`nt-offer-${group.kind}`}>{t(group.label)}</h3>
                <ul className="nt-linkpick-list" role="listbox" aria-multiselectable="true" aria-labelledby={`nt-offer-${group.kind}`}>
                  {mine.map((thing) => (
                    <PickItem key={thing.index} row={{ icon: group.icon, title: titleOf?.(thing) || thing.title, sub: thing.why }}
                      chosen={!off.has(thing.index)} onPress={() => toggle(thing.index)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="ev-foot">
          <span />
          <button type="button" className="ghost" onClick={onNone}>{t("notes.offer.none")}</button>
          <button type="button" disabled={!kept} onClick={() => onPut(offerLeftOut({ things, steps }, off))}>{t("notes.offer.put", { n: kept })}</button>
        </div>
      </div>
    </Pop>
  );
}
