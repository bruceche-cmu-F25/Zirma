/** The user's own shell and environment, for what runs for them in a development session (a terminal, a background
 * process): their login shell, and their environment without what is only Zirma's, under its current name or the
 * names it had before (an older install may still set them). */
import { existsSync } from "node:fs";

const OURS = /^(ZIRMA_|ISOCLINE_|ALFRED_|ELECTRON_)/;

export function userShell(from: NodeJS.ProcessEnv = process.env): { shell: string; env: Record<string, string> } {
  const shell = from.SHELL && existsSync(from.SHELL) ? from.SHELL : "/bin/zsh";
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(from)) if (value !== undefined && !OURS.test(key)) env[key] = value;
  return { shell, env };
}
