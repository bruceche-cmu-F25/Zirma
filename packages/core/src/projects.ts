/** Projects: folders on the home node that Zirma may work in. A conversation either belongs to no project (an
 * everyday conversation) or to one (a development session), fixed when it is created (docs/design/dev-mode.md).
 *
 * A project is added untrusted. Trust allows coding sessions to start there under their selected permission mode.
 * The path is the home node's; only the home node's own machine may add one.
 */
import { execFile } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { recordDomainEvent } from "./events.ts";
import { iso, newId } from "./ids.ts";
import type { World } from "./world.ts";

export interface Project {
  id: string;
  name: string;
  /** Absolute and resolved (no symlinks), on the home node. */
  path: string;
  createdAt: string;
  /** When the user trusted it; null until then, and no session can start. */
  trustedAt: string | null;
  /** Permission mode for the next new session in this project. */
  defaultMode: SessionMode;
}

export class ProjectError extends Error {
  override readonly name = "ProjectError";
  /** `exists`: a new project's folder is already there and not empty. `git`: `git init` did not work there. */
  readonly code: ProjectErrorCode;
  constructor(code: ProjectErrorCode, message?: string) {
    super(message ?? (code === "missing" ? "No such project" : code === "untrusted" ? "This folder is not trusted yet" : "Invalid project"));
    this.code = code;
  }
}

export type ProjectErrorCode = "missing" | "invalid" | "untrusted" | "exists" | "git";

export const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** In a development session, `plan` blocks edits and shell calls, `ask` prompts, and `edits` allows
 * project file edits and commands launched from the session folder. External file edits still ask. */
export const SESSION_MODES = ["plan", "ask", "edits"] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

function toProject(row: Record<string, unknown>): Project {
  return { id: row.id as string, name: row.name as string, path: row.path as string, createdAt: row.created_at as string,
    trustedAt: (row.trusted_at as string | null) ?? null, defaultMode: row.default_mode as SessionMode };
}

/** Projects not removed, most recently added first. */
export function listProjects(world: World): Project[] {
  return world.db.prepare("SELECT * FROM core_projects WHERE removed_at IS NULL ORDER BY created_at DESC, rowid DESC").all().map(toProject);
}

export function getProject(world: World, id: string): Project {
  const project = findProject(world, id);
  if (!project) throw new ProjectError("missing");
  return project;
}

/** The project, or null when there is none by that id (removed, or never added). */
export function findProject(world: World, id: string): Project | null {
  const row = PROJECT_ID.test(id) ? world.db.prepare("SELECT * FROM core_projects WHERE id = ? AND removed_at IS NULL").get(id) : undefined;
  return row ? toProject(row) : null;
}

/** Adds a folder (or returns the one already added there). It starts untrusted. */
export function addProject(world: World, input: { path: string; name?: string }, now: number = Date.now()): Project {
  if (typeof input.path !== "string" || !isAbsolute(input.path)) throw new ProjectError("invalid", "A project is an absolute folder path");
  let path: string;
  try {
    path = realpathSync(input.path);
    if (!statSync(path).isDirectory()) throw new Error("not a folder");
  } catch {
    throw new ProjectError("invalid", "That folder does not exist");
  }
  return record(world, path, input.name, "project.added", now);
}

function record(world: World, path: string, wanted: string | undefined, kind: "project.added" | "project.created", now: number): Project {
  const name = (wanted ?? basename(path)).replace(/\s+/g, " ").trim().slice(0, 80) || path;
  return world.tx((db) => {
    const existing = db.prepare("SELECT * FROM core_projects WHERE path = ? AND removed_at IS NULL").get(path);
    if (existing) return toProject(existing);
    const id = newId();
    db.prepare("INSERT INTO core_projects (id, name, path, created_at) VALUES (?, ?, ?, ?)").run(id, name, path, iso(now));
    recordDomainEvent(world, { kind, subject: `project:${id}`, payload: { name, path }, actor: "user", now });
    return toProject(db.prepare("SELECT * FROM core_projects WHERE id = ?").get(id)!);
  });
}

// A brand-new project: a folder Zirma makes, with an empty git repository in it, so that worktrees, commits and pull
// requests work from the first session. Making the folder cannot happen inside a transaction, so it comes in two
// steps: `newProjectFolder` makes it, `createProject` records it, and `discardProjectFolder` undoes the first when
// the second fails.

/** Where a new project goes when the user names no other place: beside the most recently added project, else
 * `~/code`, else the home folder. */
export function defaultProjectParent(world: World, home: string = homedir()): string {
  const latest = listProjects(world)[0];
  if (latest && existsSync(dirname(latest.path))) return dirname(latest.path);
  const code = join(home, "code");
  return existsSync(code) && statSync(code).isDirectory() ? code : home;
}

/** A new project's folder, made: `<parent>/<name>` with `git init` run in it (first branch `main`, and an empty first
 * commit when git knows who the user is). An empty folder
 * that is already there is used; one with anything in it is refused. `~` in the parent is the home folder.
 * `made`: whether the folder itself is new (what `discardProjectFolder` may remove). */
export async function newProjectFolder(input: { parent: string; name: string }, home: string = homedir()): Promise<{ path: string; made: boolean }> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name === "." || name === ".." || /[/\0]/.test(name) || name.length > 80) throw new ProjectError("invalid", "A project name is one folder name");
  const given = typeof input.parent === "string" ? input.parent.trim() : "";
  const expanded = given === "~" ? home : given.startsWith("~/") ? join(home, given.slice(2)) : given;
  if (!isAbsolute(expanded)) throw new ProjectError("invalid", "The parent is an absolute folder path");
  let parent: string;
  try {
    parent = realpathSync(expanded);
    if (!statSync(parent).isDirectory()) throw new Error("not a folder");
  } catch {
    throw new ProjectError("invalid", "That parent folder does not exist");
  }
  const path = join(parent, name);
  let made = true;
  try {
    await mkdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw new ProjectError("invalid", "That folder cannot be made there");
    const empty = await readdir(path).then((entries) => entries.length === 0, () => false);
    if (!empty) throw new ProjectError("exists", "That folder is already there and not empty");
    made = false;
  }
  if (!await git(path, ["init", "--quiet", "--initial-branch=main"])) {
    await discardProjectFolder({ path, made });
    throw new ProjectError("git", "git init did not work in that folder");
  }
  // A worktree starts from a commit, so a session can have one of its own from the first day. Without a name and
  // email for git there is no commit; the repository works all the same, and the first commit is the user's.
  await git(path, ["-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "--no-verify", "-m", "Initial commit"]);
  return { path: realpathSync(path), made };
}

/** Where git is looked for besides the home node's PATH, which the system may have started bare. */
const TOOL_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];

function git(cwd: string, args: string[]): Promise<boolean> {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", PATH: [process.env.PATH ?? "", ...TOOL_PATH].filter(Boolean).join(":") };
  return new Promise((resolve) => execFile("git", args, { cwd, env, timeout: 10_000 }, (error) => resolve(!error)));
}

/** Records a folder `newProjectFolder` made as a project. It starts untrusted, like an added one. */
export function createProject(world: World, input: { path: string; name?: string }, now: number = Date.now()): Project {
  if (!isAbsolute(input.path) || !existsSync(join(input.path, ".git"))) throw new ProjectError("invalid", "A new project is a folder newProjectFolder made");
  return record(world, input.path, input.name, "project.created", now);
}

/** Undoes `newProjectFolder`: the folder when it made it, else only the repository it started there. */
export async function discardProjectFolder(folder: { path: string; made: boolean }): Promise<void> {
  await rm(folder.made ? folder.path : join(folder.path, ".git"), { recursive: true, force: true });
}

/** The user allows coding sessions to work in this folder under their selected permission mode. */
export function trustProject(world: World, id: string, now: number = Date.now()): Project {
  return world.tx((db) => {
    const project = getProject(world, id);
    if (!project.trustedAt) {
      db.prepare("UPDATE core_projects SET trusted_at = ? WHERE id = ?").run(iso(now), id);
      recordDomainEvent(world, { kind: "project.trusted", subject: `project:${id}`, payload: { name: project.name, path: project.path }, actor: "user", now });
    }
    return getProject(world, id);
  });
}

/** Removed from Zirma (nothing on disk is touched). Its sessions stay readable but take no new requests. */
export function removeProject(world: World, id: string, now: number = Date.now()): void {
  world.tx((db) => {
    const project = getProject(world, id);
    db.prepare("UPDATE core_projects SET removed_at = ? WHERE id = ?").run(iso(now), id);
    recordDomainEvent(world, { kind: "project.removed", subject: `project:${id}`, payload: { name: project.name }, actor: "user", now });
  });
}
