/** Settings → Connectors and 「以后都允许」 (docs/design/engine-seam.md §3.1.2): each connector lists the tools the
 * user always allows, each can be taken back, and removing the connector forgets them. */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { grantTool, listToolGrants } from "@zirma/core";
import { McpConnectors } from "@zirma/engine-pi";
import { todoModule } from "@zirma/module-todo";
import type { McpConnectorsResponse } from "@zirma/protocol";
import { createHttpServer, openHome } from "../src/index.ts";
import { fileStore } from "../src/secrets.ts";

test("the connector list carries what is always allowed; ask-again takes one back; removing the connector forgets the rest", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-connector-grants-"));
  const home = openHome({ dataDir, engine: { submit: () => Promise.reject(new Error("no engine")) }, modules: [todoModule] });
  const mcp = new McpConnectors({ dataDir, secrets: fileStore(join(dataDir, "secrets.json")), probe: async () => ({ state: "connected", tools: 3, readOnly: 1 }) });
  const server: Server = createHttpServer(home, { port: 0, uiDir: "/nonexistent", mcp });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const listed = async () => (await (await fetch(`${base}/api/connections/mcp`)).json()) as McpConnectorsResponse;
  try {
    assert.equal((await post("/api/connections/mcp", { name: "notes", url: "https://notes.example.com/mcp" })).status, 200);
    grantTool(home.world, "notes/save_note", "home");
    grantTool(home.world, "notes/move_note", "home");
    grantTool(home.world, "other/save", "home");
    assert.deepEqual((await listed()).servers.map((one) => [one.name, one.allowed]), [["notes", ["move_note", "save_note"]]], "each connector its own");

    assert.equal((await post("/api/connections/mcp/notes/ask-again", { tool: "save_note" })).status, 200);
    assert.deepEqual((await listed()).servers[0].allowed, ["move_note"]);
    assert.equal((await post("/api/connections/mcp/notes/ask-again", {})).status, 400, "names the tool");

    assert.equal((await post("/api/connections/mcp/notes/remove", {})).status, 200);
    assert.deepEqual(listToolGrants(home.world).map((grant) => `${grant.server}/${grant.tool}`), ["other/save"], "another connector's stay");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mcp.close();
    home.close();
  }
});
