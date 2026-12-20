/** The proposal is unchanged but its target changes while the user is deciding. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { listOpenProposals, updateSettings } from "@zirma/core";
import { assistantTools } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`a stale note decision offers neither success nor undo (${locale})`, async (t) => {
    const w = throwawayWorld(t, "note-decision");
    const root = join(w.dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base, op } = await w.serve({ modules: [notes] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    await op("note.create", { title: "Plan", body: "Ship Friday." });
    const propose = assistantTools(home.world, [notes]).find((x) => x.name === "propose");
    await propose.execute({
      title: "Change?", summary: "",
      calls: [{ tool: "note_edit", params: { page: "Plan", find: "Friday", replace: "Monday" } }],
    }, new AbortController().signal);
    const [p] = listOpenProposals(home.world);
    const page = await (await chrome(t)).newPage({ viewport: { width: 390, height: 820 }, serviceWorkers: "block" });
    page.setDefaultTimeout(6000);
    await page.goto(base + "/#p=note.list&item=Plan");
    await page.route(`**/api/proposals/${p.id}/accept`, async (route) => {
      await op("note.edit", { id: "Plan", find: "Friday", replace: "Tuesday" });
      await route.continue();
    });
    const sent = page.waitForResponse((res) => res.url().endsWith(`/${p.id}/accept`));
    await page.locator(".nt-doc .nt-sug-card .nt-pri").click();
    const result = await sent;
    assert.equal(result.status(), 200);
    const { proposal } = await result.json();
    assert.equal(proposal.state, "stale");
    assert.equal(proposal.outcome, null);
    const tell = page.locator(".tell").first();
    assert.match(await tell.textContent(), locale === "zh" ? /没有执行/ : /nothing was run/i);
    assert.equal(await tell.getByRole("button", { name: /Undo|撤销/ }).count(), 0);
    assert.match(readFileSync(join(root, "Plan.md"), "utf8"), /Ship Tuesday/);
    if (process.env.SHOTS) await page.screenshot({ animations: "disabled", path: join(process.env.SHOTS, `note-decision-${locale}.png`) });
  });
}
