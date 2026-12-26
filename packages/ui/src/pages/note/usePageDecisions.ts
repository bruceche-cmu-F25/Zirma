/** The user's yes or no to what Zirma proposes for the open page: a change to its words or its place (a suggestion of
 * a tidying, or one proposed in a conversation: docs/design/notes-suggestions.md S1), and what Zirma found to bring
 * into it (notes-links-chats.md §5). A yes is said on the bottom line with the way to take it back. */
import { useMemo, useState } from "react";
import type { Conversation, Proposal } from "@zirma/protocol";
import type { NotesSnapshot, Suggestion } from "@zirma/module-notes/types";
import { ApiError } from "../../api.ts";
import { failureKind, refusedCode } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { ExecutedProposal } from "../../proposalResult.ts";
import { proposalOf, proposedOffer, undoWhy, type OfferThing } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import type { PickLink } from "./pickLinks.ts";
import { marksOf, receiptOf, takeBack, type Receipt } from "./receipt.ts";
import type { OpenPage } from "./useOpenPage.ts";
import type { PageMoves } from "./usePageMoves.ts";

export function usePageDecisions({ open, moves, snapshot, proposals, savedLinks, conversations }: {
  open: OpenPage;
  moves: PageMoves;
  snapshot: NotesSnapshot | undefined;
  proposals: readonly Proposal[] | undefined;
  savedLinks: readonly PickLink[] | undefined;
  conversations: readonly Conversation[] | undefined;
}) {
  const { api, tell, act, op } = useNoteOps();
  const { at, detail, saved, reload, history } = open;

  // What Zirma found for this page: its card comes up over the page, everything ticked. Closed undecided, it waits in
  // the line at the top of the page; decided, it is gone once the node says so.
  const found = useMemo(() => (detail && !detail.zirma && detail.id === at ? proposedOffer(proposals ?? [], detail.id) : null), [proposals, detail, at]);
  const [foundAside, setFoundAside] = useState<{ id: string; decided: boolean } | null>(null);
  const offerTitle = (thing: OfferThing): string | undefined =>
    thing.kind === "link" ? savedLinks?.find((link) => link.url === thing.address)?.title
    : thing.kind === "chat" ? conversations?.find((one) => one.id === thing.address)?.title
    : snapshot?.pages.find((one) => one.id.toLowerCase() === thing.address.toLowerCase())?.title;

  /** A yes to a proposal that changed pages went through: what it wrote is said on the bottom line (`said`, from the
   * receipt), with the way to take it back, last first (receipt.ts). The one path for a suggestion said yes to and
   * for what Zirma found. Taking it back says what it could not take back, and why: the page changed there since,
   * or the home node could not be asked (then it can be tried again). Only a yes known to have written nothing
   * offers no undo. */
  const sayDone = async (proposal: ExecutedProposal, said: (receipt: Receipt) => string, page: string | null) => {
    const applied = (marks: readonly string[]) => api.query<Record<string, string | null>>("note.applied", { marks });
    const receipt = await receiptOf(marksOf(proposal), applied);
    const undo = act(async () => {
      const back = await takeBack(receipt, { applied, undo: (entry) => op("note.undo", { entry }) });
      if (page) await reload(page);
      history.refresh();
      if (back.error !== undefined) tell.failed(back.error, { retry: () => void undo() });
      else if (back.kept.length) tell.say({ text: back.undone ? t("notes.undo.some", { n: back.kept.length }) : t(undoWhy(back.kept[0].reason)) });
    });
    tell.say({ text: said(receipt), ...(receipt.read && !receipt.entries.length ? {} : { undo }) });
  };

  /** A decision on what was found is out of sight at once. When it did not reach the home node, or the home node
   * failed, the offer is still open, so it comes back as it was (the card, or the line at the top). A refusal means it
   * was settled elsewhere or can no longer be done: it stays away. */
  const decideFound = async (id: string, decision: () => Promise<void>, failed: (error: unknown) => void) => {
    const was = foundAside?.id === id ? foundAside : null;
    setFoundAside({ id, decided: true });
    try {
      await decision();
    } catch (error) {
      if (failureKind(error) !== "refused") setFoundAside((now) => (now?.id === id && now.decided ? was : now));
      failed(error);
    }
  };
  /** The yes to what was found, without what was unticked or not shown: one change to the page, taken back as one. */
  const putOffer = act(async (id: string, drop: readonly number[]) => {
    if (!detail) return;
    const page = detail.id;
    if (!await saved()) return;
    await decideFound(id, async () => {
      const { proposal } = await api.accept(id, undefined, drop);
      // How many went in is the receipt's to say: a thing the page came to name while the offer waited is not put in
      // twice, and when the receipt could not be read no number is said.
      await sayDone(proposal, (receipt) => !receipt.read ? t("notes.offer.in") : receipt.applied ? t("notes.offer.done", { n: receipt.applied }) : t("notes.offer.already"), page);
    }, (error) => {
      if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.offer.failed") });
      else tell.failed(error);
    });
    await reload(page);
    history.refresh();
  });
  /** 「都不要」: none of it, and none of it again on this page. */
  const noOffer = act(async (id: string) => {
    await decideFound(id, async () => { await api.decline(id); }, (error) => { if (failureKind(error) !== "refused") tell.failed(error); });
  });

  /** The user's yes or no to one of the assistant's suggestions. A yes can be taken back from the line at the foot. */
  const decide = act(async (suggestion: Suggestion, accept: boolean) => {
    if (!await saved()) return;
    const id = proposalOf(suggestion.id);
    if (id) {
      try {
        if (!accept) await api.decline(id);
        else {
          const { proposal } = await api.accept(id);
          // As a yes to a suggestion: it can be taken back. Each change went into the page's history under the mark it
          // was proposed with (docs/design/notes-suggestions.md S1); taken back last first.
          await sayDone(proposal, () => t("notes.sug.done"), detail?.id ?? null);
          // A move said yes to: the page is now under the other one, by its own name there; the window goes with it.
          if (suggestion.kind === "move" && detail) {
            const name = detail.id.split("/").pop()!;
            moves.openMoved(detail.id, suggestion.under ? `${suggestion.under}/${name}` : name);
            return;
          }
        }
      } catch (error) {
        if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.sug.stale") });
        else tell.failed(error);
      }
      if (detail) await reload(detail.id);
      return;
    }
    const answer = await op("note.suggestion", { id: suggestion.id, accept }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    // Refused (gone, or the page changed), or no longer fitting the page and put away: said the same.
    if ("refused" in answer || answer.stale) tell.say({ text: t("notes.sug.stale") });
    else if (accept) tell.say({ text: t("notes.sug.done"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); if (detail) await reload(answer.id ?? detail.id); }) } : {}) });
    if (!("refused" in answer) && !answer.stale && accept && suggestion.kind === "move" && answer.id && answer.id !== detail?.id) {
      if (detail) moves.openMoved(detail.id, answer.id);
      else moves.openNew(answer.id);
      return;
    }
    if (detail) await reload(detail.id);
  });

  return { found, foundAside, setFoundAside, offerTitle, putOffer, noOffer, decide };
}
