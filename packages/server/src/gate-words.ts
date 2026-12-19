/** What the user is asked before one of the engine's own tools goes on (core gate.ts), in their language, from the
 * shared dictionary. The core has no words of its own; the home node hands it these when it builds the run drain. */
import type { GateWords } from "@zirma/core";
import { translate } from "@zirma/words/dict";

export const gateWords: GateWords = (question, locale, assistant) =>
  question.kind === "call"
    ? translate(locale, question.server ? "gate.callOf" : "gate.call", { assistant, tool: question.tool, ...(question.server ? { server: question.server } : {}) })
    : translate(locale, `gate.${question.kind}`, { assistant });
