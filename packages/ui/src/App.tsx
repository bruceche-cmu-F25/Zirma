import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Notice, StateResponse } from "@zirma/protocol";
import { useClient } from "./client.tsx";
import { desktop } from "./desktop.ts";
import { resumePush } from "./notices/push.ts";
import { refreshMemory } from "./conversation/memory.ts";
import { ZirmaPanel } from "./shell/ZirmaPanel.tsx";
import { PutInContext } from "./shell/putIn.ts";
import { Welcome } from "./shell/Welcome.tsx";
import { FirstRun } from "./shell/FirstRun.tsx";
import { TellLine, useTell } from "./shell/Tell.tsx";
import { KeepLinkContext } from "./shell/keepLink.ts";
import { OpenChatContext } from "./markdown/ChatLink.tsx";
import { findLinks } from "./pages/link/find.ts";
import { useKeepLinks } from "./pages/link/keep.ts";
import { linkItems } from "./pages/link/model.tsx";
import { QuickLink } from "./pages/link/QuickLink.tsx";
import { QuickNote } from "./pages/note/QuickNote.tsx";
import { NoteDraft } from "./pages/note/quickNote.ts";
import { BringLinksContext } from "./shell/bringLinks.ts";
import { useBringLinksPort } from "./pages/note/bringLinks.tsx";
import { AskBar } from "./shell/AskBar.tsx";
import { DoorContext, type DoorPort } from "./shell/Door.tsx";
import type { FindCommand, FindSources } from "./shell/find.ts";
import { Dock } from "./shell/Dock.tsx";
import { Says } from "./shell/Says.tsx";
import { inboxTarget, reminderPage } from "@zirma/words/notice";
import type { Outcome } from "./speech/useSpeech.ts";
import { Icon } from "./shell/icons.tsx";
import { ArchivedConversations } from "./views/chats/ArchivedConversations.tsx";
import { DevAccessApproval } from "./views/dev/DevAccessApproval.tsx";
import { ArchiveNotice } from "./shell/ArchiveNotice.tsx";
import { Nav, SettingsRow } from "./shell/Nav.tsx";
import { MOD } from "./shell/platform.ts";
import { Topbar } from "./shell/Topbar.tsx";
import { dockOrder, moduleOf, pageView } from "./shell/pages.tsx";
import { pageBeside, useEdgeSwipe } from "./swipe.ts";
import { useDockShortcut } from "./prefs.ts";
import { automationTitle } from "./shell/automationText.ts";
import { Palette } from "./shell/Palette.tsx";
import { Pair } from "./access/Pair.tsx";
import { assistantNameFor, detectLocale, getLocale, nextLocale, setAssistant, setLocale, t, useLocale, type Locale } from "./i18n/index.ts";
import { getScheme, setAppearance } from "./scheme.ts";
import { failureWhy } from "./failure.ts";
import { useZirma, type Zirma } from "./useZirma.ts";
import { WindowAttention } from "./conversation/ConversationReply.tsx";
import { HandOffContext } from "./conversation/HandOff.tsx";
import { CrashGuard } from "./shell/Crash.tsx";
import { coverPages, snapshotOf } from "./modules.ts";
import { useKeepVoiceSettings } from "./speech/voice.ts";
import { Wordmark } from "./brand/Wordmark.tsx";
import { TalkFieldsContext } from "./workspace/talkFields.ts";
import { PagePickContext } from "./shell/pagePick.ts";
import { useArrangement, useFrame } from "./workspace/useArrangement.ts";
import { useAttention } from "./workspace/useAttention.ts";
import { useConversations } from "./workspace/useConversations.ts";
import { useFigure } from "./workspace/useFigure.ts";
import { noticeSaid, noticeStayMs, useNotices } from "./workspace/useNotices.ts";
import { useOpening } from "./workspace/useOpening.ts";
import { usePages } from "./workspace/usePages.ts";
import { usePanelMotion } from "./workspace/usePanelMotion.ts";
import { useSheetFromDock } from "./workspace/useSheetFromDock.ts";
import { useSheetLeaving } from "./workspace/useSheetLeaving.ts";
import { useShortcuts } from "./workspace/useShortcuts.ts";
import { useTalk } from "./workspace/useTalk.ts";
import { quietly } from "./failure.ts";
import { useHeldEdits } from "./pages/note/useHeldEdits.ts";

if (desktop) document.documentElement.classList.add("desktop");
desktop?.onFullScreen?.((full) => document.documentElement.classList.toggle("full-screen", full));
// The Mac app's File → Print (⌘P): the page prints what it shows; a note, the note alone (pages/note/print.ts).
desktop?.onPrint?.(() => window.print());
// An iPhone or iPad zooms the page in when a field whose text is under 16px takes focus, and leaves it zoomed: the
// page is then wider than the screen. A top scale of 1 stops that there, and pinching still zooms. (Only there:
// on Android the same line would take pinching away.)
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
  document.querySelector('meta[name="viewport"]')?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover");
}

export function App() {
  const api = useClient();
  const attending = useAttention();
  const zirma = useZirma();
  const { state, error, unpaired } = zirma;
  useLocale(); // re-render in the new language when it changes
  useKeepVoiceSettings(state?.settings?.voice);
  // A phone that had notifications on gets its subscription back if the home node lost it.
  const connected = !!state;
  useEffect(() => { if (connected && !desktop) quietly(resumePush(api), "housekeeping"); }, [connected]);

  // What the assistant is called (Zirma, or the user's own name for it): every sentence it says uses it.
  setAssistant(assistantNameFor(state?.settings));
  // The language is the user's, on the home node: follow it; if no device has set it yet, set it from this one's.
  const savedLocale = state?.settings?.locale;
  const askedLocale = useRef(false);
  useEffect(() => {
    if (!state) return;
    if (savedLocale) setLocale(savedLocale);
    else if (!askedLocale.current) { askedLocale.current = true; quietly(api.settings({ locale: detectLocale() }), "housekeeping"); }
  }, [state, savedLocale]);
  // Another device that is not paired (or was revoked): pair first; a reload then starts with its token.
  if (unpaired) return <Pair onPaired={() => location.reload()} />;
  if (!state) {
    return (
      <main className="boot">
        <Wordmark />
        <p className="quiet">{error ? t("boot.error", { error: failureWhy(error) }) : t("boot.connecting")}</p>
      </main>
    );
  }

  return <WindowAttention.Provider value={attending}><Workspace state={state} zirma={zirma} /></WindowAttention.Provider>;
}

/** The workspace: sidebar, one page at a time, and Zirma beside it. What each part of it does is a hook of its own
 * (workspace/); here they are put together and drawn. */
function Workspace({ state, zirma }: { state: StateResponse; zirma: Zirma }) {
  const api = useClient();
  const tell = useTell();
  const { connection, fresh, onEvent, refresh } = zirma;
  const arrangement = useArrangement();
  const { phone, sheet, setSheet, asking, setAsking, cursor, settle, showZirma } = arrangement;
  const pages = usePages(state, arrangement.revealPage);
  const { route, current, goPage, goTo, showItem } = pages;
  const selected = route.selected;
  const frame = useFrame(arrangement, current);
  const { bare, solo, panelMode, navMode, navVisible, pageSide, toggleNav } = frame;
  const panelMotion = usePanelMotion(panelMode, current?.key);
  const workspace = useSheetFromDock(phone, panelMotion.moving);
  /** On a phone, Zirma's sheet is growing out of the dock: the dock is still under it. */
  const covering = sheet === "zirma" && panelMotion.moving === "in";
  // On a phone the sidebar is a sheet that slides in and back out: while it goes it is still drawn.
  const navLeaving = useSheetLeaving(phone && sheet === "nav");
  const navDrawn = navVisible || navLeaving;
  const chats = useConversations({ state, pages, arrangement, refresh, onEvent });
  const { openRun, highlight } = chats;
  // The page a question is asked from, unless Zirma spans the window and the page is out of sight.
  const view = pageView(current, state, route.item);
  const talk = useTalk({ state, route, view, pageKey: current?.key, arrangement, frame, openTurn: chats.openConversation });
  const opening = useOpening({ state, go: route.go, arrangement });
  const { name, firstRun, greet } = opening;
  const { figure, setSpeaking } = useFigure(state, selected, talk.quick.state);
  const [palette, setPalette] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  /** The card something is kept on from any page (the top bar's ···, ⌘K), and a note's words put away unsaved. */
  // A new object each time a card is opened: one answered late, after it was put away, closes itself and no other.
  const [keeping, setKeeping] = useState<{ what: "note" | "link" } | null>(null);
  const closeKeeping = () => setKeeping((open) => (open === keeping ? null : open));
  const [noteDraft] = useState(() => new NoteDraft());

  // Words of a notes page not saved when it closed are saved later, from wherever the user is: the bottom line says so.
  useHeldEdits(tell, (id) => goTo("note.list", id));
  // A fact taken back, put back or answered, here or on another device: the lines about it under replies follow.
  useEffect(() => onEvent((event) => { if (event.kind.startsWith("note.")) refreshMemory(api); }), [onEvent]);
  // The Mac app: a notification was clicked, or the hotkey brought the window up.
  useEffect(() => desktop?.onFocusRun((runId) => openRun(runId)), [openRun]);

  const onPresented = useCallback((notice: Notice) => {
    const runId = String(notice.payload.runId ?? "");
    if (runId) highlight(runId);
  }, [highlight]);
  const { shown, remove: unshow, acknowledge, told } = useNotices(state.notices, onPresented, !firstRun && !greet, !!current?.says);
  /** What Zirma said about a notice was opened, closed, or left until its time ran out. */
  const onSaid = (notice: Notice, outcome: Outcome) => {
    if (outcome === "timeout") return; // left in 通知, not acknowledged
    const reminded = reminderPage(notice);
    if (reminded) {
      // Said is told: a reminder is gone once it has been seen, and opening it shows what it is about.
      acknowledge(notice);
      if (outcome === "open") goTo(reminded.page, reminded.item);
      return;
    }
    const item = inboxTarget(notice);
    if (item) {
      if (outcome === "open") showItem(item);
      return; // The item closes when the user handles it (in its card on Today).
    }
    acknowledge(notice);
    if (outcome === "open" && notice.payload.runId) openRun(String(notice.payload.runId), String(notice.payload.conversationId ?? "") || undefined);
  };

  const togglePalette = useCallback(() => setPalette((open) => !open), []);
  const focusTalk = talk.focus;
  // Talking is the ask bar's: the palette gets out of its way.
  const talkFromKeys = useCallback(() => { setPalette(false); focusTalk(true); }, [focusTalk]);
  useShortcuts({ off: firstRun, pages: pages.all, togglePalette, talk: talkFromKeys, toggleZirma: arrangement.toggleZirma, toggleNav, goPage });

  /** To the language named, or (a quick switch) to the next one. */
  const switchLanguage = useCallback((to?: Locale) => {
    const next: Locale = to ?? nextLocale(getLocale());
    setLocale(next);
    api.settings({ locale: next }).catch((error: unknown) => tell.failed(error, { retry: () => switchLanguage(next) }));
  }, [tell]);
  // A run opened a module's view: show that page.
  const onView = useCallback((module: string, view: string) => goPage(`${module}.${view}`), [goPage]);
  const showProposal = useCallback((id: string) => showItem(`p:${id}`), [showItem]);
  const pageTitle = (key: string) => pages.all.find((page) => page.key === key)?.title;
  const automationOf = (id: string) => { const found = state.automations?.find((automation) => automation.id === id); return found ? automationTitle(found) : undefined; };
  const accessRequest = state.devAccessRequests?.[0];

  const notesHere = snapshotOf(state, "note"), linksHere = snapshotOf(state, "link");
  /** What the top bar's ··· and ⌘K can start from any page. */
  const newThings: FindCommand[] = [
    { id: "new", label: t("cmd.new"), icon: "plus", run: () => chats.openInChats(null) },
    ...(notesHere && !notesHere.library.error ? [{ id: "note", label: t("quick.note"), icon: "write" as const, run: () => setKeeping({ what: "note" }) }] : []),
    ...(linksHere ? [{ id: "link", label: t("quick.link"), icon: "link" as const, run: () => setKeeping({ what: "link" }) }] : []),
  ];
  /** What searching can run besides going to a page or a conversation: in the ask bar, and in ⌘K's palette. */
  const commands: FindCommand[] = [
    ...newThings,
    { id: "zirma", label: t(panelMode === "closed" ? "cmd.openZirma" : "cmd.closeZirma"), icon: "panel", hint: `${MOD}.`, run: arrangement.toggleZirma },
    ...(phone ? [] : [{ id: "nav", label: t(navMode === "full" ? "cmd.foldNav" : "cmd.unfoldNav"), icon: "rail" as const, hint: `${MOD}\\`, run: toggleNav }]),
    { id: "language", label: t("cmd.language"), icon: "chat", run: () => switchLanguage() },
    getScheme() === "dark"
      ? { id: "scheme", label: t("scheme.to.light"), icon: "sun" as const, run: () => setAppearance("light") }
      : { id: "scheme", label: t("scheme.to.dark"), icon: "moon" as const, run: () => setAppearance("dark") },
  ];
  const openLink = (url: string) => { window.open(url, "_blank", "noopener,noreferrer"); };
  const find: FindSources = {
    pages: pages.all, commands, conversations: state.conversations, onPage: goPage, onSelect: chats.openInChats,
    links: linksHere,
    onFolder: (id) => goTo("link.list", id),
    onPlace: openLink,
  };
  // Under the Notes page the bar finds its pages first (everywhere else ⌘K finds them).
  // A goal's workbench is a page of the notes that is not listed among them (modules.ts `coverPages`).
  const covers = coverPages(state);
  const notePages = current && moduleOf(current) === "note" ? snapshotOf(state, "note")?.pages.filter((page) => !covers.has(page.id)) : undefined;
  const barFind: FindSources = notePages ? { ...find, notes: { pages: notePages, onOpen: (id) => goTo("note.list", id) } } : find;

  // On a phone, a swipe in from the screen's edge goes to the page beside this one in the dock (swipe.ts). Not while
  // something is laid over the page.
  const dockShortcut = useDockShortcut();
  const dockKeys = dockOrder(pages.listed, dockShortcut).map((page) => page.key);
  const sidebarKeys = pages.listed.map((page) => page.key);
  // Opening a page this way, or from the dock or the sheet, turns the dock's tabs into the ask bar (Dock.tsx).
  const openPage = (key: string) => { goPage(key); settle(); };
  const edge = useEdgeSwipe(phone && !sheet && !palette && !showArchive && !firstRun && !greet,
    // Nor while the ask bar is written in, or has something up over the page.
    (side) => current && !document.querySelector(".ask:focus-within, .ask-over") ? pageBeside(dockKeys, sidebarKeys, current.key, side) : null, openPage);
  const edgeTo = edge && pages.all.find((page) => page.key === edge.to);

  // A page's own steps (a goal's desk: what its middle showed before) come before the pages before it (PageBar.steps).
  const steps = frame.steps;
  const pageHistory = (
    <div className="page-history" role="group" aria-label={t("nav.history")}>
      <button type="button" className="icon-btn" disabled={!steps?.back && !route.canGoBack} onClick={steps?.back ?? route.goBack}
        aria-label={t("nav.previousPage")} title={t("nav.previousPage")}><Icon name="back" /></button>
      <button type="button" className="icon-btn" disabled={!steps?.forward && !route.canGoForward} onClick={steps?.forward ?? route.goForward}
        aria-label={t("nav.nextPage")} title={t("nav.nextPage")}><Icon name="forward" /></button>
    </div>
  );
  /** Back from the ask bar to the dock's tabs. */
  const showTabs = () => { setAsking(false); talk.setAbout(null); };
  // The words in the ask bar not sent yet, while the bar is drawn anew: on a phone the tabs take its place on the way to
  // another page, and on a goal it goes from under the overview to the foot of a page.
  const askDraft = useRef("");
  const askBar = (dock: boolean) => (
    <AskBar dock={dock || undefined} cursor={cursor} kept={askDraft} state={state} selected={selected} figure={figure} suggestions={view?.suggestions ?? []} find={barFind} page={current?.key} about={talk.about} onAbout={talk.setAbout} door={talk.door} onDoor={talk.setDoor} shown={talk.shown} holding={talk.holding}
      onAsk={talk.ask} onOpen={dock ? () => setSheet("zirma") : showZirma} onProposal={showProposal} onEvent={onEvent}
      onBack={dock ? showTabs : undefined} hint={(dock && !talk.place?.take ? undefined : talk.place?.hint) ?? view?.hint} extra={dock ? undefined : talk.place?.extra} take={talk.place?.take} />
  );
  // A page may want the bar in a place of its own (PageLine.placeAsk; the foot of the sheet in use on a goal's desk). It
  // is drawn into one element that moves from place to place, so going from one sheet to another keeps what was being
  // written, and the cursor.
  // 「收进链接」 on a note's web card and after an address in a reply (shell/keepLink.ts), while there are saved links.
  const keepLinks = useKeepLinks(snapshotOf(state, "link"));
  // 「从链接里选」 in the inputs' + (shell/bringLinks.ts), while there is Links; its card drawn over the page.
  const bringLinks = useBringLinksPort(snapshotOf(state, "link"));
  // While Zirma's panel is open its input has the page's door (one-line.md 7.3).
  const { door, setDoor } = talk;
  const take = talk.place?.take;
  const doorPort = useMemo<DoorPort>(() => ({ door, close: () => setDoor(null), take }), [door, setDoor, take]);
  const [askHost] = useState(() => Object.assign(document.createElement("div"), { className: "ask-host" }));
  const askSlot = talk.place?.slot ?? null;
  const hadCursor = useRef(false);
  // The bar is drawn into the host only once the host is in the page, so it measures its field there; moved from one
  // place to another, it stays drawn (its words kept) and keeps the cursor it had.
  const [hosted, setHosted] = useState(false);
  useLayoutEffect(() => {
    if (!askSlot) { setHosted(false); return; }
    askSlot.appendChild(askHost);
    setHosted(true);
    if (hadCursor.current) askHost.querySelector("textarea")?.focus();
    return () => { hadCursor.current = askHost.contains(document.activeElement); askHost.remove(); };
  }, [askSlot, askHost]);

  return (
    <HandOffContext.Provider value={chats.openHandOff}>
    <OpenChatContext.Provider value={chats.openLinked}>
    <KeepLinkContext.Provider value={keepLinks}>
    <BringLinksContext.Provider value={bringLinks.port}>
    <TalkFieldsContext.Provider value={talk.fields}>
    <PagePickContext.Provider value={talk.pick}>
      <div className="workspace" ref={workspace} inert={firstRun || greet || undefined} data-nav={phone ? undefined : navMode} data-zirma={panelMode} data-moving={panelMotion.moving ?? undefined} data-phone={phone || undefined}
        data-sheet={sheet ?? undefined} style={{ "--nav-px": `${frame.size.nav}px`, "--alf-px": `${frame.size.alf}px` } as CSSProperties}
        onTransitionEnd={panelMotion.onTransitionEnd}>
        {greet && <Welcome name={name!} onDone={opening.endGreeting} />}
        {firstRun && <FirstRun state={state} name={name} saveName={opening.saveName} place={{ phone, show: opening.showStop }} onDone={opening.endFirstRun} />}
        {!phone && <Topbar pageHistory={pageHistory} navOpen={navMode === "full"} onNav={toggleNav} mode={pages.mode} modes={pages.modes} onMode={pages.modes.length > 1 ? pages.switchMode : undefined}
          heading={current ? { title: current.title, icon: current.icon, k: current.k, summary: bare ? undefined : current.topline?.(state) ?? current.summary?.(state.modules[moduleOf(current)], state, route.item) } : undefined}
          more={{ onSearch: togglePalette, fresh: newThings, onSettings: navMode === "full" ? undefined : () => goPage("core.settings") }}
          zirma={{ open: panelMode === "open", toggle: solo ? undefined : arrangement.toggleZirma }} own={frame.setBarHost} held={frame.held} />}
        <div className="sidebar" data-visible={navDrawn || undefined} data-leaving={navLeaving || undefined} inert={navLeaving || undefined}>
          {navDrawn && (
            <div className="side-views" data-swap={pageSide || undefined}>
              <div className="side-view side-nav" inert={pageSide || undefined}>
                <CrashGuard part="side" resetKey={current?.key ?? ""}><Nav state={state} pages={pages.listed} page={current?.key ?? ""} mode={phone ? "all" : pages.mode} session={bare ? route.session : null}
                  onSession={chats.openSession} onNewProjectSession={(projectId) => chats.openSession(null, projectId)} connection={connection} onArchive={chats.archive} onShowArchive={() => setShowArchive(true)}
                  onPage={(key) => { if (key === current?.key) frame.setNavPeek(false); openPage(key); }} onClose={phone ? () => setSheet(null) : undefined} onLanguage={switchLanguage} /></CrashGuard>
              </div>
              {!phone && (
                <div className="side-view side-page" inert={!pageSide || undefined} data-k={current?.k}>
                  {/* A workspace of one page (Goals) has no list behind its column to go back to. */}
                  {current?.side && current.group !== "goals" && <button type="button" className="side-back" onClick={() => frame.setNavPeek(true)} title={t("nav.back")}><Icon name="back" /><span>{current.title}</span></button>}
                  <div className="side-host" ref={frame.setSideHost} />
                </div>
              )}
            </div>
          )}
          {chats.archived && <ArchiveNotice key={chats.archived.conversation.id + chats.archived.conversation.archivedAt} conversation={chats.archived.conversation}
            onDismiss={chats.dismissArchive} onUndo={async () => {
              const { conversation, reopen } = chats.archived!;
              await chats.restore(conversation);
              if (reopen?.() && phone) setSheet((open) => open === "nav" ? (conversation.projectId ? null : "zirma") : open);
            }} />}
          {!phone && navDrawn && <SettingsRow page={current?.key ?? ""} connection={connection} onPage={goPage} />}
        </div>
        {phone && navDrawn && <div className="scrim" data-leaving={navLeaving || undefined} onClick={() => setSheet(null)} />}
        {showArchive && <ArchivedConversations projects={state.projects ?? []} onClose={() => setShowArchive(false)}
          onRestore={chats.restore} />}

        {/* A page holding the top bar in a colour stands in that colour (PageProps.bar). */}
        <main className="page" data-k={current?.k} data-held={frame.held ? "" : undefined} data-page={current?.key} data-bare={bare || undefined}>
          {current ? (
            <>
              {/* The top bar carries the page's name and facts; a phone has no top bar, so there the page says them. */}
              {phone && (
                <header className="page-head">
                  {/* The page's own buttons, if it has any (PageProps.head): before its name, and after the arrows. */}
                  <div className="page-head-start" ref={frame.setHeadStart} />
                  <div className="page-heading">
                    <h1><Icon name={current.icon} />{current.title}</h1>
                    {!bare && (current.topline || current.summary) && <p className="page-sub">{current.topline?.(state) ?? current.summary?.(state.modules[moduleOf(current)], state, route.item)}</p>}
                  </div>
                  {pageHistory}
                  <div className="page-head-end" ref={frame.setHeadEnd} />
                </header>
              )}
              <div className="page-body"><CrashGuard resetKey={`${current.key}:${route.item ?? ""}`}>{current.render({
                snapshot: state.modules[moduleOf(current)], fresh, areas: state.areas ?? [], state, name, saveName: opening.saveName,
                focus: route.item, onFocused: pages.onFocused, openConversation: chats.openConversation, line: talk.line, refresh, told,
                // The column stays the page's while the user looks at the pages list: it only slides out of view.
                go: goTo, item: route.item, onItem: pages.clearItem, side: frame.sideHost, head: frame.headSlots, bar: frame.bar,
                dev: { session: route.session, newSession: chats.newSession, onSession: chats.openSession, refresh, highlighted: chats.highlighted, onEvent, pageTitle, automationTitle: automationOf },
                chat: { selected, onSelect: chats.openHere, arriving: chats.arriving, onArrived: chats.arrived, onShowArchive: () => setShowArchive(true), onArchive: chats.archive, highlighted: chats.highlighted, pageTitle, automationTitle: automationOf, onEvent, onView },
              })}</CrashGuard></div>
              {/* Under the page: the page's own controls are at its top, Zirma and search at its foot; a request that
                  did not work is said just above the bar. */}
              <TellLine />
              {frame.barHere && (askSlot && hosted ? createPortal(askBar(false), askHost) : askBar(false))}
            </>
          ) : (
            <div className="empty"><p className="empty-title">{t("page.none")}</p><p className="quiet">{t("page.noneHint")}</p></div>
          )}
        </main>

        {/* What the phone's sheet is seen by while it grows out of the dock and goes back: its edge and shadow. */}
        {phone && panelMotion.moving && <div className="zirma-edge" aria-hidden="true" />}
        {panelMotion.drawn && (
          <PutInContext.Provider value={talk.putIn}>
          <DoorContext.Provider value={doorPort}>
            <ZirmaPanel selected={selected} title={state.conversations.find((one) => one.id === selected)?.title} figure={figure} phone={phone} leaving={panelMode === "closed"}
              highlighted={chats.highlighted} view={view} pageTitle={pageTitle} automationTitle={automationOf} onEvent={onEvent} onView={onView} onStarted={chats.openHere}
              onOpenChats={() => chats.openInChats(selected)} onClose={arrangement.closeZirma}
              talks={talk.talks} />
          </DoorContext.Provider>
          </PutInContext.Provider>
        )}
        {accessRequest && (
          <aside className="dev-access-notice" aria-label={t("devices.dev")} aria-live="polite">
            <DevAccessApproval key={accessRequest.id} device={accessRequest} onDecision={refresh} />
          </aside>
        )}

        {!phone && (
          <>
            {navMode === "full" && <div className="resizer resizer-nav" onPointerDown={frame.navDrag} onDoubleClick={toggleNav} title={t("resize.nav")} />}
            {panelMode === "open" && <div className="resizer resizer-alf" onPointerDown={frame.panelDrag} onDoubleClick={frame.resetPanelWidth} title={t("resize.alf")} />}
          </>
        )}

        {phone && (sheet !== "zirma" || covering) && (
          <Dock covered={covering} state={state} pages={pages.listed} page={current?.key ?? ""} figure={figure} onPage={openPage} onTabs={showTabs} talk={talk.quick}
            onZirma={() => (asking || solo ? setSheet("zirma") : setAsking(true))} onMenu={() => setSheet("nav")}
            ask={asking && !solo ? askBar(true) : undefined} />
        )}

        {edge && edgeTo && (
          <div className="edge-pull" data-side={edge.side} data-k={edgeTo.k} data-armed={edge.pull >= 1 || undefined} aria-hidden="true"
            style={{ "--pull": edge.pull.toFixed(3) } as CSSProperties}><Icon name={edgeTo.icon} /></div>
        )}

        {palette && (
          <Palette find={find} onAsk={talk.askAnywhere} onClose={() => setPalette(false)} content={{
            todo: snapshotOf(state, "todo"),
            calendar: snapshotOf(state, "calendar"),
            mail: snapshotOf(state, "mail"),
            links: linksHere && ((words, listed) => findLinks(words, { items: linkItems(linksHere.places, linksHere.clips), topics: linksHere.topics }, state.areas ?? [], listed,
              { onLink: openLink, onCategory: (id) => goTo("link.list", id) })),
            notes: !!snapshotOf(state, "note"),
            covers,
            onFound: chats.openFound,
            onOpen: goTo,
          }} />
        )}

        {!firstRun && <Says<Notice> items={shown} id={(notice) => notice.id} lines={(notice) => noticeSaid(notice, name)} stayMs={noticeStayMs}
          remove={unshow} onMood={setSpeaking} done={onSaid} />}
        {bringLinks.card}
        {keeping?.what === "note" && <QuickNote draft={noteDraft} onOpen={(id) => goTo("note.list", id)} onClose={closeKeeping} />}
        {keeping?.what === "link" && <QuickLink autoFile={!!linksHere?.autoFile?.enabled} onClose={closeKeeping} />}
      </div>
    </PagePickContext.Provider>
    </TalkFieldsContext.Provider>
    </BringLinksContext.Provider>
    </KeepLinkContext.Provider>
    </OpenChatContext.Provider>
    </HandOffContext.Provider>
  );
}
