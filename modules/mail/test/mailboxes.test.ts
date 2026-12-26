/** More than one mailbox (docs/design/mail-accounts.md §4.1, §4.2): what each is called, which one a run means, and
 * which one a new email goes from. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_MIGRATIONS, declineProposal, listOpenProposals, openWorld, splitAnswer, updateSettings, type World } from "@zirma/core";
import { assistantTools, runTools, type GoogleService } from "@zirma/module-kit";
import { mailModule, syncMail, type MailSnapshot } from "../src/index.ts";

const world = (): World => openWorld(":memory:", [...CORE_MIGRATIONS, ...mailModule.migrations]);
const signal = new AbortController().signal;
const b64 = (text: string) => Buffer.from(text).toString("base64url");

function message(id: string, from: string, subject: string, at: number) {
  return {
    id, threadId: `t-${id}`, labelIds: ["INBOX"], snippet: `about ${subject}`, internalDate: String(Date.UTC(2026, 10, 19, at)),
    payload: { mimeType: "text/plain", headers: [{ name: "From", value: from }, { name: "To", value: "me" }, { name: "Subject", value: subject }], body: { data: b64(`Text of ${subject}`) } },
  };
}

/** Two mailboxes that can both send. Gmail numbers each mailbox's messages by itself: both hold an `m1`. */
const BOXES: Record<string, Record<string, ReturnType<typeof message>>> = {
  "me@gmail.com": { m1: message("m1", "Leo <leo@studio.example>", "Contract", 3), m2: message("m2", "Ana <ana@example.com>", "Dinner", 2) },
  "me@school.example": { m1: message("m1", "Dean <dean@school.example>", "Thesis", 4), m3: message("m3", "Lab <lab@school.example>", "Seminar", 1) },
};

function fakeGoogle(emails: string[] = Object.keys(BOXES)): GoogleService {
  return {
    accounts: () => emails.map((email) => ({ email, capabilities: ["mailRead", "mailSend"] })),
    async session(email) {
      const box = BOXES[email]!;
      return {
        async send() { throw new Error("nothing is sent in this test"); },
        async get(url) {
          const parsed = new URL(url);
          if (parsed.pathname.endsWith("/messages")) return { messages: /is:(unread|starred|important)/.test(parsed.searchParams.get("q") ?? "") ? [] : Object.keys(box).map((id) => ({ id })) };
          const raw = box[decodeURIComponent(parsed.pathname.split("/messages/")[1]!)]!;
          return parsed.searchParams.get("format") === "minimal" ? { id: raw.id, labelIds: raw.labelIds } : raw;
        },
      };
    },
  };
}

/** A mail tool as a run calls it: a refusal comes back as words. */
async function call(w: World, name: string, params: Record<string, unknown>): Promise<string> {
  const tool = runTools(w, [mailModule]).find((candidate) => candidate.name === name)!;
  return splitAnswer(await tool.execute(params, signal)).text;
}

/** Proposes one email and takes the proposal back: the account it would go from and to whom, or why it was refused. */
async function proposed(w: World, params: Record<string, unknown>): Promise<string> {
  const tool = assistantTools(w, [mailModule]).find((candidate) => candidate.name === "propose")!;
  const said = splitAnswer(await tool.execute({ title: "Send?", summary: "", calls: [{ tool: "mail_send", params }] }, signal)).text;
  const [proposal] = listOpenProposals(w);
  if (!proposal) return said;
  declineProposal(w, proposal.id);
  const input = proposal.steps[0]!.input as { account: string; to: string[] };
  return `${input.account} -> ${input.to.join(", ")}`;
}

test("with one mailbox nothing names it: the listing and a message read as they did", async () => {
  const w = world();
  await syncMail(w, { google: fakeGoogle(["me@gmail.com"]) });
  const list = await call(w, "mail_list", {});
  assert.doesNotMatch(list, /mailbox/i);
  assert.match(list, /^\[m1\] .* · Leo <leo@studio\.example> · Contract — about Contract$/m);
  assert.doesNotMatch(await call(w, "mail_read", { id: "m1" }), /^Mailbox:/m);
  assert.equal((mailModule.snapshot!(w) as MailSnapshot).sources[0]!.name, "gmail");
});

test("with two mailboxes a listing says which each message is in, by the mailbox's name, and can list one alone", async () => {
  const w = world();
  await syncMail(w, { google: fakeGoogle() });
  const lines = (await call(w, "mail_list", {})).split("\n");
  assert.equal(lines[0], "Mailboxes: gmail <me@gmail.com>, school <me@school.example>.");
  assert.deepEqual(lines.slice(1).map((line) => line.replace(/^\[(\w+)\].* · (\w+) — .*\(mailbox: (.+)\)$/, "$1 $2 $3")), ["m1 Thesis school", "m1 Contract gmail", "m2 Dinner gmail", "m3 Seminar school"]);

  const only = (text: string) => text.split("\n").slice(1).map((line) => line.match(/· (\w+) — /)![1]);
  assert.deepEqual(only(await call(w, "mail_list", { mailbox: "School" })), ["Thesis", "Seminar"], "by its name, whatever the case");
  assert.deepEqual(only(await call(w, "mail_list", { mailbox: "me@gmail.com" })), ["Contract", "Dinner"], "or by its address");
  assert.equal(await call(w, "mail_list", { mailbox: "work" }), "No mailbox work. The user's mailboxes: gmail <me@gmail.com>, school <me@school.example>.");

  // The user's own name for a mailbox, from Settings, is what it goes by everywhere, and the devices hear of it.
  updateSettings(w, { mailboxes: { names: { "me@school.example": "学校" } } });
  assert.match(await call(w, "mail_list", { mailbox: "学校" }), /^Mailboxes: gmail <me@gmail\.com>, 学校 <me@school\.example>\.\n\[m1\].*\(mailbox: 学校\)\n/);
  assert.deepEqual((mailModule.snapshot!(w) as MailSnapshot).sources.map((source) => source.name), ["gmail", "学校"]);
  assert.ok(mailModule.snapshotAfter!.some((prefix) => "settings.changed".startsWith(prefix)), "a change of name is sent to the devices");

  updateSettings(w, { mailboxes: { names: { "me@school.example": "Mine", "me@gmail.com": "mine" } } });
  assert.match(await call(w, "mail_list", { mailbox: "mine" }), /^More than one mailbox is called mine: say which by its address \(mine <me@gmail\.com>, Mine <me@school\.example>\)\.$/);
});

test("an id that two mailboxes hold is never guessed at: the run says which mailbox", async () => {
  const w = world();
  await syncMail(w, { google: fakeGoogle() });
  assert.equal(await call(w, "mail_read", { id: "m1" }), "Message m1 is in more than one mailbox (gmail <me@gmail.com>, school <me@school.example>): say which with mailbox.");
  const read = await call(w, "mail_read", { id: "m1", mailbox: "school" });
  assert.match(read, /^From: Dean <dean@school\.example>\n/);
  assert.match(read, /^Mailbox: school <me@school\.example>$/m);
  assert.match(await call(w, "mail_read", { id: "m2" }), /^From: Ana <ana@example\.com>\n(.*\n)*Mailbox: gmail <me@gmail\.com>\n/, "an id only one mailbox holds needs no mailbox");
  assert.match(await call(w, "mail_read", { id: "m3", mailbox: "gmail" }), /^No message m3 in the inbox mirror/, "and is not found in another");

  // A reply: `from` says which of the two is answered, and that is where the answer goes from.
  assert.match(await proposed(w, { reply_to: "m1", body: "Yes." }), /Message m1 is in more than one mailbox .*: say which with from\./);
  assert.equal(await proposed(w, { reply_to: "m1", body: "Yes.", from: "school" }), "me@school.example -> dean@school.example");
  assert.equal(await proposed(w, { reply_to: "m1", body: "Yes.", from: "me@gmail.com" }), "me@gmail.com -> leo@studio.example");
  assert.equal(await proposed(w, { reply_to: "m3", body: "Yes." }), "me@school.example -> lab@school.example");
  assert.match(await proposed(w, { reply_to: "m3", body: "Yes.", from: "gmail" }), /reply goes from the account the message came to, me@school\.example/);
});

test("a new email goes from the mailbox named, by name or address, else from the user's default", async () => {
  const w = world();
  await syncMail(w, { google: fakeGoogle() });
  const letter = { to: ["ana@example.com"], subject: "Hi", body: "Hi Ana" };
  const snapshot = () => (mailModule.snapshot!(w) as MailSnapshot).defaultFrom;

  assert.equal(await proposed(w, letter), "me@gmail.com -> ana@example.com", "no default chosen: the first that can send");
  assert.equal(snapshot(), "me@gmail.com");
  assert.equal(await proposed(w, { ...letter, from: "school" }), "me@school.example -> ana@example.com");
  assert.equal(await proposed(w, { ...letter, from: "Me@School.example" }), "me@school.example -> ana@example.com");
  assert.match(await proposed(w, { ...letter, from: "work" }), /No mailbox work\. The user's mailboxes: gmail <me@gmail\.com>, school <me@school\.example>\./);

  updateSettings(w, { mailboxes: { defaultFrom: "me@school.example" } });
  assert.equal(await proposed(w, letter), "me@school.example -> ana@example.com", "the default the user chose in Settings");
  assert.equal(snapshot(), "me@school.example");
  assert.equal(await proposed(w, { ...letter, from: "gmail" }), "me@gmail.com -> ana@example.com", "a mailbox named still wins");

  // A default that can no longer send (its permission taken away, or the account disconnected) is passed over.
  w.db.prepare("UPDATE mail_sources SET can_send = 0 WHERE account = 'me@school.example'").run();
  assert.equal(await proposed(w, letter), "me@gmail.com -> ana@example.com");
  assert.equal(snapshot(), "me@gmail.com");
  w.db.prepare("UPDATE mail_sources SET can_send = 0").run();
  assert.match(await proposed(w, letter), /has not let Zirma send/);
  assert.equal(snapshot(), null);
});
