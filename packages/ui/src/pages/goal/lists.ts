/** What is a goal's (docs/design/desk.md §17.1, §17.7): its two lists, as the home node says them with what was done here
 * since (benchBook.ts); and what is its own without being on a list, the pages of its folder and the conversations begun
 * in it. */
import { useEffect, useMemo } from "react";
import type { GoalHands, GoalSummary, GoalThings } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import type { StateResponse, ThingConversation } from "@zirma/protocol";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { listsNow, listsRead, type GoalBenches } from "./benchBook.ts";
import { useBooksVersion } from "./useBenches.ts";

interface ListsOf {
  /** Undefined until they are read. */
  lists: GoalThings | undefined;
  /** Why they could not be read, while there is nothing to show. */
  failed: unknown;
  again(): void;
}
export function useLists(goal: GoalBenches): ListsOf {
  const version = useBooksVersion();
  const { data, failed, again } = useRead<GoalThings>(query("goal.things", { id: goal.id }));
  useEffect(() => { if (data) listsRead(goal, data); }, [goal, data]);
  const lists = useMemo(() => listsNow(goal, data), [goal, data, version]);
  return { lists, failed: lists ? null : failed, again: () => void again() };
}

/** Whether a page is one of a goal's own: in its folder, at any depth, and not its overview, one of its workbenches, its
 * own file, one of Zirma's or a folder that only holds others. The folder on the shelf says how many there are. */
export const ownPage = (page: NotePage, goal: Pick<GoalSummary, "folder" | "page">, covers: ReadonlySet<string>): boolean =>
  page.file !== false && !page.zirma && page.id.startsWith(`${goal.folder}/`) && !covers.has(page.id) && page.id !== goal.page;

const handsChange = (state: StateResponse) => `${state.revisions?.goal} ${state.revisions?.todo} ${(state.automations ?? []).map((one) => `${one.id} ${one.enabled} ${one.nextAt}`).join()}`;
/** A goal's work by whose hands it is in (modules/goals hands.ts): its to-dos and its automations, read again when
 * either list changes, here, on their own pages or by Zirma. */
export const useHands = (goal: string) => useRead<GoalHands>(query("goal.hands", { id: goal }, { follows: handsChange }));

/** When a conversation starts, ends or says something. */
const talksChange = (state: StateResponse) => `${state.conversations.length} ${state.conversations.reduce((latest, one) => (one.updatedAt > latest ? one.updatedAt : latest), "")}`;
const NO_TALKS: readonly ThingConversation[] = [];
/** The conversations begun in a goal: on its overview, its main thread, or a page of its folder. */
export function useTalksIn(goal: string): readonly ThingConversation[] {
  return useRead<readonly ThingConversation[]>(query("goal.talks", { id: goal }, { follows: talksChange })).data ?? NO_TALKS;
}
