/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/archive-ignored.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). Archiving a session whose
 * worktree still holds files: work not committed is counted, what Git ignores is named (node_modules/ is one name, not
 * its thousands of files), and when only ignored files are left the question is about the folder. At a narrow width,
 * in Chinese and English, nothing in the question overlaps. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const iso = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const session = {
  id: "s1", title: "Session", createdAt: iso(90), updatedAt: iso(5), archivedAt: null, model: null, thinking: null, busy: 0, attention: 0,
  lastGoal: "Edit", projectId: null, mode: null, base: null, branch: "zirma/edit",
};
// Asked through the Chats page's menu; the sidebar's sessions ask with the same question (shell/useArchive.tsx).

for (const locale of ["en", "zh"]) {
  test(`Archive: ignored files are named, work not committed is counted (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 420, height: 760 } });
    page.setDefaultTimeout(5000);
    const zh = locale === "zh";
    const conversation = { ...session, title: zh ? "改登录页" : "Fix the sign-in page" };
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [conversation], projects: [],
      proposals: [], settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [], views: {}, modules: {},
    };
    // What the home node says to an archive: first only ignored files, then work not committed as well.
    const refusals = [
      { error: "x", code: "git_dirty", count: 0, ignored: [".env", "node_modules/", "dist/", "coverage/", ".cache/", "tmp/"] },
      { error: "x", code: "git_dirty", count: 3, ignored: ["node_modules/"] },
    ];
    const sent = [];
    await withoutNode(page, state);
    await page.route("**/api/conversations/s1", async (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: { conversation, runs: [], receipts: {}, activity: {}, nextCursor: null } });
      const body = request.postDataJSON();
      sent.push(body);
      if (!body.worktree) return route.fulfill({ status: 409, json: refusals[sent.filter((one) => !one.worktree).length - 1] });
      return route.fulfill({ json: { ...conversation, archivedAt: iso(0) } });
    });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/archive-${name}-${locale}.png` }); };
    const question = page.getByRole("alertdialog");
    const ask = async () => {
      await page.getByText(conversation.title, { exact: true }).hover();
      await page.getByRole("button", { name: zh ? `「${conversation.title}」的更多操作` : `More for “${conversation.title}”`, exact: true }).click();
      await page.getByRole("menuitem", { name: zh ? "归档" : "Archive" }).click();
      await question.waitFor();
      // Measured and pictured once it has finished coming in.
      await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    };
    /** No two of the question's lines or buttons overlap, and none runs past the card. */
    const clear = async () => {
      const boxes = await question.evaluate((card) => {
        const outer = card.getBoundingClientRect();
        const parts = [...card.querySelectorAll(".ev-card-head b, p, .ev-foot button")].map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom, wide: el.scrollWidth > el.clientWidth + 1 };
        });
        return { outer: { left: outer.left, right: outer.right }, parts, viewport: innerWidth };
      });
      assert.ok(boxes.outer.left >= 0 && boxes.outer.right <= boxes.viewport, "the card fits the window");
      for (const part of boxes.parts) {
        assert.ok(part.left >= boxes.outer.left - 1 && part.right <= boxes.outer.right + 1, `inside the card: ${part.text}`);
        assert.ok(!part.wide, `not cut off: ${part.text}`);
      }
      for (const [i, a] of boxes.parts.entries()) for (const b of boxes.parts.slice(i + 1)) {
        const apart = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
        assert.ok(apart, `"${a.text}" and "${b.text}" overlap`);
      }
    };

    await page.goto("https://zirma.test/#p=core.chat");
    await ask();
    // Only ignored files: nothing uncommitted, the folder's ignored names shown (four, then how many in all).
    await question.getByText(zh ? "worktree 里没有没提交的改动" : "No uncommitted changes in the worktree").waitFor();
    const named = await question.locator(".archive-ignored").textContent();
    assert.match(named, zh ? /\.env、node_modules\/、dist\/、coverage\/ 等 6 项/ : /\.env, node_modules\/, dist\/, coverage\/ and other files ignored by Git \(6 in all\)/);
    assert.equal(await question.getByText(zh ? /恢复会话时可以继续编辑/ : /resume editing/).count(), 0, "no uncommitted work to speak of");
    await question.getByRole("button", { name: zh ? "删掉文件夹并归档" : "Delete the folder and archive" }).waitFor();
    await shot("ignored-only");
    await clear();
    await question.getByRole("button", { name: zh ? "保留文件夹并归档" : "Keep the folder and archive" }).click();
    await question.waitFor({ state: "detached" });
    assert.equal(sent.at(-1).worktree, "keep");

    // Work not committed as well: counted as before, and the ignored folder named under it.
    await ask();
    await question.getByText(zh ? "worktree 里有 3 个文件没提交" : "3 file(s) in the worktree aren't committed").waitFor();
    assert.match(await question.locator(".archive-ignored").textContent(), zh ? /Git 忽略的 node_modules\/ 也在这个文件夹里/ : /node_modules\/, ignored by Git, is in this folder too/);
    await question.getByRole("button", { name: zh ? "丢弃改动并归档" : "Discard changes and archive" }).waitFor();
    await shot("changed");
    await clear();
  });
}
