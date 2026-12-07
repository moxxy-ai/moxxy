import { ProviderMigrationToast } from './onboarding/ProviderMigrationToast';
import { useProviderMigrationNotice } from './onboarding/useProviderMigrationNotice';
import { useCallback, useEffect, useState } from 'react';
import type { DesktopPrefs } from '@moxxy/desktop-ipc-contract';
import { MoxxyMark } from '@/components/MoxxyMark';
import {
  ConnectionBridge,
  useActiveAsk,
  useActiveWorkspaceId,
  useConnection,
  ChatStoreBridge,
  chatStore,
  usePrefs,
  useSessionInfoBridge,
  useComposerChatViewRequest,
  useDesks,
} from '@moxxy/client-core';
import { AskSheet } from './chat/AskSheet';
import { WorkflowApprovals } from './workflows/WorkflowApprovals';
import { useAskSurfaceClaimed } from '@/lib/askSurface';
import { useTheme } from '@/lib/useTheme';
import { useHotkeyDispatcher, ShortcutsSheet } from './hotkeys';
import { useAppHotkeys } from './hotkeys/useAppHotkeys';
import { ConnectionScreen, type UpdateCliResult } from './connection/ConnectionScreen';
import { Onboarding } from './onboarding/Onboarding';
import { ChatSurface } from './chat/ChatSurface';
import { WorkspaceSidebar } from './shell/WorkspaceSidebar';
import { ShellNavProvider } from './shell/navigation/ShellNav';
import { useShellNavigation } from './shell/navigation/useShellNavigation';
import { ShellPalette } from './shell/navigation/ShellPalette';
import { useSections } from './shell/navigation/useSections';
import type { SectionTarget } from './shell/navigation/places';
import { WindowWorkbench } from './shell/WindowWorkbench';
import { useWorkbench } from './shell/useWorkbench';
import { showsRuns } from './shell/views';
import { SettingsPanel } from './settings/SettingsPanel';
import { AutomationsPanel } from './automations/AutomationsPanel';
import { AutomationsIndex } from './automations/AutomationsIndex';
import { ChannelsIndex, ChannelsSurface } from './channels/ChannelsSurface';
import { SettingsIndex } from './settings/SettingsPanel';
import { AppsPanel } from './apps/AppsPanel';
import { UpdateBanner } from './shell/UpdateBanner';
import { UpdateFlow } from './update/UpdateFlow';
import { runnerState } from './update/update-screen-model';
import { StartupSplash } from './connection/StartupSplash';
import { api, toErrorMessage } from '@moxxy/client-core';
import {
  resolveActiveSessionShell,
  shouldShowBlockingConnectionScreen,
  shouldShowProviderRecovery,
  isProviderRecoveryDismissed,
  type LastConnectedSession,
  describeConnectionPhase,
} from './app-readiness';
import { useSessionInfoReady } from './app-session-readiness';
import { useAttention } from './attention/useAttention';
import { Toasts } from './notices/ToastStack';
import { useAppNotices } from './notices/useAppNotices';
import { useSessionNameModal, closeSessionNameModal } from './shell/workspace-sidebar/sessionNameModalStore';
import { NameSessionModal } from './shell/workspace-sidebar/NameSessionModal';

/**
 * Top-level shell. Runner startup is non-blocking: persisted desks/history can
 * render while the selected supervisor connects. Full-pane gates are reserved
 * for onboarding and terminal recovery.
 *
 *   1. CLI / provider onboarding takes the whole pane while either
 *      condition is unmet.
 *   2. A terminal first-connect failure owns the pane.
 *   3. Otherwise the shell renders: sidebar | conversation | workbench.
 *      Every other place is reached from the sidebar's account row or the
 *      command palette (see `shell/navigation`).
 */
export function App(): JSX.Element {
  // What decides whether the first-run sign-in is behind the person lives
  // here, above the gates, because the installer screen needs it too and must
  // stay mounted in one place while the gates below swap.
  const { prefs, loading: prefsLoading } = usePrefs();
  // Local flag that flips the moment the user clicks "Open my
  // workspaces" in the FirstRunWizard, so we don't re-render the
  // wizard while waiting for prefs.read to round-trip.
  const [justFinishedOnboarding, setJustFinishedOnboarding] = useState(false);
  const finishOnboarding = useCallback(() => setJustFinishedOnboarding(true), []);
  const { snapshot } = useConnection(useActiveWorkspaceId());
  return (
    <>
      <AppWindow
        prefs={prefs}
        prefsLoading={prefsLoading}
        justFinishedOnboarding={justFinishedOnboarding}
        onFinishedOnboarding={finishOnboarding}
      />
      {/* The installer screen: over whichever gate is showing while Moxxy
          updates, and after the restart until what the update left to set up
          is in place. */}
      <UpdateFlow
        runner={runnerState(snapshot?.phase)}
        onboarded={prefs?.onboardingComplete === true || justFinishedOnboarding}
      />
    </>
  );
}

interface AppWindowProps {
  readonly prefs: DesktopPrefs | null;
  readonly prefsLoading: boolean;
  readonly justFinishedOnboarding: boolean;
  readonly onFinishedOnboarding: () => void;
}

function AppWindow({ prefs, prefsLoading, justFinishedOnboarding, onFinishedOnboarding }: AppWindowProps): JSX.Element {
  // Theme controller — applies the persisted light/dark/system pref to
  // <html data-theme> and tracks OS scheme changes. Mounted exactly once.
  useTheme();
  // Re-emit the runner's registry-change push (`session.info.changed`) as the
  // SESSION_INFO_REFRESH_EVENT every info-derived view listens for — Settings
  // tabs, mode badge, agent picker — so agent-made changes (provider_add, …)
  // show up live instead of after an app restart. Mounted exactly once.
  useSessionInfoBridge();
  // Prime the authoritative desk overview independently of runner startup. Its
  // shared store also points connectionStore at the persisted active session,
  // letting the shell + disk-backed transcript render before a pool snapshot.
  const desksStore = useDesks();
  const { desks, setActiveSession } = desksStore;
  const activeWorkspaceId = useActiveWorkspaceId();
  const { snapshot, hasEverConnected, retry } = useConnection(activeWorkspaceId);
  const phase = snapshot?.phase;
  const providerMigrationNotice = useProviderMigrationNotice(phase, { toast: false });
  const sessionInfoReady = useSessionInfoReady(activeWorkspaceId, phase);
  const bench = useWorkbench(activeWorkspaceId);
  // Each destination remembers what it was showing, so switching away and back
  // does not silently reset the list to its first entry.
  const sections = useSections();
  const {
    automationsKind,
    setAutomationsKind,
    channelId,
    setChannelId,
    extensionsTab,
    setExtensionsTab,
    settingsTab,
    setSettingsTab,
  } = sections;
  const [lastConnected, setLastConnected] = useState<LastConnectedSession | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const showShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  // A connected runner can exist without an active provider. Recovery still
  // offers the provider picker, but "Skip for now" must let the user reach the
  // shell and configure it later from Settings. Scope the dismissal to one
  // workspace and clear it after that workspace gains a provider.
  const [dismissedProviderRecoveryFor, setDismissedProviderRecoveryFor] = useState<
    string | null
  >(null);
  // Capture the latest `connected` phase (keyed by the active workspace) to keep
  // the shell mounted across the brief `snapshot === undefined` gap a workspace
  // switch can produce. Gate the derive-during-render update on a STABLE SCALAR
  // key (not object identity): an upstream snapshot mirror that returns a fresh
  // connected-phase object every poll would otherwise re-set state and force an
  // extra render each tick — at worst a render loop. The key only changes when
  // the active workspace or the connection's identity actually changes.
  const connectedKey =
    activeWorkspaceId && phase?.phase === 'connected'
      ? `${activeWorkspaceId}|${phase.sessionId}|${phase.activeProvider}|${phase.activeMode}`
      : null;
  const lastConnectedKey =
    lastConnected?.phase.phase === 'connected'
      ? `${lastConnected.workspaceId}|${lastConnected.phase.sessionId}|${lastConnected.phase.activeProvider}|${lastConnected.phase.activeMode}`
      : null;
  if (
    activeWorkspaceId &&
    phase?.phase === 'connected' &&
    connectedKey !== lastConnectedKey
  ) {
    setLastConnected({ workspaceId: activeWorkspaceId, phase });
  }

  // Mirror the active workspace into the chat store so unread state
  // clears as soon as the user switches.
  useEffect(() => {
    chatStore.setActive(activeWorkspaceId);
  }, [activeWorkspaceId]);

  const connectedProvider =
    phase?.phase === 'connected' ? phase.activeProvider : null;
  useEffect(() => {
    if (!activeWorkspaceId || connectedProvider === null) return;
    setDismissedProviderRecoveryFor((current) =>
      current === activeWorkspaceId ? null : current,
    );
  }, [activeWorkspaceId, connectedProvider]);

  // Boot-probe heartbeat: the React tree mounted, so a hot-updated bundle is
  // healthy — tell main to confirm it (no-op on the bundled floor). A SINGLE
  // swallowed invoke here was the prime suspect for "updates but reverts to the
  // old version": if this confirm never lands (e.g. it races IPC registration),
  // the 15s boot-probe poisons a perfectly healthy bundle and relaunches onto
  // the floor. So retry with backoff, and if every attempt fails, report it so
  // the failure is recorded in the boot-log rather than masquerading as a revert.
  useEffect(() => {
    let cancelled = false;
    const delays = [0, 500, 1500, 4000]; // ~6s of attempts, well within the probe's 15s
    void (async () => {
      let lastError = 'unknown';
      for (const delay of delays) {
        if (cancelled) return;
        if (delay) await new Promise((r) => setTimeout(r, delay));
        try {
          await api().invoke('app.appBooted');
          return; // confirmed
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e);
        }
      }
      if (cancelled) return;
      await api()
        .invoke('app.bootHeartbeatFailed', { error: lastError })
        .catch(() => undefined);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // First-run gate. Block on prefs loading so we never flash the
  // main UI before deciding whether onboarding is needed.
  const shell = resolveActiveSessionShell({
    activeWorkspaceId,
    snapshot,
    lastConnected,
    sessionInfoReady,
  });
  const nav = useShellNavigation({
    sessionLoading: shell.sessionLoading,
    onShowShortcuts: showShortcuts,
    onOpenPalette: openPalette,
    onSection: sections.show,
    onPane: bench.setTab,
  });
  const { view, go, open } = nav;
  useAppNotices({
    onOpen: useCallback(
      (target: SectionTarget) => {
        open(target);
        void api().invoke('focus.restoreMain');
      },
      [open],
    ),
  });
  useAttention({
    desks,
    mainChatId: view === 'chat' ? activeWorkspaceId : null,
    activeId: activeWorkspaceId,
    onOpen: useCallback(
      (sessionId: string) => {
        void setActiveSession(sessionId);
        go('chat');
        // Shows and focuses the main window, closing the Mini Chat if it is open.
        void api().invoke('focus.restoreMain');
      },
      [setActiveSession, go],
    ),
  });

  // When an app (or other off-chat surface) does "Send to chat", it stages a
  // composer draft and pulses a request to show the chat view — switch to it so
  // the user lands on the prefilled composer.
  useComposerChatViewRequest(() => go('chat'));

  // One window-level dispatcher for the whole keymap; the bindings themselves
  // live in `useAppHotkeys`, which is also what the help sheet renders from.
  // Registered through `go` so a shortcut can't jump to a place the menu
  // itself refuses while the session loads.
  useHotkeyDispatcher();
  useAppHotkeys({
    setView: go,
    onOpenPalette: openPalette,
    toggleBench: bench.toggle,
    toggleBenchFull: bench.toggleFull,
    onShowShortcuts: showShortcuts,
  });

  if (prefsLoading) {
    return (
      <>
        <ConnectionBridge />
        <ChatStoreBridge />
        <StartupSplash stage="preferences" message="Loading preferences…" />
      </>
    );
  }

  if (prefs && !prefs.onboardingComplete && !justFinishedOnboarding) {
    return (
      <>
        <ConnectionBridge />
        <ChatStoreBridge />
        <Onboarding onComplete={onFinishedOnboarding} />
      </>
    );
  }

  // Hold the splash until we have a connection snapshot for some
  // workspace AND we know who the active one is — but ONLY on the very
  // first boot. Once we've connected at least once (`lastConnected` set),
  // a workspace switch can briefly leave `snapshot` undefined; dropping to
  // the full-screen Splash there is exactly the flicker the user saw. Keep
  // the shell mounted instead and fall back to `lastConnected` for the
  // chrome phase (see `shellPhase` below).
  if (shell.needsInitialSplash || activeWorkspaceId === null) {
    return (
      <>
        <ConnectionBridge />
        <ChatStoreBridge />
        <StartupSplash stage="workspace" message="Waiting for workspace information…" />
      </>
    );
  }

  const cliMissing = shell.phase.phase === 'cli-missing';
  const connectedWithoutProvider = shouldShowProviderRecovery(
    shell.phase,
    shell.sessionLoading,
    isProviderRecoveryDismissed({
      dismissedFor: dismissedProviderRecoveryFor,
      activeWorkspaceId,
      justFinishedOnboarding,
    }),
  );

  if (cliMissing || connectedWithoutProvider) {
    return (
      <>
        <ConnectionBridge />
        <ChatStoreBridge />
        <Onboarding
          phase={shell.phase}
          notice={providerMigrationNotice}
          // A successful CLI/provider repair still drops this gate through the
          // connection phase. The explicit callback also handles the optional
          // provider step's "Skip for now" action.
          onComplete={() => setDismissedProviderRecoveryFor(activeWorkspaceId)}
        />
      </>
    );
  }

  if (shouldShowBlockingConnectionScreen(shell, hasEverConnected)) {
    // Terminal protocol-incompatible self-heal: update the bundled CLI in
    // place (host `app.updateCli`), then re-run the supervisor connect — which
    // respawns the runner from the now-newer CLI, so the client attaches
    // cleanly. App.tsx owns the IPC call + the retry; ConnectionScreen stays
    // presentational. Failures surface in the screen's error + manual hint.
    const onUpdateCli = async (): Promise<UpdateCliResult> => {
      try {
        const { code } = await api().invoke('app.updateCli');
        if (code !== 0) {
          return { ok: false, error: `Updating the moxxy CLI failed (npm exited with code ${code}).` };
        }
        void retry();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: toErrorMessage(e) };
      }
    };
    return (
      <>
        <ConnectionBridge />
        <ChatStoreBridge />
        <ConnectionScreen
          snapshot={snapshot}
          onRetry={() => void retry()}
          onUpdateCli={onUpdateCli}
        />
      </>
    );
  }

  const connected = shell.connected;
  const shellPhase = shell.phase;
  // (mode + provider were previously surfaced as a chip in the chat
  // header; that's been dropped in favour of the workspace path.
  // Keep this comment so the variable's absence is intentional.)

  return (
    <ShellNavProvider value={nav}>
    <div className="app-shell">
      <ConnectionBridge />
      <ChatStoreBridge />
      <UpdateBanner />
      {/* One sidebar; its list changes with the view, and a view with no list
          of its own keeps the runs. Its account row is the way to every other
          place. */}
      {showsRuns(view) && (
        <WorkspaceSidebar
          onOpenRun={() => go('chat')}
          onOpenChannel={(id) => {
            setChannelId(id);
            go('channels');
          }}
        />
      )}
      {view === 'automations' && (
        <AutomationsIndex kind={automationsKind} onPick={setAutomationsKind} />
      )}
      {view === 'channels' && <ChannelsIndex selected={channelId} onSelect={setChannelId} />}
      {view === 'extensions' && (
        <SettingsIndex
          tab={extensionsTab}
          onPick={setExtensionsTab}
          scope="extensions"
        />
      )}
      {view === 'settings' && (
        <SettingsIndex tab={settingsTab} onPick={setSettingsTab} scope="settings" />
      )}
      {view === 'chat' && (
        <ChatSurface
          phase={shellPhase}
          workspaceId={activeWorkspaceId}
          sessionLoading={shell.sessionLoading}
          docked={bench.full}
          workPanel={{ open: bench.open, onToggle: bench.toggle }}
        />
      )}
      {view === 'settings' && (
        <main className="field">
          <SettingsPanel tab={settingsTab} scope="settings" />
        </main>
      )}
      {view === 'extensions' && (
        <main className="field">
          <SettingsPanel tab={extensionsTab} scope="extensions" />
        </main>
      )}
      {view === 'apps' && (
        <main className="field">
          <AppsPanel />
        </main>
      )}
      {view === 'automations' && (
        <main className="field">
          <AutomationsPanel kind={automationsKind} />
        </main>
      )}
      {/* Channels is independent of the runner session (the gateway lives in the
          main process), so it is never runner-locked. It owns its pane: a
          channel's chat is a full chat surface, its setup a field page. */}
      <WindowWorkbench workspace={{ ...bench, workspaceId: activeWorkspaceId, tab: view === 'chat' ? bench.tab : null }}>
        {view === 'channels' && <ChannelsSurface selected={channelId} />}
      </WindowWorkbench>
      {shortcutsOpen && <ShortcutsSheet onClose={() => setShortcutsOpen(false)} />}
      {paletteOpen && (
        <ShellPalette workspaceId={activeWorkspaceId} onClose={() => setPaletteOpen(false)} />
      )}
      <SessionNameModalHost desks={desksStore} />
      {!connected && <ReconnectBanner label={describeConnectionPhase(shellPhase)} />}
      {/* The runner BLOCKS on permission/approval asks. ChatSurface renders
          them in the chat view and AgentTaskModal claims the surface while a
          background-agent modal is open — this fallback catches every other
          view so an ask is never invisible (and never double-rendered). */}
      {view !== 'chat' && <GlobalAskFallback workspaceId={activeWorkspaceId} />}
      <WorkflowApprovals modal />
      <ProviderMigrationToast phase={phase} />
      <Toasts />
    </div>
    </ShellNavProvider>
  );
}

function GlobalAskFallback({ workspaceId }: { readonly workspaceId: string | null }): JSX.Element | null {
  const ask = useActiveAsk(workspaceId);
  const claimed = useAskSurfaceClaimed();
  if (!ask || claimed) return null;
  // AskSheet's inner Sheet already owns the dialog semantics (role/aria-modal),
  // its own focus trap, Escape, and focus restoration — so this outer wrapper
  // must NOT add a second dialog/trap. What it adds is a polite live region so a
  // screen-reader user in a NON-chat view is told the runner is now blocked on
  // their input (otherwise the sheet appears silently off-context).
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 24,
        transform: 'translateX(-50%)',
        width: 'min(620px, calc(100vw - 48px))',
        zIndex: 60,
      }}
    >
      <AskSheet ask={ask} />
    </div>
  );
}

function ReconnectBanner({ label }: { readonly label: string }): JSX.Element {
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 24,
        transform: 'translateX(-50%)',
        padding: '6px 14px 6px 6px',
        background: 'var(--color-card-bg)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-pill)',
        boxShadow: 'var(--color-card-shadow)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        fontSize: 'var(--type-ui)',
        color: 'var(--color-text-muted)',
        zIndex: 50,
      }}
    >
      <MoxxyMark size={28} className="moxxy-avatar-loader moxxy-avatar-loader--sm" />
      {label}
    </div>
  );
}

/**
 * Renders the "name the new session" modal when the module-level store says
 * one is open. Shared by the sidebar's "New session" button and the ⌘N hotkey.
 */
function SessionNameModalHost({ desks }: { readonly desks: ReturnType<typeof useDesks> }): JSX.Element | null {
  const state = useSessionNameModal();
  if (!state.deskId) return null;
  return (
    <NameSessionModal
      onCancel={closeSessionNameModal}
      onSubmit={(name) => {
        closeSessionNameModal();
        void (async () => {
          const session = await desks.createSession(state.deskId!, name.trim());
          if (session) await desks.setActiveSession(session.id);
        })();
      }}
    />
  );
}
