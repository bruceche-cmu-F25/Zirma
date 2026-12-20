/** What devices see of the core is declared once, in @zirma/protocol (its opening note says why); the core imports it.
 * A copy here would drift from the protocol without the compiler noticing, as one did before the core imported them. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const DECLARED = /^export (?:interface|type|const|function|class) (\w+)/gm;
const declared = (text: string) => new Set([...text.matchAll(DECLARED)].map((match) => match[1]!));

/** Names the core declares again on purpose. Each of the first six is the core's stricter form of the protocol's type,
 * built on it (`Required<WireRun>`): what the core always sets, where an older home node may leave a field out.
 * LiveUpdate is another thing: what a run says as it goes, which the home node turns into the protocol's message. */
const OWN_FORMS = new Set(["Run", "Conversation", "Project", "Notice", "UserSettings", "Automation", "LiveUpdate"]);

test("the core keeps no copy of a protocol type or list: it imports them", () => {
  const protocol = declared(readFileSync(new URL("../../protocol/src/index.ts", import.meta.url), "utf8"));
  const src = new URL("../src/", import.meta.url);
  const copies: string[] = [];
  for (const file of readdirSync(src).filter((name) => name.endsWith(".ts"))) {
    for (const name of declared(readFileSync(new URL(file, src), "utf8"))) {
      if (protocol.has(name) && !OWN_FORMS.has(name)) copies.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(copies, []);
});

test("the core's own forms build on the protocol's types instead of repeating their fields", () => {
  const src = new URL("../src/", import.meta.url);
  const text = readdirSync(src).filter((name) => name.endsWith(".ts")).map((file) => readFileSync(new URL(file, src), "utf8")).join("\n");
  for (const name of OWN_FORMS) {
    if (name === "LiveUpdate") continue;
    assert.match(text, new RegExp(`^export type ${name} = (Required|Omit)<`, "m"), name);
  }
});
