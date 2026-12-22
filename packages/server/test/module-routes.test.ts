/** The addresses modules answer themselves, as the home node serves them (docs/design/module-host.md §5). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineModule, defineRoute, Refused, Type, type ZirmaModule } from "@zirma/module-kit";
import { checkAccess } from "../src/access.ts";
import { createHttpServer, openHome } from "../src/index.ts";
import { interfacePolicy } from "../src/http.ts";
import { moduleRoutes } from "../src/module-routes.ts";
import { NODE_TABLE, routeTable } from "../src/routes/index.ts";

const bare = (id: string, routes: ZirmaModule["routes"], snapshot?: () => unknown) => defineModule({ id, title: id, migrations: [], ops: [], tools: [], routes, ...(snapshot ? { snapshot } : {}) });
const taken = (method: string, path: string) => NODE_TABLE.accessFor(method, path) !== null;

async function serving(modules: ZirmaModule[]) {
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-routes-")), engine: { submit: async () => ({ reply: "" }) }, modules, verifySnapshots: false });
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { home, base, close: async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); home.close(); } };
}

test("a module's address is served: its body read and checked first, its answer sent as it gave it", async () => {
  const said = { times: 0, value: "a" };
  const demo = bare("demo", [
    defineRoute<{ words: string }>({
      method: "POST", path: "/api/demo/say", access: "device", body: { json: Type.Object({ words: Type.String() }), maxBytes: 64 },
      handle({ body, changed }) {
        if (body.words === "no") throw new Refused("state", "Not that");
        if (body.words === "gone") throw new Refused("missing", "Nothing there");
        if (body.words === "late") throw new Refused("changed", "Changed since", { now: "b" });
        if (body.words === "here") throw new Refused("state", "Only on a Mac", undefined, 501);
        // The old way, a refusal answered as if done: the module's mistake, said as one (module-kit `answered`).
        if (body.words === "answered") return { status: 409, json: { ok: false, reason: "not that" } };
        said.value = body.words;
        changed();
        return { status: 201, json: { heard: body.words } };
      },
    }),
    defineRoute<Uint8Array>({
      method: "POST", path: "/api/demo/put", access: "device", body: { bytes: { max: 4, tooBig: "Four bytes at most", code: "demo_big" } },
      handle: ({ body, sniff, query }) => ({ status: 200, json: { size: body.length, text: sniff(body)?.kind === "text", name: query.get("name") } }),
    }),
    defineRoute({
      method: "GET", path: "/api/demo/bytes", access: "device",
      handle: () => ({ status: 200, headers: { "Content-Type": "application/octet-stream", "Content-Length": 3, "X-Demo": "yes" }, bytes: new Uint8Array([1, 2, 3]) }),
    }),
  ], () => { said.times++; return { says: said.value }; });
  const { home, base, close } = await serving([demo]);
  try {
    const post = (path: string, body: unknown) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post("/api/demo/say", { words: "hello" });
    assert.equal(ok.status, 201);
    assert.deepEqual(await ok.json(), { heard: "hello" });

    // The body is not what the route asked for, or more than it takes: its code never runs.
    const wrong = await post("/api/demo/say", { words: 7 });
    assert.equal(wrong.status, 400);
    assert.match((await wrong.json() as { error: string }).error, /^Invalid body/);
    assert.equal((await post("/api/demo/say", { words: "x".repeat(100) })).status, 413);
    assert.equal(said.value, "hello");

    // What it refuses with is what the device gets: the status its reason has, unless it says its own, and what it
    // carries for the page.
    const refused = async (words: string) => { const answer = await post("/api/demo/say", { words }); return [answer.status, await answer.json()]; };
    assert.deepEqual(await refused("no"), [409, { error: "Not that", code: "state" }]);
    assert.deepEqual(await refused("gone"), [404, { error: "Nothing there", code: "missing" }]);
    assert.deepEqual(await refused("late"), [409, { error: "Changed since", code: "changed", detail: { now: "b" } }]);
    assert.deepEqual(await refused("here"), [501, { error: "Only on a Mac", code: "state" }]);
    assert.equal((await post("/api/demo/say", { words: "answered" })).status, 500, "never sent on as an answer");

    const put = await fetch(`${base}/api/demo/put?name=a.txt`, { method: "POST", body: "abc" });
    assert.deepEqual(await put.json(), { size: 3, text: true, name: "a.txt" });
    const big = await fetch(`${base}/api/demo/put`, { method: "POST", body: "abcdef" });
    assert.equal(big.status, 413);
    assert.deepEqual(await big.json(), { error: "Four bytes at most", code: "demo_big" });

    const bytes = await fetch(`${base}/api/demo/bytes`);
    assert.equal(bytes.headers.get("x-demo"), "yes");
    assert.deepEqual([...new Uint8Array(await bytes.arrayBuffer())], [1, 2, 3]);
    const head = await fetch(`${base}/api/demo/bytes`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), "3");
    assert.equal((await head.arrayBuffer()).byteLength, 0, "the headers alone");

    // The address exists, the method is not one it takes; and an address nobody declared does not exist.
    assert.equal((await fetch(`${base}/api/demo/say`)).status, 405);
    assert.equal((await fetch(`${base}/api/demo/nothing`)).status, 404);

    // `changed()`: the module's kept snapshot is worked out again.
    home.snapshot("demo"); home.snapshot("demo");
    const before = said.times;
    await post("/api/demo/say", { words: "again" });
    assert.deepEqual(home.snapshot("demo")!.snapshot, { says: "again" });
    assert.equal(said.times, before + 1);
  } finally {
    await close();
  }
});

test("who may reach a module's address is what the route says, and decided before it is called", () => {
  const handle = () => ({ status: 200, json: {} });
  const routes = routeTable(moduleRoutes([bare("demo", [
    defineRoute({ method: "GET", path: "/api/demo/open", access: "device", handle }),
    defineRoute({ method: "POST", path: "/api/demo/mac", access: "local", handle }),
    defineRoute({ method: "POST", path: "/api/demo/code", access: "dev", handle }),
  ])], taken));
  const phone = { local: false, dev: false }, trusted = { local: false, dev: true }, mac = { local: true, dev: false };
  const refusal = (work: () => void) => { try { work(); return null; } catch (error) { return [(error as { status: number }).status, (error as { code?: string }).code]; } };
  assert.equal(refusal(() => checkAccess(phone, "GET", "/api/demo/open", routes.accessFor)), null);
  assert.equal(refusal(() => checkAccess(phone, "HEAD", "/api/demo/open", routes.accessFor)), null);
  assert.deepEqual(refusal(() => checkAccess(phone, "POST", "/api/demo/mac", routes.accessFor)), [403, "local_only"]);
  assert.equal(refusal(() => checkAccess(mac, "POST", "/api/demo/mac", routes.accessFor)), null);
  assert.deepEqual(refusal(() => checkAccess(phone, "POST", "/api/demo/code", routes.accessFor)), [403, "needs_dev"]);
  assert.equal(refusal(() => checkAccess(trusted, "POST", "/api/demo/code", routes.accessFor)), null);
  // Another method of an address that exists is still under its level (the Mac-only one is not opened by a GET).
  assert.deepEqual(refusal(() => checkAccess(phone, "GET", "/api/demo/mac", routes.accessFor)), [403, "local_only"]);
  assert.deepEqual(refusal(() => checkAccess(mac, "GET", "/api/demo/none", routes.accessFor)), [404, undefined]);
  // Without the modules' addresses, theirs do not exist: the home node's own table never names a module's.
  assert.deepEqual(refusal(() => checkAccess(mac, "GET", "/api/demo/open", NODE_TABLE.accessFor)), [404, undefined]);
  assert.equal(NODE_TABLE.accessFor("POST", "/api/notes/save"), null);
});

test("a module that claims an address of the home node's, another module's, or none under /api/<name>/ does not start", () => {
  const handle = () => ({ status: 200, json: {} });
  const claims = (path: string, method: "GET" | "POST" = "GET") => bare("demo", [defineRoute({ method, path, access: "device", handle })]);
  assert.throws(() => moduleRoutes([claims("/api/runs/abc/cancel", "POST")], taken), /Module demo: route POST \/api\/runs\/abc\/cancel is one of the home node's own addresses/);
  assert.throws(() => moduleRoutes([claims("/api/state")], taken), /not an address under \/api\/<name>\//);
  assert.throws(() => moduleRoutes([claims("/demo/x")], taken), /not an address under \/api\/<name>\//);
  assert.throws(() => moduleRoutes([claims("/api/demo")], taken), /not an address under/);
  assert.throws(() => moduleRoutes([claims("/api/demo/x"), bare("other", [defineRoute({ method: "GET", path: "/api/demo/x", access: "local", handle })])], taken), /Module other: route GET \/api\/demo\/x is already module demo's/);
  assert.doesNotThrow(() => moduleRoutes([claims("/api/demo/x"), bare("other", [defineRoute({ method: "POST", path: "/api/demo/x", access: "local", handle })])], taken));
  assert.throws(() => openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-routes-")), engine: { submit: async () => ({ reply: "" }) }, modules: [claims("/api/runs/abc/cancel", "POST")] }), /home node's own/);
});

test("a file a module answers with is sent in the parts a device asks for", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-route-file-"));
  const file = join(dir, "lecture.mp4");
  writeFileSync(file, "0123456789");
  writeFileSync(join(dir, "empty.mp4"), "");
  const demo = bare("demo", [
    defineRoute({ method: "GET", path: "/api/demo/video", access: "device", handle: ({ query }) => ({ status: 200, file: query.get("empty") ? join(dir, "empty.mp4") : file, headers: { "Content-Type": "video/mp4", "X-Demo": "yes" } }) }),
  ]);
  const { base, close } = await serving([demo]);
  try {
    const get = (range?: string, method = "GET", path = "/api/demo/video") => fetch(base + path, { method, ...(range ? { headers: { Range: range } } : {}) });
    const whole = await get();
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-type"), "video/mp4");
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.equal(whole.headers.get("content-length"), "10");
    assert.equal(whole.headers.get("x-demo"), "yes");
    assert.equal(await whole.text(), "0123456789");

    const middle = await get("bytes=2-5");
    assert.equal(middle.status, 206);
    assert.equal(middle.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(middle.headers.get("content-length"), "4");
    assert.equal(await middle.text(), "2345");
    // From a place to the end (what a player asks first), the last few, and an end past the file's.
    assert.equal(await (await get("bytes=7-")).text(), "789");
    const tail = await get("bytes=-3");
    assert.equal(tail.headers.get("content-range"), "bytes 7-9/10");
    assert.equal(await tail.text(), "789");
    const over = await get("bytes=8-99");
    assert.equal(over.headers.get("content-range"), "bytes 8-9/10");
    assert.equal(await over.text(), "89");

    // Past the end: refused with the file's size. A Range that is not one range of bytes: the whole file.
    const past = await get("bytes=10-");
    assert.equal(past.status, 416);
    assert.equal(past.headers.get("content-range"), "bytes */10");
    assert.equal((await get("bytes=5-2")).status, 416);
    assert.equal((await get("bytes=0-1,4-5")).status, 200);
    assert.equal((await get("pages=1-2")).status, 200);

    // HEAD says the same without the bytes; an empty file is answered, not hung on.
    const head = await get("bytes=0-3", "HEAD");
    assert.equal(head.status, 206);
    assert.equal(head.headers.get("content-length"), "4");
    assert.equal(await head.text(), "");
    const empty = await get(undefined, "GET", "/api/demo/video?empty=1");
    assert.equal(empty.status, 200);
    assert.equal(await empty.text(), "");
  } finally { await close(); }
});

test("the interface may frame only the sites its modules name, each a plain https host", () => {
  assert.equal(interfacePolicy(), "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");
  assert.equal(
    interfacePolicy(["https://www.youtube-nocookie.com", "https://player.vimeo.com", "https://www.youtube-nocookie.com"]),
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'",
  );
  // Nothing that could say more than a host: no other scheme, no path, no wildcard, no second directive.
  assert.equal(interfacePolicy(["http://example.com", "https://example.com/path", "https://*.example.com", "https://a.com; script-src *", "*", "https://Example.com"]), interfacePolicy());
});
