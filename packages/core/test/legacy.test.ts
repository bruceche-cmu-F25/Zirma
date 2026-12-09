import assert from "node:assert/strict";
import { test } from "node:test";
import { adoptLegacyEnv, carryingOver, legacyKeychainServices, type SecretStore } from "../src/index.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assistantNameOf, getSettings, SettingsError, updateSettings } from "../src/index.ts";
import { openWorld, CORE_MIGRATIONS } from "../src/index.ts";

function memory(): SecretStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { kind: "keychain", data, get: async (name) => data.get(name), set: async (name, value) => { data.set(name, value); }, delete: async (name) => { data.delete(name); } };
}

test("a secret kept under the old keychain name is copied over the first time it is read; the old copy stays for an older app", async () => {
  const store = memory(), legacy = memory();
  legacy.data.set("google:me@example.com", "token-1");
  const both = carryingOver(store, legacy);
  assert.equal(await both.get("google:me@example.com"), "token-1");
  assert.equal(store.data.get("google:me@example.com"), "token-1", "now under the new name");
  assert.equal(legacy.data.get("google:me@example.com"), "token-1", "the old copy is left for an older app still running");
  assert.equal(await both.get("missing"), undefined);
});

test("a secret the user removes never comes back from the old place, and a new value is read from the new place", async () => {
  const store = memory(), legacy = memory();
  legacy.data.set("a", "old-a");
  legacy.data.set("b", "old-b");
  const both = carryingOver(store, legacy);
  await both.delete("a");
  assert.equal(await both.get("a"), undefined);
  assert.equal(legacy.data.has("a"), false, "deleting removes the old copy too");
  await both.set("b", "new-b");
  assert.equal(legacy.data.get("b"), "old-b", "writing leaves the old copy alone");
  assert.equal(await both.get("b"), "new-b");
});

test("a setting made under an old prefix still applies, the newer old name first, unless the new one is set", () => {
  const env: NodeJS.ProcessEnv = { ALFRED_PORT: "7490", ALFRED_DATA_DIR: "/old", ZIRMA_DATA_DIR: "/new", ISOCLINE_UI_DIR: "/ui", ALFRED_UI_DIR: "/older-ui" };
  adoptLegacyEnv(env);
  assert.equal(env.ZIRMA_PORT, "7490");
  assert.equal(env.ZIRMA_DATA_DIR, "/new");
  assert.equal(env.ZIRMA_UI_DIR, "/ui");
});

test("secrets come over from the newest old keychain service that has them; each stage reads only its own", async () => {
  const store = memory(), isocline = memory(), alfred = memory();
  isocline.data.set("a", "from-isocline");
  alfred.data.set("a", "from-alfred");
  alfred.data.set("b", "only-alfred");
  const all = carryingOver(store, isocline, alfred);
  assert.equal(await all.get("a"), "from-isocline");
  assert.equal(await all.get("b"), "only-alfred");
  await all.delete("a");
  assert.equal(isocline.data.has("a") || alfred.data.has("a"), false, "deleting removes every old copy");
  assert.deepEqual(legacyKeychainServices("production"), ["Isocline", "Alfred"]);
  assert.deepEqual(legacyKeychainServices("development"), ["Isocline Dev"]);
});

test("the assistant is Zirma until the user gives it a name of their own", () => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  assert.equal(assistantNameOf(getSettings(world)), "Zirma");
  assert.equal(assistantNameOf(updateSettings(world, { assistantName: " Alfred " })), "Alfred");
  assert.equal(assistantNameOf(updateSettings(world, { assistantName: "" })), "Zirma", "an empty name is Zirma");
  assert.throws(() => updateSettings(world, { character: "kata" }), SettingsError, "there are no characters any more");
  assert.throws(() => updateSettings(world, { assistantName: "x".repeat(41) }), SettingsError);
});

test("the Ana / Kata setting goes on upgrade: Kata with no voice picked keeps Kata's voice, any picked voice and name stay", () => {
  const BEFORE = CORE_MIGRATIONS.filter((migration) => migration.id !== "core:36");
  const upgrade = (rows: Record<string, unknown>) => {
    const file = join(mkdtempSync(join(tmpdir(), "zirma-character-")), "world.db");
    const old = openWorld(file, BEFORE);
    for (const [key, value] of Object.entries(rows))
      old.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES (?, ?, '2026-11-28T00:00:00.000Z')").run(key, JSON.stringify(value));
    old.close();
    const world = openWorld(file, CORE_MIGRATIONS);
    const left = world.db.prepare("SELECT key FROM core_settings WHERE key = 'character'").get();
    const settings = getSettings(world);
    world.close();
    assert.equal(left, undefined, "the old key is gone");
    return settings;
  };
  assert.equal(upgrade({ character: "kata", locale: "zh" }).voice.voice, "system:Eddy (Chinese (China mainland))");
  assert.equal(upgrade({ character: "kata" }).voice.voice, "system:Daniel");
  const picked = upgrade({ character: "kata", assistantName: "Alfred", voice: { speakFigure: false, muted: false, voice: "system:Flo (English (US))", rate: 1.2, words: ["Zirma"] } });
  // `speakFigure` was the Mac figure's, gone since: a world that kept it still reads, without it.
  assert.deepEqual([picked.assistantName, picked.voice.voice, picked.voice.rate, "speakFigure" in picked.voice], ["Alfred", "system:Flo (English (US))", 1.2, false]);
  const ana = upgrade({ character: "ana" });
  assert.deepEqual([assistantNameOf(ana), ana.voice.voice], ["Zirma", null], "Ana's voice was the default, so nothing is pinned");
});

test("the Mac figure's voice setting, kept in a world or sent by an older device, is passed over", () => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('voice', ?, '2026-12-01T00:00:00.000Z')")
    .run(JSON.stringify({ speakFigure: false, muted: false, voice: null, rate: 1, words: [] }));
  assert.equal("speakFigure" in getSettings(world).voice, false);
  assert.equal(updateSettings(world, { voice: { muted: true } }).voice.muted, true, "the stored one does not stop a change");
  assert.equal(updateSettings(world, { voice: { speakFigure: true, rate: 1.1 } }).voice.rate, 1.1);
  assert.throws(() => updateSettings(world, { voice: { speakFigures: true } }), SettingsError);
  world.close();
});
