/** The paths Pi's file tools open (paths.ts), against Pi's own functions: the gate decides on the file the tool
 * really touches only while the two agree, so a Pi upgrade that changes its rules fails here. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lookCall } from "../src/looking.ts";
import { piPath, piReadPath } from "../src/paths.ts";

/** Pi's own `resolveToCwd` and `resolveReadPath`, which its package does not export, read from its files. */
const pi = (await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "core", "tools", "path-utils.js")).href)) as {
  resolveToCwd(path: string, cwd: string): string;
  resolveReadPath(path: string, cwd: string): string;
};

const base = realpathSync(mkdtempSync(join(tmpdir(), "zirma-pi-paths-")));
const project = join(base, "shop");
mkdirSync(join(project, "src"), { recursive: true });
writeFileSync(join(project, "Screenshot 9.41.07\u202FPM.png"), "x");
writeFileSync(join(project, "Caf\u0065\u0301.md"), "x");
writeFileSync(join(project, "Capture d\u2019\u00e9cran.png"), "x");

/** What a model may write for a path, the tricky ones first. None of them is opened. */
const WRITTEN = [
  "~", "~/.ssh/id_rsa", "~/../etc/passwd", "@/etc/passwd", "@src/app.ts", "@~/.zshrc", "file:///etc/passwd", "file:///tmp/a%20b.txt",
  "src\u00A0app.ts", "src/\u3000x", "/etc/hosts", "../other/x", "src/./app.ts", "", ".", "~user/x", "a~/b",
  "Screenshot 9.41.07 PM.png", "Café.md", "Capture d'écran.png",
];

test("the path a write, edit, grep, find or ls opens is the one Pi's tools open", () => {
  for (const written of WRITTEN) assert.equal(piPath(written, project), pi.resolveToCwd(written, project), JSON.stringify(written));
});

test("the path a read opens is the one Pi's read tool opens, other spellings of a name included", () => {
  for (const written of WRITTEN) assert.equal(piReadPath(written, project), pi.resolveReadPath(written, project), JSON.stringify(written));
  assert.equal(piReadPath("Screenshot 9.41.07 PM.png", project), join(project, "Screenshot 9.41.07\u202FPM.png"), "the fixture exercises the spellings");
});

test("a look the model writes with ~, @ or file:// is decided on the file Pi reads, not on one inside the project", () => {
  const places = { root: project, cwd: base };
  assert.equal(lookCall("read", { path: "~/.ssh/id_rsa" }, places).path, pi.resolveReadPath("~/.ssh/id_rsa", project));
  assert.notEqual(lookCall("read", { path: "~/.ssh/id_rsa" }, places).path, join(project, "~", ".ssh", "id_rsa"));
  assert.equal(lookCall("grep", { pattern: "x", path: "@/etc" }, places).path, "/etc");
  assert.equal(lookCall("ls", { path: "file:///etc" }, places).path, "/etc");
});
