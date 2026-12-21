/** A web address in a page is shown as a card (docs/design/notes-interaction.md §3.2): what the home node read of the
 * page is kept by address, read once, and served to devices from here. The reader is a stand-in that counts its
 * calls; the world is in memory. Also the addresses and times a page draws as a video and a jump in it (media.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { createNotesModule } from "../src/index.ts";
import { cardAddress, cardFile, cardOf, CARD_RETRY_MS, lookUpCard, type ReadCard } from "../src/cards.ts";
import { mediaKind, playerAddress, stampOf, stamps, videoOf } from "../src/media.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8]);

function setup() {
  const module = createNotesModule({ defaultRoot: "/nonexistent" });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const calls: Array<{ url: string; cover: boolean }> = [];
  let fail = false;
  const read: ReadCard = async (url, { cover }) => {
    calls.push({ url, cover });
    if (fail) throw new Error("not reached");
    return { title: "  MapReduce:   Simplified Data Processing ", site: "research.google", description: "A paper.", icon: { type: "image/png", bytes: PNG }, cover: cover ? { type: "image/webp", bytes: PNG } : null };
  };
  const options = { webOn: true, cover: false, language: "en" };
  return { module, world, calls, read, options, failing(on: boolean) { fail = on; } };
}

test("A card is read once, kept by address, and its icon is one of the module's files", async () => {
  const { module, world, calls, read, options } = setup();
  const card = await lookUpCard(world, "https://research.google/pubs/mapreduce/#abstract", read, options);
  assert.deepEqual(card, {
    url: "https://research.google/pubs/mapreduce/", state: "read", title: "MapReduce: Simplified Data Processing", site: "research.google", description: "A paper.",
    icon: card!.icon,
  });
  assert.match(card!.icon!, /^card-[0-9a-f]{32}-icon$/);
  // The same page by another fragment is the same card, and nothing is read again.
  assert.deepEqual(await lookUpCard(world, "https://research.google/pubs/mapreduce/", read, options), card);
  assert.deepEqual(cardOf(world, "https://research.google/pubs/mapreduce/#top"), card);
  assert.equal(calls.length, 1);
  assert.deepEqual(module.file!(world, card!.icon!), { type: "image/png", bytes: PNG });
  assert.equal(module.file!(world, card!.icon!.replace("-icon", "-cover")), null, "no cover was asked for");
  assert.equal(cardFile(world, "card-nope-icon"), null);
  assert.equal(cardFile(world, "../etc/passwd"), null);
});

test("A video's card keeps its cover, one card for its short address and its page", async () => {
  const { world, calls, read, options } = setup();
  const card = await lookUpCard(world, "https://youtu.be/cQP8WApzIQQ?si=shared", read, { ...options, cover: true });
  assert.deepEqual(calls, [{ url: "https://www.youtube.com/watch?v=cQP8WApzIQQ", cover: true }]);
  assert.deepEqual(cardFile(world, card!.cover!), { type: "image/webp", bytes: PNG });
  assert.deepEqual(await lookUpCard(world, "https://www.youtube.com/watch?v=cQP8WApzIQQ", read, { ...options, cover: true }), card);
  assert.equal(calls.length, 1, "read once");
});

test("Two askers at once read the page once", async () => {
  const { world, calls, read, options } = setup();
  const [one, two] = await Promise.all([lookUpCard(world, "https://example.com/a", read, options), lookUpCard(world, "https://example.com/a", read, options)]);
  assert.deepEqual(one, two);
  assert.equal(calls.length, 1);
});

test("A page that could not be read is remembered, and tried again later", async () => {
  const { world, calls, read, options, failing } = setup();
  failing(true);
  const start = Date.parse("2026-12-05T10:00:00Z");
  assert.deepEqual(await lookUpCard(world, "https://example.com/gone", read, { ...options, now: start }), { url: "https://example.com/gone", state: "failed" });
  assert.deepEqual(await lookUpCard(world, "https://example.com/gone", read, { ...options, now: start + CARD_RETRY_MS - 1 }), { url: "https://example.com/gone", state: "failed" });
  assert.equal(calls.length, 1, "not asked for again within the hour");
  failing(false);
  const later = await lookUpCard(world, "https://example.com/gone", read, { ...options, now: start + CARD_RETRY_MS });
  assert.equal(later!.state, "read");
  assert.equal(calls.length, 2);
});

test("With the web off nothing is read: what is kept is answered, else the address alone", async () => {
  const { world, calls, read, options } = setup();
  assert.deepEqual(await lookUpCard(world, "https://example.com/a", read, { ...options, webOn: false }), { url: "https://example.com/a", state: "off" });
  assert.equal(calls.length, 0);
  assert.equal(cardOf(world, "https://example.com/a"), null, "nothing is kept of a page not read");
  const kept = await lookUpCard(world, "https://example.com/a", read, options);
  assert.deepEqual(await lookUpCard(world, "https://example.com/a", read, { ...options, webOn: false }), kept);
  // No reader at all (a node made without one): the same.
  assert.deepEqual(await lookUpCard(world, "https://example.com/b", undefined, options), { url: "https://example.com/b", state: "off" });
});

test("Only http and https addresses have cards", async () => {
  const { world, calls, read, options } = setup();
  for (const not of ["", "notes", "file:///etc/passwd", "javascript:alert(1)", "https://user:secret@example.com/", `https://example.com/${"a".repeat(2000)}`]) {
    assert.equal(cardAddress(not), null, not.slice(0, 40));
    assert.equal(await lookUpCard(world, not, read, options), null);
  }
  assert.equal(calls.length, 0);
  assert.equal(cardAddress(" https://Example.com/a#b "), "https://example.com/a");
});

test("An icon or a cover too large is not kept; the card is", async () => {
  const { world, options } = setup();
  const big: ReadCard = async () => ({ title: "Big", icon: { type: "image/png", bytes: new Uint8Array(300 * 1024 + 1) }, cover: { type: "image/webp", bytes: new Uint8Array(0) } });
  assert.deepEqual(await lookUpCard(world, "https://example.com/big", big, { ...options, cover: true }), { url: "https://example.com/big", state: "read", title: "Big" });
});

test("The videos a page can play, told from their addresses", () => {
  assert.deepEqual(videoOf("https://www.youtube.com/watch?v=cQP8WApzIQQ"), { site: "youtube", id: "cQP8WApzIQQ" });
  assert.deepEqual(videoOf("https://youtu.be/cQP8WApzIQQ?t=1m30s"), { site: "youtube", id: "cQP8WApzIQQ", start: 90 });
  assert.deepEqual(videoOf("https://m.youtube.com/watch?v=cQP8WApzIQQ&t=750"), { site: "youtube", id: "cQP8WApzIQQ", start: 750 });
  assert.deepEqual(videoOf("https://www.youtube.com/shorts/cQP8WApzIQQ"), { site: "youtube", id: "cQP8WApzIQQ" });
  assert.deepEqual(videoOf("https://www.youtube.com/live/cQP8WApzIQQ?t=1h2m3s"), { site: "youtube", id: "cQP8WApzIQQ", start: 3723 });
  assert.deepEqual(videoOf("https://www.bilibili.com/video/BV1xx411c7mD/?p=3&t=45"), { site: "bilibili", id: "BV1xx411c7mD", part: 3, start: 45 });
  assert.deepEqual(videoOf("https://www.bilibili.com/video/av170001"), { site: "bilibili", id: "av170001" });
  assert.deepEqual(videoOf("https://vimeo.com/76979871#t=90s"), { site: "vimeo", id: "76979871", start: 90 });
  assert.deepEqual(videoOf("https://player.vimeo.com/video/76979871"), { site: "vimeo", id: "76979871" });
  for (const not of ["https://www.youtube.com/@mit", "https://www.youtube.com/watch?v=short", "https://youtu.be/", "https://b23.tv/abc123", "https://www.bilibili.com/read/cv1", "https://vimeo.com/channels/staffpicks", "https://example.com/watch?v=cQP8WApzIQQ", "ftp://youtu.be/cQP8WApzIQQ", "not an address"]) {
    assert.equal(videoOf(not), null, not);
  }
});

test("A video plays in its site's own player, from where it is told to", () => {
  assert.equal(playerAddress({ site: "youtube", id: "cQP8WApzIQQ" }), "https://www.youtube-nocookie.com/embed/cQP8WApzIQQ?autoplay=1&rel=0");
  assert.equal(playerAddress({ site: "youtube", id: "cQP8WApzIQQ", start: 90 }), "https://www.youtube-nocookie.com/embed/cQP8WApzIQQ?autoplay=1&rel=0&start=90");
  assert.equal(playerAddress({ site: "youtube", id: "cQP8WApzIQQ", start: 90 }, 750), "https://www.youtube-nocookie.com/embed/cQP8WApzIQQ?autoplay=1&rel=0&start=750");
  assert.equal(playerAddress({ site: "bilibili", id: "BV1xx411c7mD", part: 3 }, 45), "https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&p=3&autoplay=1&t=45");
  assert.equal(playerAddress({ site: "bilibili", id: "av170001" }), "https://player.bilibili.com/player.html?aid=170001&p=1&autoplay=1");
  assert.equal(playerAddress({ site: "vimeo", id: "76979871" }, 90), "https://player.vimeo.com/video/76979871?autoplay=1#t=90s");
});

test("Times written in a page's words, and files a browser plays", () => {
  assert.deepEqual(stamps("老师在 [12:30] 画了流程，[1:02:03] 又讲了一遍"), [{ from: 4, to: 11, seconds: 750 }, { from: 17, to: 26, seconds: 3723 }]);
  assert.deepEqual(stamps("[75:10] runs past the hour; [0:05]"), [{ from: 0, to: 7, seconds: 4510 }, { from: 28, to: 34, seconds: 5 }]);
  assert.deepEqual(stamps("[12:3] [1:75:00] [12:60] [x:10] 12:30 [[12:30]]").map((one) => one.seconds), [750], "only a whole time in its own brackets; a link's brackets hold one too");
  assert.equal(stampOf(750), "12:30");
  assert.equal(stampOf(3723), "1:02:03");
  assert.equal(stampOf(5), "0:05");
  assert.equal(mediaKind("讲座.MP4"), "video");
  assert.equal(mediaKind("录音.m4a"), "audio");
  assert.equal(mediaKind("讲义.pdf"), null);
});
