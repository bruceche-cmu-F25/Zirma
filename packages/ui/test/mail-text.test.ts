import assert from "node:assert/strict";
import { test } from "node:test";
import { wordedLinkParts } from "@zirma/words/links";
import { trimMail } from "../src/pages/mail/trim.ts";

test("a mail's link shows its words; bare addresses are still links", () => {
  assert.deepEqual(wordedLinkParts("Read [the full story](https://x.example/a?u=1) or www.shop.example."), [
    "Read ", { url: "https://x.example/a?u=1", text: "the full story" }, " or ", { url: "https://www.shop.example/", text: "www.shop.example" }, ".",
  ]);
  assert.deepEqual(wordedLinkParts("[Foo](https://en.wikipedia.org/wiki/Foo_(bar))"), [{ url: "https://en.wikipedia.org/wiki/Foo_(bar)", text: "Foo" }]);
  assert.deepEqual(wordedLinkParts("[not a link](javascript:alert(1))"), ["[not a link](javascript:alert(1))"]);
});

const reply = (tail: string) => `Thanks, clause 4 needs another pass.\n\nBest,\nLeo\n${tail}`;

test("earlier mail under an answer is folded: Gmail, wrapped, Chinese and Outlook forms, or quoted lines at the end", () => {
  for (const tail of [
    "\nOn Tue, Dec 2, 2026 at 10:14 AM Sam <b@example.com> wrote:\n> Here it is.",
    "\nOn Tue, Dec 2, 2026 at 10:14 AM Sam <\nb@example.com> wrote:\n> Here it is.",
    "\n在 2026年12月2日周二 10:14，Sam <b@example.com> 写道：\n> 给你。",
    "\n-----Original Message-----\nFrom: Sam\nSent: Tuesday\nHere it is.",
    "\nFrom: Sam <b@example.com>\nSent: Tuesday, December 2, 2026\nTo: Leo\nHere it is.",
    "\n> Here it is.\n>\n> Sam",
  ]) {
    const trimmed = trimMail(reply(tail));
    assert.equal(trimmed?.shown, "Thanks, clause 4 needs another pass.\n\nBest,\nLeo", tail);
    assert.equal(trimmed?.kind, "quote");
  }
});

test("a signature is folded; answers between quotes, a sentence saying someone wrote, or a mail that is all quote stay whole", () => {
  assert.deepEqual(trimMail(reply("--\nLeo Chen | Studio\nconfidential")), { shown: "Thanks, clause 4 needs another pass.\n\nBest,\nLeo", rest: "--\nLeo Chen | Studio\nconfidential", kind: "signature" });
  assert.equal(trimMail(reply("-- \nLeo Chen\n\nOn Mon, Dec 1 Sam wrote:\n> hi"))?.kind, "quote", "the signature above a quote folds with it");
  assert.equal(trimMail("> Can you sign?\nYes, Friday.\n> And the fee?\nAgreed."), null);
  assert.equal(trimMail("The reviewer wrote:\nlooks good"), null);
  assert.equal(trimMail("On Mon, Dec 1 Sam wrote:\n> hi"), null);
  assert.equal(trimMail("Plain note"), null);
});
