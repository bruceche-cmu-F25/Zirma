import assert from "node:assert/strict";
import { test } from "node:test";
import { linkMatches, type PickLink } from "../src/pages/note/pickLinks.ts";

const link: PickLink = { id: "1", url: "https://example.com/rag", title: "What is RAG", site: "example.com", video: false, savedAt: "2026-12-07T00:00:00Z", topic: "机器学习" };

test("a saved link is found by every word typed, in its title, site, category or address, any case", () => {
  assert.ok(linkMatches(link, ""));
  assert.ok(linkMatches(link, "rag"));
  assert.ok(linkMatches(link, "what EXAMPLE"));
  assert.ok(linkMatches(link, "机器"));
  assert.ok(!linkMatches(link, "rag video"));
});
