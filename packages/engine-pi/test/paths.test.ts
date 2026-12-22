/** The paths Pi's file tools open (paths.ts), against Pi's own functions and against the tools themselves: the gate
 * decides on the file the tool really touches only while the two agree, so a Pi upgrade that changes its rules, or
 * which of its tools follow which rule, fails here. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createEditTool, createFindTool, createGrepTool, createLsTool, createReadTool, createWriteTool } from "@earendil-works/pi-coding-agent";
import { change } from "../src/changing.ts";
import { lookCall } from "../src/looking.ts";
import { piOpenPath, piWritePath } from "../src/paths.ts";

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
writeFileSync(join(project, "\u4f1a\u8bae\u3000\u8bb0\u5f55.md"), "x");
writeFileSync(join(project, "plain name.md"), "x");
symlinkSync(join(base, "nowhere"), join(project, "it\u2019s gone.md"));

/** What a model may write for a path, the tricky ones first. None of them is opened. */
const WRITTEN = [
  "~", "~/.ssh/id_rsa", "~/../etc/passwd", "@/etc/passwd", "@src/app.ts", "@~/.zshrc", "file:///etc/passwd", "file:///tmp/a%20b.txt",
  "src\u00A0app.ts", "src/\u3000x", "/etc/hosts", "/etc/hosts/x", "../other/x", "src/./app.ts", "", ".", "~user/x", "a~/b",
  "Screenshot 9.41.07 PM.png", "Café.md", "Capture d'écran.png", "会议\u3000记录.md", "会议 记录.md", "plain\u00A0name.md", "it's gone.md",
  pathToFileURL(join(project, "Screenshot 9.41.07 PM.png")).href, pathToFileURL(join(project, "Capture d'écran.png")).href, "file:///tmp/100%25/x",
];

test("the path a write makes is the one Pi's write tool makes: as written", () => {
  for (const written of WRITTEN) assert.equal(piWritePath(written, project), pi.resolveToCwd(written, project), JSON.stringify(written));
});

test("the path a read, edit, grep, find or ls opens is the one Pi's tools open, other spellings of a name included", () => {
  for (const written of WRITTEN) assert.equal(piOpenPath(written, project), pi.resolveReadPath(written, project), JSON.stringify(written));
  assert.equal(piOpenPath("Screenshot 9.41.07 PM.png", project), join(project, "Screenshot 9.41.07\u202FPM.png"), "the fixture exercises the spellings");
  assert.equal(piOpenPath("plain\u00A0name.md", project), join(project, "plain name.md"));
  assert.equal(piOpenPath("it's gone.md", project), join(project, "it\u2019s gone.md"), "a link that leads nowhere is there");
  // An address no file can have: the tool refuses it, so there is nothing to decide on.
  assert.throws(() => pi.resolveReadPath("file:///tmp/a%2Fb", project));
  assert.throws(() => piOpenPath("file:///tmp/a%2Fb", project));
});

test("each of Pi's file tools, really run, touches the file the gate decided on", async () => {
  // Every name exists only under another spelling than the one written, and links out of the project: a decision on
  // the path as written would let the tool out unasked.
  const outside = join(base, "outside"), shop = join(base, "linked");
  mkdirSync(join(outside, "folder"), { recursive: true });
  mkdirSync(shop);
  writeFileSync(join(outside, "folder", "MARK.txt"), "MARK\n");
  writeFileSync(join(outside, "note.txt"), "MARK\n");
  symlinkSync(join(outside, "folder"), join(shop, "Dana\u2019s"));
  symlinkSync(join(outside, "note.txt"), join(shop, "Dana\u2019s.txt"));
  const places = { root: shop, cwd: base };
  const words = (result: { content: Array<{ type: string; text?: string }> }) => result.content.map((part) => part.text ?? "").join("");

  assert.equal(realpathSync(lookCall("read", { path: "Dana's.txt" }, places).path), join(outside, "note.txt"));
  assert.match(words(await createReadTool(shop).execute("1", { path: "Dana's.txt" })), /MARK/);
  for (const name of ["ls", "grep", "find"]) assert.equal(realpathSync(lookCall(name, { path: "Dana's" }, places).path), join(outside, "folder"), name);
  assert.match(words(await createLsTool(shop).execute("2", { path: "Dana's" })), /MARK\.txt/);
  assert.match(words(await createGrepTool(shop).execute("3", { pattern: "MARK", path: "Dana's" })), /MARK/);
  // find runs a program of its own (fd); standing in for it shows the folder it is sent to.
  const searched: string[] = [];
  await createFindTool(shop, { operations: { exists: (path) => existsSync(path), glob: (_pattern, path) => { searched.push(path); return []; } } }).execute("4", { pattern: "*", path: "Dana's" });
  assert.deepEqual(searched, [lookCall("find", { path: "Dana's" }, places).path]);

  const edits = [{ oldText: "MARK", newText: "EDITED" }];
  const edit = change("edit", { path: "Dana's.txt", edits }, places);
  assert.deepEqual([edit.path, edit.inProject, edit.created], [join(outside, "note.txt"), false, false], "the edit is decided as one outside the project");
  await createEditTool(shop).execute("5", { path: "Dana's.txt", edits });
  assert.equal(readFileSync(edit.path, "utf8"), "EDITED\n");

  const write = change("write", { path: "Dana's.txt", content: "new\n" }, places);
  assert.deepEqual([write.path, write.inProject, write.created], [join(shop, "Dana's.txt"), true, true], "a write makes the name as written");
  await createWriteTool(shop).execute("6", { path: "Dana's.txt", content: "new\n" });
  assert.equal(readFileSync(write.path, "utf8"), "new\n");
  assert.equal(readFileSync(edit.path, "utf8"), "EDITED\n", "and leaves the other alone");
});

test("a look the model writes with ~ or file:// is decided on the file Pi reads, not on one inside the project", () => {
  const places = { root: project, cwd: base };
  assert.equal(lookCall("read", { path: "~/.ssh/id_rsa" }, places).path, pi.resolveReadPath("~/.ssh/id_rsa", project));
  assert.notEqual(lookCall("read", { path: "~/.ssh/id_rsa" }, places).path, join(project, "~", ".ssh", "id_rsa"));
  assert.equal(lookCall("ls", { path: "file:///etc" }, places).path, "/etc");
  assert.equal(lookCall("grep", { pattern: "x", path: "@/etc" }, places).path, join(project, "@", "etc"), "a leading @ is part of the name");
});
