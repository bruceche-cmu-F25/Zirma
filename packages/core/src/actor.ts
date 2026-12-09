/** Zirma itself, as the actor of an event, a page's history or a preference. Stored as "alfred", the product's first
 * name: the value is in every world's rows and CHECK constraints (docs/design/rename-zirma.md), so it stays, and code
 * says ASSISTANT_ACTOR. @zirma/protocol has the same; a test keeps the two equal. */
export const ASSISTANT_ACTOR = "alfred" as const;
export type AssistantActor = typeof ASSISTANT_ACTOR;
