import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultPick, findItems, findSaid, nearWords, type FindSources } from "../src/shell/find.ts";

const went: string[] = [];
const sources: FindSources = {
  pages: [{ key: "todo.list", title: "Todos", icon: "todo" }, { key: "mail.inbox", title: "Mail", icon: "mail" }],
  commands: [{ id: "new", label: "New conversation", icon: "plus", run: () => went.push("new") }],
  conversations: [{ id: "c1", title: "What should I do first today?" }, { id: "c2", title: "Mail from Leo" }],
  onPage: (key) => went.push(`page:${key}`),
  onSelect: (id) => went.push(`conv:${id}`),
};

test("typing finds pages, commands and conversations by name, pages first", () => {
  const found = findItems("mail", sources);
  assert.deepEqual(found.map((item) => item.id), ["page:mail.inbox", "conv:c2"]);
  found[0].run();
  found[1].run();
  assert.deepEqual(went.splice(0), ["page:mail.inbox", "conv:c2"]);
  assert.deepEqual(findItems("conversation", sources).map((item) => item.kind), ["command"]);
  assert.equal(findItems("", sources).length, 5, "with no words: everything there is to go to");
});

test("in the ask bar Enter goes to a page or command named by the words, and otherwise asks Zirma", () => {
  assert.equal(defaultPick(findItems("todos", sources)), 0, "a page's name: go there");
  assert.equal(defaultPick(findItems("new conv", sources)), 0, "a command's name: run it");
  assert.equal(defaultPick(findItems("which mail needs a reply", sources)), -1, "a question matches nothing: ask");
});

test("a question asked before is asked again, not taken for a search for the old conversation", () => {
  const found = findItems("What should I do first today?", sources);
  assert.deepEqual(found.map((item) => item.id), ["conv:c1"], "the old conversation is offered");
  assert.equal(defaultPick(found), -1, "but Enter asks");
});


test("chat search skips a brief-only transcript and finds a brief with a follow-up", () => {
  const chats = [{ id: "automatic", title: "Morning brief", automationOnly: true }, { id: "discussed", title: "Morning brief", automationOnly: false }];
  const found = findItems("Morning brief", { ...sources, conversations: chats });
  assert.deepEqual(found.map((item) => item.id), ["conv:discussed"]);
});

test("a place inside a folder is reachable by name, address, or folder from global search", () => {
  const calls: string[] = [];
  const find: FindSources = {
    ...sources,
    links: {
      folders: [{ id: "work", title: "工作", position: 0 }],
      places: [{ id: "gmail", url: "https://mail.google.com/", title: "Gmail", folderId: "work", position: 0 }],
    },
    onFolder: (id) => calls.push(id),
    onPlace: (url) => calls.push(url),
  };
  const group = findItems("工作", find);
  assert.deepEqual(group.map((row) => row.kind), ["folder", "place"]);
  group[defaultPick(group)].run();
  for (const q of ["GMAIL", "mail.google.com", "工作 gmail"]) {
    const found = findItems(q, find);
    assert.equal(found[0].id, "place:gmail");
    assert.ok(found[0].label.endsWith(" › 工作"));
    found[defaultPick(found)].run();
  }
  assert.deepEqual(calls, ["work", ...Array(3).fill("https://mail.google.com/")]);
  assert.ok(findItems("", find).every((row) => row.kind !== "place" && row.kind !== "folder"));
});

test("under the notes the bar finds their pages first, and Enter still asks", () => {
  const opened: string[] = [];
  const page = (id: string, mtime: number, zirma = false, file = true) => ({ id, title: id.split("/").pop()!, file, zirma, mtime });
  const notes = {
    pages: [page("手冲", 1), page("手冲/V60 参数", 3), page("手冲/冷萃", 2), page("zirma_notes/手冲小结", 9, true), page("旅行/手冲器具", 5), page("手冲图", 4, false, false), page("Mail rules", 1)],
    onOpen: (id: string) => opened.push(id),
  };
  const found = findItems("手冲", { ...sources, notes });
  assert.deepEqual(found.map((item) => item.id), ["note:手冲", "note:旅行/手冲器具", "note:zirma_notes/手冲小结"],
    "the page named so, then a name that has the words, the user's before Zirma's; a folder with no page is not one");
  assert.deepEqual(found.map((item) => [item.label, !!item.hint]), [["手冲", false], ["旅行 / 手冲器具", false], ["手冲小结", true]], "a page under another shows its path; the assistant's says whose it is");
  found[1].run();
  assert.deepEqual(opened, ["旅行/手冲器具"]);
  assert.equal(defaultPick(found), -1, "a note's name is not taken for where to go: Enter asks");
  // A page of the app named by the same words is still where Enter goes, after the notes in the list.
  const both = findItems("mail", { ...sources, notes });
  assert.deepEqual(both.map((item) => item.id), ["note:Mail rules", "page:mail.inbox", "conv:c2"]);
  assert.equal(defaultPick(both), 1);
  assert.equal(findItems("", { ...sources, notes }).some((item) => item.kind === "note"), false, "with no words no notes are listed");
  assert.equal(findItems("手冲", sources).length, 0, "away from the notes the bar does not list them");
});

test("a conversation the words were said in comes under those named so, each once, with its line near the words", () => {
  const at = "2026-12-01T09:00:00.000Z";
  const opened: string[] = [];
  const said = findSaid("Leo", [
    { id: "c2", title: "Mail from Leo", project: null, archived: false, turn: "r2", at, line: "Leo asks about Friday" },
    { id: "c9", title: "Friday", project: null, archived: true, turn: "r9", at, line: "The review moved, so tell leo before lunch" },
    { id: "s1", title: "Page head", project: "Shop", archived: false, turn: "r5", at, line: "leo" },
  ], findItems("Leo", sources), { onFound: (one) => opened.push(`${one.id}@${one.turn}`) });
  assert.deepEqual(said.map((item) => [item.id, item.detail, item.icon, item.hint]), [["conv:c9", "…so tell leo before lunch", "chat", undefined], ["conv:s1", "leo", "code", "Shop"]]);
  said[0].run();
  assert.deepEqual(opened, ["c9@r9"]);
});

test("a line is cut to start near the words, and left whole when they are near its start already", () => {
  assert.equal(nearWords("我们最后定了去三亚，12 月中旬人少", "三亚"), "我们最后定了去三亚，12 月中旬人少");
  assert.equal(nearWords("海边和山里都比过了，家属也问了，最后定了去三亚", "三亚 最后"), "…了，家属也问了，最后定了去三亚");
  assert.equal(nearWords("一二，三四五六七八九三亚", "三亚"), "…三四五六七八九三亚", "no mark of punctuation right after the cut");
  assert.equal(nearWords("nothing here", "zebra"), "nothing here");
});
