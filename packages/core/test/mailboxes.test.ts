import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_MIGRATIONS, defaultMailbox, getSettings, listEvents, mailboxNames, openWorld, SettingsError, updateSettings } from "../src/index.ts";

const names = (addresses: string[], given: Record<string, string> = {}) => [...mailboxNames(addresses, given).values()];

test("a mailbox goes by the name the user gave it, else by the shortest part of its address that tells it apart", () => {
  assert.deepEqual(names(["ana@gmail.com"]), ["gmail"]);
  assert.deepEqual(names(["ana@gmail.com", "ana@andrew.school.example"]), ["gmail", "andrew"], "what follows the @, up to its first dot");
  assert.deepEqual(names(["ana@gmail.com", "lab@gmail.com", "ana@school.example"]), ["ana", "lab", "school"], "two that would share a name go by what is before the @");
  assert.deepEqual(names(["ana@mail.one.example", "ana@mail.two.example"]), ["ana@mail.one.example", "ana@mail.two.example"], "and by the whole address when that is shared too");

  assert.deepEqual(names(["ana@gmail.com", "ana@school.example"], { "ana@school.example": "学校" }), ["gmail", "学校"]);
  assert.deepEqual(names(["Ana@Gmail.com"], { "ana@gmail.com": "Home" }), ["Home"], "the user's names are kept by the address in lower case");
  assert.deepEqual(names(["ana@gmail.com", "ana@school.example"], { "ana@school.example": "Gmail" }), ["ana", "Gmail"], "a worked-out name gives way to one the user chose");
  assert.deepEqual(names([]), []);
});

test("a new email goes from the mailbox the user chose while it can send, else from the first that can", () => {
  const senders = ["ana@gmail.com", "Ana@School.example"];
  assert.equal(defaultMailbox(senders, null), "ana@gmail.com");
  assert.equal(defaultMailbox(senders, "ana@school.example"), "Ana@School.example", "the setting is kept in lower case");
  assert.equal(defaultMailbox(senders, "old@gone.example"), "ana@gmail.com", "one that can no longer send is passed over");
  assert.equal(defaultMailbox([], "ana@gmail.com"), null);
});

test("the names and the default sender are settings, kept by address; a patch changes only what it names", () => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  assert.deepEqual(getSettings(world).mailboxes, { names: {}, defaultFrom: null });

  updateSettings(world, { mailboxes: { names: { " Ana@School.example ": "  学校 ", "ana@gmail.com": "" } } });
  assert.deepEqual(getSettings(world).mailboxes, { names: { "ana@school.example": "学校" }, defaultFrom: null }, "trimmed, by the address in lower case; an empty name is no name");
  updateSettings(world, { mailboxes: { defaultFrom: "Ana@School.example" } });
  assert.deepEqual(getSettings(world).mailboxes, { names: { "ana@school.example": "学校" }, defaultFrom: "ana@school.example" }, "the names stay when only the default is set");
  updateSettings(world, { mailboxes: { names: {} } });
  assert.deepEqual(getSettings(world).mailboxes, { names: {}, defaultFrom: "ana@school.example" }, "names is the whole list: one left out is taken back");
  updateSettings(world, { mailboxes: { defaultFrom: null } });
  assert.equal(getSettings(world).mailboxes.defaultFrom, null);
  assert.equal(listEvents(world).events.filter((event) => event.kind === "settings.changed").length, 4);

  for (const bad of [{ names: { school: "学校" } }, { names: { "ana@school.example": "x".repeat(41) } }, { names: ["学校"] }, { defaultFrom: "学校" }, { colour: "red" }]) {
    assert.throws(() => updateSettings(world, { mailboxes: bad }), SettingsError, JSON.stringify(bad));
  }
});
