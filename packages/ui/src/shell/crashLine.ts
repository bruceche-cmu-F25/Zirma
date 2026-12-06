/** How a part of the window that failed to draw is logged (shell/Crash.tsx). */

/** The one line logged for a failure: what broke, the error's stack, and the components it went through. */
export function crashLine(where: string, error: unknown, componentStack?: string | null): string {
  const stack = error instanceof Error ? error.stack || `${error.name}: ${error.message}` : String(error);
  return `[zirma] ${where} failed to draw: ${stack}${componentStack ? `\n${componentStack.trim()}` : ""}`;
}
