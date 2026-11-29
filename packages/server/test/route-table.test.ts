/** The home node's one table of routes (routes/table.ts): how an address finds its route, and what it says when it
 * finds none. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { json, routeTable, type Route } from "../src/routes/table.ts";
import { NODE_ROUTES } from "../src/routes/index.ts";

const answer = () => json(200, {});
const r = (method: Route["method"], path: string, access: Route["access"] = "device"): Route => ({ method, path, access, handle: answer });

test("the most literal address wins, whatever the order it was written in", () => {
  const table = routeTable([r("GET", "/api/things/:id"), r("GET", "/api/things/archived", "local")]);
  const found = table.match("GET", "/api/things/archived");
  assert.ok(found && "route" in found);
  assert.equal(found.route.path, "/api/things/archived");
  const other = table.match("GET", "/api/things/t1");
  assert.ok(other && "route" in other);
  assert.deepEqual(other.params, { id: "t1" });
});

test("a part's own pattern may hold a slash in a class, and matches one part only", () => {
  const table = routeTable([r("GET", "/api/accounts/:email([^/]{3,200})/check"), r("GET", "/api/ops/:name([a-z]+\\.[a-z_]+)")]);
  const found = table.match("GET", "/api/accounts/you%40example.com/check");
  assert.ok(found && "route" in found);
  assert.deepEqual(found.params, { email: "you%40example.com" });
  assert.equal(table.match("GET", "/api/accounts/a/b/check"), null, "two parts are not one");
  assert.ok(table.match("GET", "/api/ops/todo.add"));
  assert.equal(table.match("GET", "/api/ops/Todo"), null);
  assert.equal(table.match("GET", "/api/things/x1"), null, "a default part is letters, digits, _ and -");
});

test("HEAD is a GET; another method at an address that exists is 405, and only this machine is told so", () => {
  const table = routeTable([r("GET", "/api/files/:id"), r("POST", "/api/files")]);
  assert.ok(table.match("HEAD", "/api/files/f1"));
  assert.deepEqual(table.match("DELETE", "/api/files/f1"), { allowed: ["GET"] });
  assert.equal(table.accessFor("GET", "/api/files/f1"), "device");
  assert.equal(table.accessFor("DELETE", "/api/files/f1"), "local");
  assert.equal(table.accessFor("GET", "/api/nothing"), null);
});

test("a table refuses the same route twice, and an address outside /api/", () => {
  assert.throws(() => routeTable([r("GET", "/api/a/b"), r("GET", "/api/a/b", "local")]), /in the table twice/);
  assert.doesNotThrow(() => routeTable([r("GET", "/api/a/b"), r("POST", "/api/a/b")]));
  assert.throws(() => routeTable([r("GET", "/elsewhere")]), /not under \/api\//);
});

test("the home node's own table builds, every route has a level, and few are open before pairing or the web lock", () => {
  assert.doesNotThrow(() => routeTable(NODE_ROUTES));
  assert.ok(NODE_ROUTES.length > 100, `${NODE_ROUTES.length} routes`);
  for (const route of NODE_ROUTES) assert.ok(["device", "dev", "local"].includes(route.access), `${route.method} ${route.path}`);
  // Only pairing is open to a device that is not paired, and only the web lock's own addresses to a locked browser.
  assert.deepEqual(NODE_ROUTES.filter((route) => route.unpaired).map((route) => `${route.method} ${route.path}`), ["POST /api/pair"]);
  assert.deepEqual(NODE_ROUTES.filter((route) => route.whileLocked).map((route) => `${route.method} ${route.path}`).sort(),
    ["GET /api/device/web-lock", "POST /api/device/activity", "POST /api/device/unlock"]);
});
