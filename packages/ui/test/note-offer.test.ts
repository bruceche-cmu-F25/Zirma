/** What Zirma found for a page (docs/design/notes-links-chats.md §5), as the notes page reads it from the open
 * proposals: the newest quiet one whose every step brings a line to this page, each thing with what it is, what it is
 * called and why. Made-up proposals; no home node. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Proposal, ProposalStep } from "@zirma/protocol";
import { proposedOffer } from "../src/pages/note/notesModel.ts";

const bring = (page: string, text: string, preview: string, detail?: string): ProposalStep =>
  ({ op: "note.bring", input: { id: page, text, after: [], from: { conversation: "c1" }, mark: `m-${preview}` }, preview, ...(detail ? { detail } : {}) });
const proposal = (id: string, steps: ProposalStep[], more: Partial<Proposal> = {}): Proposal => ({
  id, state: "open", title: "Zirma found", summary: "Indexes", steps, subjects: [], openedSeq: 1, runId: "r1", conversationId: "c1",
  createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", expiresAt: "2026-12-19T10:00:00.000Z", decidedAt: null, outcome: null, quiet: true, ...more,
});

test("the things laid out for the page: links, conversations and pages, each with why, in their steps' order", () => {
  const offer = proposedOffer([proposal("p1", [
    bring("Indexes", "https://example.com/btree", "B-tree visualised", "同一个结构"),
    bring("Indexes", "[Range queries](zirma://chat/c_7)", "Range queries", "你问过"),
    bring("Indexes", "[[Databases/Postgres]]", "Postgres"),
  ])], "Indexes");
  assert.deepEqual(offer, { id: "p1", things: [
    { index: 0, kind: "link", line: "https://example.com/btree", address: "https://example.com/btree", title: "B-tree visualised", why: "同一个结构" },
    { index: 1, kind: "chat", line: "[Range queries](zirma://chat/c_7)", address: "c_7", title: "Range queries", why: "你问过" },
    { index: 2, kind: "note", line: "[[Databases/Postgres]]", address: "Databases/Postgres", title: "Postgres", why: "" },
  ] });
});

test("only an offer still waiting for this page counts, the newest first; anything else is not one", () => {
  const one = bring("Indexes", "https://example.com/a", "A");
  assert.equal(proposedOffer([proposal("p1", [one])], "Other"), null, "another page's");
  assert.equal(proposedOffer([proposal("p1", [one], { quiet: undefined })], "Indexes"), null, "one among what waits for the user is not the page's card");
  assert.equal(proposedOffer([proposal("p1", [one], { state: "declined" })], "Indexes"), null);
  assert.equal(proposedOffer([proposal("p1", [one], { stale: true })], "Indexes"), null);
  assert.equal(proposedOffer([proposal("p1", [one, { op: "note.edit", input: { id: "Indexes" }, preview: "x" }])], "Indexes"), null, "every step must bring a line");
  assert.equal(proposedOffer([proposal("p1", [one]), proposal("p2", [bring("Indexes", "https://example.com/b", "B")])], "Indexes")?.id, "p2");
});
