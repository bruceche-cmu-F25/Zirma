/** What is drawn when drawing fails. React takes down everything under a component that throws while it draws,
 * so without a guard one bad value leaves an empty window. Guards catch it instead, each around one part:
 *
 * - the open page, the sidebar and the conversation in Zirma's panel (App.tsx, ZirmaPanel.tsx): only that part says
 *   it broke; the rest of the window still works, and going somewhere else (another page, another conversation)
 *   tries again;
 * - the whole app (main.tsx), for what is left (the top bar, the dock, search): the window says it broke and offers
 *   to load the app again.
 *
 * The error's message is shown as selectable text, so it can be copied into a bug report. The full stack and the
 * components it went through are logged as one line starting `[zirma]`, which the Mac app copies into its log
 * (packages/desktop/src/main.ts), so a crash can still be read after the window was loaded again.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { t, type Key } from "../i18n/index.ts";
import { Wordmark } from "../brand/Wordmark.tsx";
import { crashLine } from "./crashLine.ts";

/** Which part a guard is around, for what it says when that part breaks. */
export type CrashPart = "page" | "side" | "panel";

const SAYS: Record<CrashPart, { title: Key; hint: Key }> = {
  page: { title: "crash.page", hint: "crash.pageHint" },
  side: { title: "crash.side", hint: "crash.sideHint" },
  panel: { title: "crash.panel", hint: "crash.panelHint" },
};

interface Props {
  children: ReactNode;
  /** The whole window rather than one part. */
  whole?: boolean;
  /** The part this guard is around; a page when not said. */
  part?: CrashPart;
  /** A part's guard tries again when this changes (the user went somewhere else). */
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
    console.error(crashLine(this.props.whole ? "the window" : `the ${this.props.part ?? "page"}`, error, info.componentStack));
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
    const says = SAYS[this.props.part ?? "page"];
    return (
      <div className="empty crash" role="alert" data-part={this.props.part ?? "page"}>
        <p className="empty-title">{t(says.title)}</p>
        <p className="quiet">{t(says.hint)}</p>
        <pre className="crash-detail">{detail}</pre>
        {reload}
      </div>
    );
  }
}
