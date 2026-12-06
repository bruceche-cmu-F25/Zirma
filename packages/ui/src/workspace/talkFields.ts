import { createContext, useContext, useLayoutEffect, type RefObject } from "react";

/** The fields the user writes to Zirma in, while they are on screen: the ask bar's and a conversation's composer. */
export interface TalkFields {
  bar: HTMLTextAreaElement | null;
  composer: HTMLTextAreaElement | null;
  /** How words and files are put in each field by something else (a page's ways to start it, files dropped on it). */
  bring?: Partial<Record<"bar" | "composer", (input: Brought) => void>>;
}

/** Words to put in a field (in place of what is there), files to attach, or both. */
export interface Brought { text?: string; files?: readonly File[] }

/** The workspace keeps them, so that whatever puts the cursor where Zirma is talked to (⌘J, the Mac app's hotkey)
 * asks the workspace rather than searching the document for a class name. Null outside a workspace (the figure's
 * own window): a field there is nobody's to find. */
export const TalkFieldsContext = createContext<RefObject<TalkFields> | null>(null);

/** Puts a component's field among the workspace's while it is mounted. In a layout effect, so the field is there
 * by the frame after the one that drew it; after every commit, because the element is the component's to swap. */
export function useTalkField<K extends "bar" | "composer">(kind: K, field: RefObject<TalkFields[K]>, bring?: (input: Brought) => void): void {
  const fields = useContext(TalkFieldsContext);
  useLayoutEffect(() => {
    const element = field.current;
    if (!fields || !element) return;
    fields.current[kind] = element;
    if (bring) fields.current.bring = { ...fields.current.bring, [kind]: bring };
    return () => {
      if (fields.current[kind] === element) fields.current[kind] = null;
      if (bring && fields.current.bring?.[kind] === bring) fields.current.bring = { ...fields.current.bring, [kind]: undefined };
    };
  });
}
