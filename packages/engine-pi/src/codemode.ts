/** Pi's `codemode` tool as Zirma runs it: a script may call the session's other tools, each through the gate
 * (worker.ts), but not `models.*`. Pi runs those (decision models, image generation) straight on the user's model
 * credentials, past every `tool_call` hook, so the gate would neither ask nor log them; they stay off until a
 * design gives them their own question. */
import { createCodemodeExtension, type ExtensionFactory } from "@earendil-works/pi-coding-agent";

export function zirmaCodemode(): ExtensionFactory {
  return createCodemodeExtension({ models: false });
}
