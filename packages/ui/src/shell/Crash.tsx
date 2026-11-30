/** What is drawn when drawing fails. React takes down everything under a component that throws while it draws,
 * so without a guard one bad value leaves an empty window. Two guards catch it instead:
 *
 * - around the whole app (main.tsx): the window says it broke, shows the error, and offers to load the app again;
 * - around the open page (App.tsx): only that page says so; the sidebar and Zirma still work, and going to another
 *   page (or another item on it) tries again.
 *
 * The error's message is shown as selectable text, so it can be copied into a bug report; React has already logged
 * the full error and stack to the console.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { Wordmark } from "../brand/Wordmark.tsx";

interface Props {
  children: ReactNode;
  /** The whole window rather than one page. */
  whole?: boolean;
  /** A page guard tries again when this changes (the user went somewhere else). */
  resetKey?: string;
}

interface State { error: Error | null; key?: string }

export class CrashGuard extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[zirma] ${this.props.whole ? "the window" : "a page"} failed to draw`, error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const detail = error.message || error.name;
    const reload = <button type="button" className="set-button" onClick={() => location.reload()}>{t("page.reload")}</button>;
    if (this.props.whole) {
      return (
        <main className="boot crash" role="alert">
          <Wordmark />
          <p className="crash-title">{t("crash.window")}</p>
          <pre className="crash-detail">{detail}</pre>
          {reload}
        </main>
      );
    }
    return (
      <div className="empty crash" role="alert">
        <p className="empty-title">{t("crash.page")}</p>
        <p className="quiet">{t("crash.pageHint")}</p>
        <pre className="crash-detail">{detail}</pre>
        {reload}
      </div>
    );
  }
}
