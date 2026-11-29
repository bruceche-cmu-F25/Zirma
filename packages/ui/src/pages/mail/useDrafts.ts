/** Every draft there is to show: Zirma's (the `mail.send` steps of open proposals) and the user's own, and which
 * message each one answers. */
import { useCallback, useMemo, useRef } from "react";
import type { StateResponse } from "@zirma/protocol";
import type { SendInput } from "@zirma/module-mail/types";
import { COMPOSE, VIEW, type Draft, type OwnDraft } from "./model.ts";

export interface Drafts {
  all: Draft[];
  /** The message a draft answers: the one it replies to, or the one picked when Zirma was asked for it. */
  answers(draft: Draft): string | null;
  /** The draft to show under a message: Zirma's newest comes before the user's own. */
  answering(message: string): Draft | undefined;
  /** Whether a draft is still to be written out in front of the user, and how to say it has been. */
  shownWritten(draft: Draft | undefined): { written: boolean; onWritten(): void };
}

export function useDrafts(state: Pick<StateResponse, "proposals" | "runs">, own: readonly OwnDraft[]): Drafts {
  const { proposals, runs } = state;
  const all = useMemo<Draft[]>(() => [
    // One being rewritten is not offered: the page shows the new version being written in its place.
    ...(proposals ?? []).filter((proposal) => !proposal.revising).flatMap((proposal) => proposal.steps.flatMap((step, index): Draft[] => (step.op === "mail.send"
      ? [{ kind: "zirma", key: `${proposal.id}:${index}`, input: step.input as SendInput, at: proposal.createdAt, proposal, index }] : []))),
    ...own.map((draft): Draft => ({ kind: "own", ...draft })),
  ], [proposals, own]);

  // Zirma's drafts that turned up while the page was open are written out when first shown, once. Those that
  // were already waiting when it opened are simply there.
  const known = useRef<Set<string> | null>(null);
  const fresh = useRef(new Set<string>());
  for (const draft of all) if (draft.kind === "zirma" && known.current && !known.current.has(draft.key)) fresh.current.add(draft.key);
  known.current = new Set(all.map((draft) => draft.key));

  const answers = useCallback((draft: Draft): string | null => {
    if (draft.input.replyTo) return `${draft.input.account}|${draft.input.replyTo.id}`;
    if (draft.kind !== "zirma") return null;
    const asked = runs.find((run) => run.id === draft.proposal.runId)?.context;
    return asked?.view === VIEW && asked.selection && asked.selection.id !== COMPOSE ? `${draft.input.account}|${asked.selection.id}` : null;
  }, [runs]);

  return {
    all, answers,
    answering: (message) => all.filter((draft) => answers(draft) === message).sort((a, b) => (a.kind === b.kind ? b.at.localeCompare(a.at) : a.kind === "zirma" ? -1 : 1))[0],
    shownWritten: (draft) => ({ written: !!draft && fresh.current.has(draft.key), onWritten: () => { if (draft) fresh.current.delete(draft.key); } }),
  };
}
