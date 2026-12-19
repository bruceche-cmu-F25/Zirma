/** What is put in a page (docs/design/notes-interaction.md §3.2): a web address with its line to itself is a card,
 * with what the home node read of the page (never asked of the site by the browser); one in a sentence, or in angle
 * brackets, stays a link. A video's address is its cover until play is pressed: only then is the site's player
 * loaded. A recording among the files is the browser's player. A time in the words plays the video from there. A
 * pasted address can be switched between link, card and (a video) its player, and the file says which.
 * The page reader is a stand-in; the players' sites are answered by the test, so nothing leaves this machine.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { before: "The original paper:", inline: "A link in a sentence", after: "stays a link.", at: "The lecturer draws it at [12:30], again at [1:02:03].", link: "Link", card: "Card", embed: "Embed", lazy: "YouTube · loads when played" },
  zh: { before: "原论文：", inline: "句子里的链接", after: "还是链接。", at: "老师在 [12:30] 画了流程，[1:02:03] 又讲了一遍。", link: "链接", card: "卡片", embed: "嵌入", lazy: "YouTube · 点了才加载" },
};
const PAPER = "https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/";
const VIDEO = "https://www.youtube.com/watch?v=cQP8WApzIQQ";
const TITLE = "MapReduce: Simplified Data Processing on Large Clusters, a paper with a title longer than a phone is wide";

const page = (w) => [
  w.before, "", PAPER, "", `${w.inline} https://example.com/in-line ${w.after}`, "", `![](${VIDEO})`, "", w.at, "", "![[talk.wav]]", "", "<https://example.com/plain>", "",
].join("\n");

/** One second of silence: a sound file any browser plays. */
function wav() {
  const rate = 8000, samples = rate;
  const bytes = Buffer.alloc(44 + samples);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + samples, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate, 28);
  bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34); bytes.write("data", 36); bytes.writeUInt32LE(samples, 40);
  bytes.fill(128, 44);
  return bytes;
}
/** A PNG of one pixel, as a site's icon and a video's cover. */
const PIXEL = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): addresses as cards, a video that loads when played, times that jump`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-materials");
      const root = join(dataDir, "Notes");
      const asked = [];
      const notes = createNotesModule({
        defaultRoot: root,
        readCard: async (url, { cover }) => {
          asked.push(url);
          if (url.includes("unread")) throw new Error("not reached");
          return { title: url === PAPER ? TITLE : "Lecture 1: Introduction", site: "Example", description: "What the page says of itself.", icon: { type: "image/png", bytes: PIXEL }, cover: cover ? { type: "image/png", bytes: PIXEL } : null };
        },
      });
      const { home, base } = await serve({ modules: [notes] });
      const w = WORDS[locale];
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Lecture.md"), page(w));
      writeFileSync(join(root, "talk.wav"), wav());
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const file = () => readFileSync(join(root, "Lecture.md"), "utf8");

      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: phone ? 740 : 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      // Whatever the page asks of another site: only a player, and only once play is pressed. The test answers it.
      const outside = [];
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
        outside.push(route.request().url());
        return route.fulfill({ contentType: "text/html", body: "<body style='margin:0;background:#123;color:#fff'>player</body>" });
      });
      const tab = await context.newPage();
      tab.setDefaultTimeout(5000);
      await tab.goto(`${base}/#p=note.list&item=Lecture`);
      const doc = tab.locator(".nt-doc");

      // The address with its line to itself: a card, with what the home node read.
      const card = doc.locator("a.nt-card");
      await card.locator(".nt-card-title", { hasText: TITLE }).waitFor();
      assert.equal(await card.count(), 1);
      assert.equal(await card.getAttribute("href"), PAPER);
      assert.equal(await card.locator(".nt-card-sub").innerText(), "research.google · What the page says of itself.");
      await card.locator(".nt-card-icon img").waitFor();
      assert.match(await card.locator(".nt-card-icon img").getAttribute("src"), /^\/api\/modules\/note\/files\/card-[0-9a-f]{32}-icon$/);
      assert.equal(await tab.locator(".nt-forms").count(), 0, "no choice of forms where the cursor is not");
      // In a sentence, and in angle brackets: links.
      assert.deepEqual(await doc.locator("a.nt-link").allInnerTexts(), ["https://example.com/in-line", "https://example.com/plain"]);

      // The video: its cover and title; nothing of the site yet.
      const video = doc.locator(".nt-video");
      await video.locator(".nt-video-cap b", { hasText: "Lecture 1: Introduction" }).waitFor();
      await video.locator("img.nt-video-cover").waitFor();
      assert.equal(await video.locator(".nt-video-cap span").innerText(), w.lazy);
      assert.equal(await video.locator("iframe").count(), 0);
      // The recording plays in the page: the home node says what it is and sends the part asked for.
      await tab.waitForFunction(() => document.querySelector(".nt-media[data-kind='audio'] audio")?.readyState >= 1);
      assert.equal(await doc.locator(".nt-media-name").innerText(), "talk.wav");
      assert.deepEqual(asked.sort(), [PAPER, VIDEO].sort(), "only the card and the video were looked up");
      assert.deepEqual(outside, [], "the browser asked nothing of another site");

      // Everything inside the page's column, nothing wider than the window.
      const fits = await tab.evaluate(() => {
        const column = document.querySelector(".nt-doc").getBoundingClientRect();
        return [...document.querySelectorAll(".nt-card, .nt-video, .nt-media")].every((one) => {
          const box = one.getBoundingClientRect();
          return box.left >= column.left - 1 && box.right <= column.right + 1 && box.right <= innerWidth;
        }) && document.documentElement.scrollWidth <= innerWidth;
      });
      assert.ok(fits);
      // A card's line is as tall as the card and the room around it: no empty line above or under it.
      const snug = await tab.evaluate(() => {
        const one = document.querySelector("a.nt-card");
        return one.parentElement.getBoundingClientRect().height - one.getBoundingClientRect().height;
      });
      assert.ok(snug >= 0 && snug <= 24, `the card's line is ${snug}px taller than the card`);
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-materials-${locale}-${width}.png`), fullPage: false });
      await setTimeout(900);
      assert.equal(file(), page(w), "looking writes nothing");

      // Printed, a video is its name and its address, a recording its name; nothing that plays is copied.
      const printed = await tab.evaluate(() => {
        window.dispatchEvent(new Event("beforeprint"));
        const copy = document.getElementById("nt-print");
        const said = { played: [...copy.querySelectorAll(".nt-print-played")].map((one) => one.textContent), players: copy.querySelectorAll(".nt-video, .nt-media, iframe, audio, video").length, cards: copy.querySelectorAll("a.nt-card").length };
        window.dispatchEvent(new Event("afterprint"));
        return said;
      });
      assert.deepEqual(printed, { played: [`Lecture 1: Introduction · ${VIDEO}`, "talk.wav"], players: 0, cards: 1 });

      // A time in the words: the player loads, at that time. Then the other time: the same player, there.
      const stamps = doc.locator(".nt-stamp");
      assert.deepEqual(await stamps.allInnerTexts(), ["[12:30]", "[1:02:03]"]);
      await stamps.first().click();
      const frame = video.locator("iframe");
      await frame.waitFor();
      assert.equal(await frame.getAttribute("src"), "https://www.youtube-nocookie.com/embed/cQP8WApzIQQ?autoplay=1&rel=0&start=750");
      await tab.frameLocator(".nt-video iframe").getByText("player").waitFor();
      await stamps.nth(1).click();
      await tab.waitForFunction(() => document.querySelector(".nt-video iframe").src.endsWith("&start=3723"));
      assert.equal(await video.locator("iframe").count(), 1);
      assert.ok(outside.length >= 2 && outside.every((url) => url.startsWith("https://www.youtube-nocookie.com/embed/")), `only the player was asked for: ${outside.join(" ")}`);
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-materials-${locale}-${width}-playing.png`) });

      // An address pasted on an empty line at the end: a card, and beside it the other ways to show it.
      const paste = (text) => tab.evaluate((pasted) => {
        const data = new DataTransfer();
        data.setData("text/plain", pasted);
        document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, text);
      await doc.getByText(w.before).click();
      await tab.keyboard.press("Meta+ArrowDown");
      await tab.keyboard.press("Enter");
      await paste("https://vimeo.com/76979871");
      await doc.locator("a.nt-card[href='https://vimeo.com/76979871']").waitFor();
      const forms = tab.locator(".nt-forms");
      await forms.waitFor();
      assert.deepEqual(await forms.locator("button").allInnerTexts(), [w.link, w.card, w.embed]);
      assert.equal(await forms.locator("button[aria-pressed='true']").innerText(), w.card);
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-materials-${locale}-${width}-forms.png`) });
      // The choice is part of the card: at its end, inside it, its title cut short rather than covered.
      const clear = await tab.evaluate(() => {
        const row = document.querySelector(".nt-forms").getBoundingClientRect();
        const card = document.querySelector(".nt-forms").closest(".nt-card").getBoundingClientRect();
        const words = document.querySelector(".nt-forms").closest(".nt-card").querySelector(".nt-card-meta").getBoundingClientRect();
        return row.left >= words.right - 1 && row.right <= card.right && row.top >= card.top && row.bottom <= card.bottom && words.width >= 60;
      });
      assert.ok(clear);

      // As its player: the file keeps it as an embed.
      await forms.getByRole("button", { name: w.embed, exact: true }).click();
      await doc.locator(".nt-video[data-site='vimeo']").waitFor();
      assert.equal(await doc.locator("a.nt-card[href='https://vimeo.com/76979871']").count(), 0);
      for (let i = 0; i < 50 && !file().includes("![](https://vimeo.com/76979871)"); i++) await setTimeout(100);
      assert.ok(file().endsWith("<https://example.com/plain>\n\n![](https://vimeo.com/76979871)\n"), file().slice(-120));
      // As a link: angle brackets, so it stays one though it has the line to itself.
      await forms.getByRole("button", { name: w.link, exact: true }).click();
      await doc.locator("a.nt-link", { hasText: "https://vimeo.com/76979871" }).waitFor();
      assert.equal(await forms.locator("button[aria-pressed='true']").innerText(), w.link);
      for (let i = 0; i < 50 && !file().includes("<https://vimeo.com/76979871>"); i++) await setTimeout(100);
      assert.ok(file().endsWith("<https://example.com/plain>\n\n<https://vimeo.com/76979871>\n"), file().slice(-120));
      // And a card again: the bare address.
      await forms.getByRole("button", { name: w.card, exact: true }).click();
      await doc.locator("a.nt-card[href='https://vimeo.com/76979871']").waitFor();
      for (let i = 0; i < 50 && !file().endsWith("\nhttps://vimeo.com/76979871\n"); i++) await setTimeout(100);
      assert.ok(file().endsWith("<https://example.com/plain>\n\nhttps://vimeo.com/76979871\n"), file().slice(-120));
      // The rest of the page is as it was written.
      assert.ok(file().startsWith(page(w).trimEnd()), "nothing else in the file changed");

      // A page that is not a video offers no player; one the home node could not read keeps its address.
      await tab.keyboard.press("End");
      await tab.keyboard.press("Enter");
      await paste("https://example.com/unread/page");
      const unread = doc.locator("a.nt-card[href='https://example.com/unread/page']");
      await unread.waitFor();
      assert.deepEqual(await forms.locator("button").allInnerTexts(), [w.link, w.card]);
      assert.equal(await unread.locator(".nt-card-title").innerText(), "example.com/unread/page");
      assert.equal(await unread.locator(".nt-card-sub").innerText(), "example.com");
      // Words typed after it: no longer alone on its line, so a link again.
      await tab.keyboard.type(" and words");
      await doc.locator("a.nt-link", { hasText: "https://example.com/unread/page" }).waitFor();
      assert.equal(await unread.count(), 0);
      assert.equal(await forms.count(), 0);
    });
  }
}

const LIST = {
  en: { bring: "Bring in", write: "Write", photo: "Photo", camera: "Camera", file: "File", link: "Link", video: "Video", chats: "Conversation", related: "Find related", text: "Text", ask: "Paste a video's address, then Enter", askLink: "Paste an address, then Enter", not: "Not a web address", add: "Bring something in", filter: "video" },
  zh: { bring: "放进来", write: "写", photo: "照片", camera: "拍照", file: "文件", link: "链接", video: "视频", chats: "对话", related: "找相关的", text: "正文", ask: "粘贴视频的网址，回车放进来", askLink: "粘贴网址，回车放进来", not: "这不是一个网址", add: "放东西进来", filter: "视频" },
};

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): one list brings things in and writes blocks`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-list");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root, readCard: async () => ({ title: "A page" }) });
      const { home, base } = await serve({ modules: [notes] });
      const w = LIST[locale];
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Kafka.md"), "First line.\n");
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const file = () => readFileSync(join(root, "Kafka.md"), "utf8");

      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: phone ? 740 : 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const tab = await context.newPage();
      tab.setDefaultTimeout(5000);
      await tab.goto(`${base}/#p=note.list&item=Kafka`);
      const doc = tab.locator(".nt-doc");
      await doc.getByText("First line.").click();
      await tab.keyboard.press("Meta+ArrowDown");
      await tab.keyboard.press("Enter");

      // On an empty line the + is there without pointing at it (where there is a margin for it), and opens the list.
      const menu = tab.locator(".nt-slash");
      if (!phone) {
        const plus = tab.locator(".nt-handle-line button");
        await plus.waitFor();
        assert.equal(await plus.getAttribute("aria-label"), w.add);
        await plus.click();
      } else {
        assert.equal(await tab.locator(".nt-handle-line button").isVisible(), false, "a phone has no margin for it");
        await tab.keyboard.insertText("/");
      }
      await menu.waitFor();
      // What is brought in comes first (a conversation too, notes-links-chats.md §4), then what is written; a camera
      // only where there is one.
      assert.deepEqual(await menu.locator(".nt-slash-head").allInnerTexts(), [w.bring, w.write]);
      const labels = await menu.locator("[role=option] .nt-slash-words > span").allInnerTexts();
      assert.deepEqual(labels.slice(0, phone ? 8 : 7), phone ? [w.photo, w.camera, w.file, w.link, w.video, w.chats, w.related, w.text] : [w.photo, w.file, w.link, w.video, w.chats, w.related, w.text]);
      const within = await menu.evaluate((node) => {
        const box = node.getBoundingClientRect(), scroll = node.closest(".nt-scroll").getBoundingClientRect();
        return box.left >= scroll.left && box.right <= scroll.right && [...node.querySelectorAll(".nt-slash-words > span")].every((one) => one.scrollWidth <= one.clientWidth);
      });
      assert.ok(within, "the list is inside the page and no line of it is cut");
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-list-${locale}-${width}.png`) });

      // Typing narrows it to one list without the groups' names; Video asks for an address at the cursor.
      await tab.keyboard.type(w.filter);
      await tab.waitForFunction(() => document.querySelectorAll(".nt-slash [role=option]").length === 1);
      assert.equal(await menu.locator(".nt-slash-head").count(), 0);
      await tab.keyboard.press("Enter");
      const ask = tab.locator(".nt-address-ask input");
      await ask.waitFor();
      assert.equal(await ask.getAttribute("placeholder"), w.ask);
      assert.equal(await ask.evaluate((node) => node === document.activeElement), true);
      // Not an address: said, nothing put in. Then a video's address: its player, on that line.
      await tab.keyboard.type("not an address");
      await tab.keyboard.press("Enter");
      await tab.locator(".nt-address-ask [role=alert]", { hasText: w.not }).waitFor();
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-list-${locale}-${width}-ask.png`) });
      await ask.fill("https://youtu.be/cQP8WApzIQQ?t=90");
      await tab.keyboard.press("Enter");
      await doc.locator(".nt-video[data-site='youtube']").waitFor();
      assert.equal(await tab.locator(".nt-address-ask").count(), 0);
      for (let i = 0; i < 50 && !file().includes("![](https://youtu.be/cQP8WApzIQQ?t=90)"); i++) await setTimeout(100);
      assert.equal(file(), "First line.\n\n![](https://youtu.be/cQP8WApzIQQ?t=90)\n");

      // Link: an address without its scheme is taken as https, and with its line to itself it is a card.
      await tab.keyboard.press("Enter");
      await tab.keyboard.insertText("/");
      await menu.getByRole("option", { name: w.link, exact: true }).click();
      await ask.waitFor();
      assert.equal(await ask.getAttribute("placeholder"), w.askLink);
      await ask.fill("example.com/kafka");
      await tab.keyboard.press("Enter");
      await doc.locator("a.nt-card[href='https://example.com/kafka']").waitFor();
      // Escape lets go of the field and puts nothing in.
      await tab.keyboard.press("Enter");
      await tab.keyboard.insertText("/");
      await menu.getByRole("option", { name: w.link, exact: true }).click();
      await ask.waitFor();
      await tab.keyboard.press("Escape");
      assert.equal(await tab.locator(".nt-address-ask").count(), 0);
      await tab.keyboard.type("after");
      for (let i = 0; i < 50 && !file().endsWith("after\n"); i++) await setTimeout(100);
      assert.equal(file(), "First line.\n\n![](https://youtu.be/cQP8WApzIQQ?t=90)\n\nhttps://example.com/kafka\n\nafter\n");

      // Photo asks for pictures only, and puts the one chosen where the cursor is.
      await tab.keyboard.press("Enter");
      await tab.keyboard.insertText("/");
      const chooser = tab.waitForEvent("filechooser");
      await menu.getByRole("option", { name: w.photo, exact: true }).click();
      const picked = await chooser;
      assert.equal(await picked.element().getAttribute("accept"), "image/*");
      await picked.setFiles({ name: "board.png", mimeType: "image/png", buffer: Buffer.from(PIXEL) });
      await doc.locator(".nt-embed img").waitFor();
      for (let i = 0; i < 50 && !file().includes("![[board.png]]"); i++) await setTimeout(100);
      assert.ok(file().endsWith("after\n\n![[board.png]]\n"), file().slice(-60));
    });
  }
}
