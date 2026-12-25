/** What the Mac app's preload exposes. Absent in an ordinary browser. */
export interface DesktopBridge {
  /** The name this window is handed notices under. */
  deviceId: string;
  onFocusRun(listener: (runId: string) => void): () => void;
  onFocusComposer(listener: () => void): () => void;
  /** Main window: the app's File → Print (⌘P). Absent in older app builds. */
  onPrint?(listener: () => void): () => void;
  /** Main window: whether it is shown and focused, as the app sees it. */
  onAttention(listener: (attending: boolean) => void): () => void;
  /** Main window: whether it is full screen (no window buttons then). Absent in older app builds. */
  onFullScreen?(listener: (full: boolean) => void): () => void;
  /** Main window: the system's folder picker; the chosen folder's path, or null. Absent in older app builds. */
  pickFolder?(): Promise<string | null>;
  /** Main window: the browser panes, real browsers the app lays over rectangles of the page, each named by an id.
   * Absent in older app builds and outside the Mac app. A page takes one with `browserPane` below. */
  browser?: {
    show(bounds: Bounds, id: string): void;
    hide(id: string): void;
    go(url: string, id: string): void;
    back(id: string): void;
    forward(id: string): void;
    reload(id: string): void;
    onState(listener: (state: BrowserPaneState) => void): () => void;
    /** From here on absent in an app from before there were several panes: it has one, whatever id it is given. */
    close?(id: string): void;
    picture?(id: string): Promise<string | null>;
    onPress?(listener: (id: string) => void): () => void;
    /** The names of the sites that may have the user signed in, in the panes. */
    sites?(): Promise<string[]>;
    /** Signs out of one of them, or (null) of every one. */
    signOut?(site: string | null): Promise<void>;
  };
}
/** In the page's own pixels. */
export interface Bounds { x: number; y: number; width: number; height: number }
export interface BrowserPaneState {
  /** Which pane; not said by an app with only one. */
  id?: string;
  /** It is on screen. */
  open: boolean;
  url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error?: string;
}

/** One browser pane of the app: a web page with its own history, scroll and forms. */
export interface BrowserPane {
  /** Where the pane goes; called again whenever that place moves or changes size. */
  show(bounds: Bounds): void;
  /** Off the screen, its page kept as it is. The app keeps a few pages loaded; one it closed to make room opens again
   * where it was when it is shown. */
  hide(): void;
  go(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  /** What it shows is not needed any more: its page is closed and forgotten. */
  close(): void;
  /** What it looks like now, as an image's data: address; null when there is none, or the app is an older one. */
  picture(): Promise<string | null>;
  onState(listener: (state: BrowserPaneState) => void): () => void;
  /** The user pressed in it: the page around it sees no press there itself. */
  onPress(listener: () => void): () => void;
}

declare global {
  interface Window { alfredDesktop?: DesktopBridge }
}

export const desktop: DesktopBridge | undefined = window.alfredDesktop;

const panes = new Map<string, BrowserPane>();

/** The app's browser pane of this id: made when it is first shown or sent somewhere, the same one from then on. The
 * id is the page's own to give, one for each web page it keeps open (dev-terminal-browser.md §5.1). Undefined where
 * there are no panes. */
export function browserPane(id: string): BrowserPane | undefined {
  const app = desktop?.browser;
  if (!app) return undefined;
  let pane = panes.get(id);
  if (!pane) {
    pane = {
      show: (bounds) => app.show(bounds, id), hide: () => app.hide(id), go: (url) => app.go(url, id),
      back: () => app.back(id), forward: () => app.forward(id), reload: () => app.reload(id),
      close: () => { panes.delete(id); app.close?.(id); },
      picture: () => app.picture?.(id) ?? Promise.resolve(null),
      onState: (listener) => app.onState((state) => { if (state.id === undefined || state.id === id) listener(state); }),
      onPress: (listener) => app.onPress?.((pressed) => { if (pressed === id) listener(); }) ?? (() => {}),
    };
    panes.set(id, pane);
  }
  return pane;
}
