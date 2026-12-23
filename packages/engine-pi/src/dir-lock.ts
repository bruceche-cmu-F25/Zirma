/** One at a time across the home node and its engine workers, for secrets two of them may rewrite at once: model
 * credentials (credentials.ts) and MCP sign-ins (mcp-store.ts), whose refreshed tokens a second refresh would lose.
 *
 * The lock is a directory: making one succeeds in one process only. It is held while the work runs and removed after.
 * Calls in this process for the same lock take turns first, so a process never waits on its own lock. A process that
 * died holding one leaves it behind: after `staleMs` it is taken over. Waiting longer than `waitMs` gives up with the
 * caller's own error. */
import { mkdirSync, rmSync, statSync } from "node:fs";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export interface DirLocks {
  /** Runs `action` holding the lock directory at `path`. */
  locked<T>(path: string, action: () => Promise<T>): Promise<T>;
}

export function dirLocks(options: { busy(): Error; staleMs?: number; waitMs?: number }): DirLocks {
  const staleMs = options.staleMs ?? 30_000, waitMs = options.waitMs ?? 15_000;
  const queues = new Map<string, Promise<unknown>>();

  async function acquire(path: string): Promise<void> {
    const deadline = Date.now() + waitMs;
    for (;;) {
      try { mkdirSync(path); return; } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        // Gone meanwhile (its holder let go): try again at once.
        try { if (Date.now() - statSync(path).mtimeMs > staleMs) { rmSync(path, { recursive: true, force: true }); continue; } } catch { continue; }
        if (Date.now() > deadline) throw options.busy();
        await sleep(40);
      }
    }
  }

  return {
    locked(path, action) {
      const run = (queues.get(path) ?? Promise.resolve()).then(async () => {
        await acquire(path);
        try { return await action(); } finally { rmSync(path, { recursive: true, force: true }); }
      });
      // The next call waits for this one to end, however it ends; its failure is this call's to report.
      queues.set(path, run.catch(() => undefined));
      return run;
    },
  };
}
