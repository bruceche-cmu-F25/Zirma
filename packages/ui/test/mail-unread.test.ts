import assert from "node:assert/strict";
import { test } from "node:test";
import type { MailMessage } from "@zirma/module-mail/types";
import { matchesFilter, messageKey } from "../src/pages/mail/model.ts";

const letter = (id: string, more: Partial<MailMessage> = {}) =>
  ({ id, account: "me@example.com", category: "primary", unread: true, inInbox: true, ...more }) as MailMessage;

test("a letter opened in Unread stays there once read, until the view is left", () => {
  const read = letter("a", { unread: false });
  const opened = new Set([messageKey(read)]);
  assert.equal(matchesFilter(read, "unread", null), false, "a read letter is not unread");
  assert.equal(matchesFilter(read, "unread", null, opened), true, "the one just opened keeps its row");
  assert.equal(matchesFilter(letter("b", { unread: false }), "unread", null, opened), false, "other read letters stay out");
  assert.equal(matchesFilter(letter("c"), "unread", null, opened), true);
});

test("an opened letter still leaves Unread when it leaves the inbox or the category", () => {
  const archived = letter("a", { unread: false, inInbox: false });
  assert.equal(matchesFilter(archived, "unread", null, new Set([messageKey(archived)])), false);
  const social = letter("b", { unread: false, category: "social" });
  assert.equal(matchesFilter(social, "unread", "primary", new Set([messageKey(social)])), false);
});
