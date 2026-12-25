/** What a drag over a goal carries, and what is let go there (docs/design/desk.md §17.4; pages/goal/drag.ts). */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { DragEvent } from "react";
import { carried, dropped, heldBench, heldThing, holdBench, holdThing } from "../src/pages/goal/drag.ts";
import type { Making } from "../src/pages/goal/making.ts";

/** A drag as the browser hands it over: what is set as it starts is what is read as it is let go. */
function drag(set: Record<string, string> = {}, files: string[] = []) {
  const data = new Map(Object.entries(set)), target = new EventTarget();
  const dataTransfer = {
    get types() { return [...data.keys(), ...(files.length ? ["Files"] : [])]; },
    setData: (type: string, value: string) => { data.set(type, value); }, getData: (type: string) => data.get(type) ?? "",
    files: files.map((name) => ({ name })), effectAllowed: "all",
  };
  return { event: { dataTransfer, currentTarget: target } as unknown as DragEvent, end: () => target.dispatchEvent(new Event("dragend")) };
}
function making() {
  const asked: unknown[] = [];
  const made: Making = {
    page: async () => null,
    files: async (files) => { asked.push(files.map((file) => file.name)); return files.map((file) => `目标/求职/${file.name}`); },
    link: async (said) => { asked.push(said); return said.includes("fails") ? null : { thing: said }; },
  };
  return { made, asked };
}
const origin = (t: TestContext) => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "http://127.0.0.1:7520" } });
  t.after(() => { if (had) Object.defineProperty(globalThis, "location", had); else Reflect.deleteProperty(globalThis, "location"); });
};

test("a thing is carried as it is named, whatever kind it is, and held until the drag ends", async () => {
  const { made, asked } = making();
  for (const thing of ["目标/求职/计划", "https://example.org/a?b=c#d", "talk:c1"]) {
    const { event, end } = drag();
    holdThing(event, thing, "名字");
    assert.deepEqual([carried(event.dataTransfer), heldThing(), heldBench()], ["thing", thing, null], thing);
    assert.deepEqual(await dropped(event, made), [thing]);
    end();
    assert.equal(heldThing(), null);
  }
  assert.deepEqual(asked, [], "nothing is saved for what is there already");
  // Another place reads it too: a question takes a page, another app a web page's address.
  const page = drag(), web = drag();
  holdThing(page.event, "目标/求职/计划", "计划");
  holdThing(web.event, "https://example.org", "例子");
  assert.deepEqual([page.event.dataTransfer.getData("text/plain"), web.event.dataTransfer.getData("text/uri-list")], ["计划", "https://example.org"]);
  web.end();
});

test("a workbench is not a thing: nothing is let go for it", async () => {
  const { event, end } = drag();
  holdBench(event, "b1", "投简历");
  assert.deepEqual([carried(event.dataTransfer), heldBench(), heldThing()], ["bench", "b1", null]);
  assert.deepEqual(await dropped(event, making().made), []);
  end();
});

test("an address from elsewhere is saved first, files are put in the folder; words, and what is this app's own, are not taken", async (t) => {
  origin(t);
  const { made, asked } = making();
  const address = (list: string) => drag({ "text/uri-list": list, "text/plain": "words" }).event;
  assert.deepEqual(await dropped(address("# a comment\r\nhttps://example.org/post\r\n"), made), ["https://example.org/post"]);
  assert.deepEqual(await dropped(address("https://fails.example.org/"), made), [], "one that could not be saved is not put on");
  assert.deepEqual(asked.splice(0), ["https://example.org/post", "https://fails.example.org/"]);
  for (const own of ["http://127.0.0.1:7520/api/files/a.png", "file:///tmp/a.png", "javascript:alert(1)", ""]) assert.deepEqual(await dropped(address(own), made), [], own);
  assert.deepEqual(asked, []);
  assert.deepEqual(await dropped(drag({}, ["讲义.pdf", "a.md"]).event, made), ["目标/求职/讲义.pdf", "目标/求职/a.md"]);
  assert.equal(carried(drag({ "text/plain": "words" }).event.dataTransfer), null);
  assert.equal(carried(null), null);
});
