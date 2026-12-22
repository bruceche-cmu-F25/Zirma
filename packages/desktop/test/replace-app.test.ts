import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { quitInstalledApp } from "../src/quit-app.ts";
import { type AppSteps, besideApp, stageApp, switchApp } from "../src/replace-app.ts";

/** A folder for Applications, Trash and the build, with an app of a given build in it. */
function machine(installed: string | null) {
  const root = mkdtempSync(join(tmpdir(), "zirma-replace-"));
  const target = join(root, "Applications", "Zirma.app");
  const trash = join(root, "Trash");
  const built = join(root, "build", "Zirma.app");
  const app = (path: string, build: string) => { mkdirSync(join(path, "Contents"), { recursive: true }); writeFileSync(join(path, "Contents", "build"), build); };
  mkdirSync(join(root, "Applications"));
  mkdirSync(trash);
  app(built, "new");
  if (installed) app(target, installed);
  const done: string[] = [];
  const steps: AppSteps = {
    copy: (from, to) => { done.push("copy"); cpSync(from, to, { recursive: true }); },
    check: () => { done.push("check"); },
    quit: () => { done.push("quit"); },
    open: (path) => { done.push(`open ${buildOf(path)}`); },
    trash: (path) => { done.push(`trash ${buildOf(path)}`); renameSync(path, join(trash, `${done.length}.app`)); },
    say: () => {},
  };
  return { target, built, trash, steps, done, app };
}
const buildOf = (app: string) => (existsSync(app) ? readFileSync(join(app, "Contents", "build"), "utf8") : null);

test("the new build is copied and checked beside the installed one before that one is quit, then takes its place", () => {
  const { target, built, steps, done } = machine("old");
  const staged = stageApp(built, target, steps);
  assert.equal(buildOf(target), "old", "the installed app is untouched while the new one is copied and checked");
  switchApp(staged, target, steps);
  assert.deepEqual(done, ["copy", "check", "quit", "open new", "trash old"]);
  assert.equal(buildOf(target), "new");
  assert.ok(!existsSync(besideApp(target).staged) && !existsSync(besideApp(target).previous), "nothing left beside it");
});

test("a first install has nothing to quit or put in the Trash", () => {
  const { target, built, steps, done } = machine(null);
  switchApp(stageApp(built, target, steps), target, steps);
  assert.deepEqual(done, ["copy", "check", "open new"]);
  assert.equal(buildOf(target), "new");
});

test("a build that fails its check, or a copy cut short, never reaches the installed app", () => {
  const breaks: Record<"copy" | "check", (steps: AppSteps) => void> = {
    copy: (steps) => { steps.copy = (from, to) => { cpSync(from, to, { recursive: true }); throw new Error("copy failed"); }; },
    check: (steps) => { steps.check = () => { throw new Error("check failed"); }; },
  };
  for (const [broken, breakIt] of Object.entries(breaks)) {
    const { target, built, steps, done } = machine("old");
    breakIt(steps);
    assert.throws(() => stageApp(built, target, steps), new RegExp(`${broken} failed`));
    assert.equal(buildOf(target), "old");
    assert.ok(!done.includes("quit"), "the installed app was not even quit");
    assert.ok(!existsSync(besideApp(target).staged), "no half copy left");
  }
});

test("a new build that will not open: the installed one goes back and is opened again", () => {
  const { target, built, steps, done } = machine("old");
  const staged = stageApp(built, target, steps);
  steps.open = (path) => { done.push(`open ${buildOf(path)}`); if (buildOf(path) === "new") throw new Error("LaunchServices refused it"); };
  assert.throws(() => switchApp(staged, target, steps), /LaunchServices refused it/);
  assert.equal(buildOf(target), "old");
  assert.deepEqual(done.slice(2), ["quit", "open new", "open old"]);
  assert.ok(!existsSync(besideApp(target).staged) && !existsSync(besideApp(target).previous));
});

test("an installed app that will not quit is left as it is", () => {
  const { target, built, steps } = machine("old");
  const staged = stageApp(built, target, steps);
  steps.quit = () => { throw new Error("Zirma did not quit"); };
  assert.throws(() => switchApp(staged, target, steps), /did not quit/);
  assert.equal(buildOf(target), "old");
  assert.ok(!existsSync(besideApp(target).staged));
});

test("an install cut off between the two renames is put right by the next one before it does anything", () => {
  const { target, built, steps, done, app } = machine(null);
  // The old app set aside, nothing in its place, and a half copy of the new one.
  app(besideApp(target).previous, "old");
  app(besideApp(target).staged, "half");
  steps.check = () => { throw new Error("stop here"); };
  assert.throws(() => stageApp(built, target, steps), /stop here/);
  assert.equal(buildOf(target), "old", "the set-aside app is back in its place");
  assert.ok(!done.some((step) => step.startsWith("trash")), "and it was not put in the Trash");
});

test("one cut off after the new app opened only has the old one left to put in the Trash", () => {
  const { target, built, steps, done, app } = machine("new-already");
  app(besideApp(target).previous, "old");
  switchApp(stageApp(built, target, steps), target, steps);
  assert.deepEqual(done.slice(0, 2), ["trash old", "copy"]);
  assert.equal(buildOf(target), "new");
});

test("a Trash that refuses does not make a finished install a failure", () => {
  const { target, built, steps } = machine("old");
  const said: string[] = [];
  steps.say = (text) => said.push(text);
  steps.trash = () => { throw new Error("no Trash"); };
  switchApp(stageApp(built, target, steps), target, steps);
  assert.equal(buildOf(target), "new");
  assert.equal(buildOf(besideApp(target).previous), "old", "kept beside it; the next install moves it");
  assert.match(said.at(-1)!, /stays as .*Zirma\.app\.previous/);
});

/** An install over an app that is open, with stand-ins for the Mac's commands. `quits`: after how many half seconds
 * the app is gone once it is asked to quit (never, when the user chose Stay). */
function installOver(running: boolean, quits: number, answer = (is: boolean) => String(is)) {
  const { target, built, steps, done } = machine("old");
  const said: string[] = [];
  steps.say = (text) => said.push(text);
  let asked = false, waited = 0;
  steps.quit = (app) => quitInstalledApp(app, (command, args) => {
    if (command === "/bin/sleep") { waited++; return ""; }
    assert.equal(command, "/usr/bin/osascript", "nothing is ever ended by a signal");
    assert.ok(args.at(-1)!.includes(JSON.stringify(target)), "only the app at the installed path is meant");
    if (args.at(-1)!.includes("app.terminate")) { asked = true; return ""; }
    return answer(running && !(asked && waited >= quits));
  }, steps.say);
  const staged = stageApp(built, target, steps);
  return { target, staged, done, said, waited: () => waited, asked: () => asked, install: () => switchApp(staged, target, steps) };
}

test("an app that stays open keeps its place: the install stops after two minutes, and says what it waits for", () => {
  const { install, target, staged, done, said, waited } = installOver(true, Infinity);
  assert.throws(install, /Zirma\.app did not quit, so nothing was replaced/);
  assert.equal(buildOf(target), "old");
  assert.ok(!existsSync(staged) && !existsSync(besideApp(target).previous));
  assert.deepEqual(done, ["copy", "check"]);
  assert.equal(waited(), 240);
  assert.equal(said.filter((one) => /still open/.test(one)).length, 1);
});

test("an answer that does not say whether the app is running stops the install", () => {
  const { install, target, staged, asked } = installOver(true, 0, () => "");
  assert.throws(install, /Could not tell whether/);
  assert.equal(buildOf(target), "old");
  assert.ok(!existsSync(staged) && !asked());
});

test("the new build goes in once the app has quit: at once, or when the user takes a while to answer", () => {
  for (const quits of [0, 1, 40]) {
    const { install, target, waited } = installOver(true, quits);
    install();
    assert.equal(buildOf(target), "new");
    assert.equal(waited(), quits);
  }
});

test("an app that is not open is not asked to quit", () => {
  const { install, target, asked } = installOver(false, 0);
  install();
  assert.equal(buildOf(target), "new");
  assert.ok(!asked());
});
