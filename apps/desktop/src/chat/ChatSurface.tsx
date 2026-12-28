import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useActionCatalog, useChat } from '@moxxy/client-core';
import { useTurnSteps } from './useTurnSteps';
import { useAgentCliNotices } from './useAgentCliNotice';
import { useAgentUpdateToast } from '../notices/useAgentUpdateToast';
import { deskForWorkspace, useDesks } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import { Transcript } from './Transcript';
import { Composer } from './Composer';
import { AskSheet } from './AskSheet';
import { QuestionSheet } from './QuestionSheet';
import { useActiveAsk, useQuestion } from '@moxxy/client-core';
import { Header, type WorkPanelControl } from './chat-surface/Header';
import { useAgentSession, type ModelOwner } from './agent-picker/useAgentSession';
import type { RunState } from '../shell/InstrumentBar';
import { ChatLoading } from './chat-surface/ChatLoading';
import { EmptyState } from './chat-surface/EmptyState';
import { ErrorToast } from './chat-surface/ErrorToast';
import { RenameWorkspaceModal } from './chat-surface/RenameWorkspaceModal';
import { useChatDock } from './chat-surface/useChatDock';
import { ChatHideButton, ChatLauncher } from './chat-surface/ChatDockControls';
import { ImagePreviewModal } from './image-preview/ImagePreviewModal';
import { useImagePreview } from './image-preview/useImagePreview';
import { usePlanNext } from './modes/plan-next';
import { VoicePresenceRail } from '../voice-call/VoicePresenceRail';
import { DropVeil } from './DropVeil';
import { useFileDropZone } from './useFileDropZone';
import { useVoiceCallRequest } from '@/lib/voiceCallRequest';
import { abortTurnPulse, transcriptSearchPulse } from '@/lib/chatPulses';
import { useDesktopVoiceCall } from '../voice-call/useDesktopVoiceCall';
import { useVoiceModePresentation } from '../voice-call/useVoiceModePresentation';
import { useVoiceMicrophonePulse } from '../voice-call/useVoiceMicrophoneShortcut';
import { useComputerControl } from '../computer-control/useComputerControl';
import { ComputerControlStrip } from '../computer-control/ComputerControlStrip';
import { useAgentComputer } from '../computer-control/useAgentComputer';
import { usesComputer } from '../computer-control/panel-model';
import { useComputerPreview } from '../computer-control/useComputerPreview';
import { ComputerPreviewPip } from '../computer-control/ComputerPreviewPip';

interface ChatSurfaceProps {
  readonly phase: ConnectionPhase;
  readonly workspaceId: string;
  readonly sessionLoading: boolean;
  /** The chat is starting for the first time: its messages can be written ahead. */
  readonly warmingUp?: boolean;
  /** The bar's crumbs for a chat that is not a desk session (a channel bot's
   *  conversation); desk sessions name themselves from the desk registry. */
  readonly title?: { readonly context: string; readonly subject: string };
  /** A one-line note above the conversation (e.g. "the bot is offline"). */
  readonly notice?: ReactNode;
  /** Who keeps the chat's model when it is not the app's pick (a bot's chat). */
  readonly modelOwner?: ModelOwner;
  /** The workbench is in full view: the chat floats over it as a composer.
   *  The transcript stays mounted, hidden, so coming back finds it as it was. */
  readonly docked?: boolean;
  /** The work panel beside this chat; its toggle goes in the header. */
  readonly workPanel?: WorkPanelControl;
}

/** Stable empty reference for the searching code path (no extensions
 *  while a search filter is active). */
const EMPTY_EXTENSIONS: ReadonlyArray<import('@moxxy/client-core').Extension> = Object.freeze([]);

type ChatEvent = import('@moxxy/sdk').MoxxyEvent;

/**
 * Per-event lowercased searchable haystacks, computed ONCE per events change so
 * a keystroke in the search box doesn't re-`JSON.stringify` every tool input
 * (then throw it away) over the whole log. Each entry holds exactly the strings
 * the old per-event predicate tested with `.includes(q)`.
 */
export function buildSearchIndex(
  events: ReadonlyArray<ChatEvent>,
): ReadonlyArray<ReadonlyArray<string>> {
  return events.map((e) => {
    if (e.type === 'user_prompt') return [e.text.toLowerCase()];
    if (e.type === 'assistant_message') return [e.content.toLowerCase()];
    if (e.type === 'tool_call_requested') {
      return [e.name.toLowerCase(), JSON.stringify(e.input).toLowerCase()];
    }
    if (e.type === 'error') return [e.message.toLowerCase()];
    return [];
  });
}

/**
 * Filter `events` by `query` using a prebuilt {@link buildSearchIndex}. Result
 * is byte-identical to the prior inline predicate: `[X].some(includes)` ===
 * `X.includes(q)` and `[X,Y].some(...)` === `X.includes(q) || Y.includes(q)`.
 */
export function filterEventsBySearch(
  events: ReadonlyArray<ChatEvent>,
  index: ReadonlyArray<ReadonlyArray<string>>,
  query: string,
): ReadonlyArray<ChatEvent> {
  const q = query.toLowerCase();
  // Degrade a missing/short index row to 'no match' instead of throwing if the
  // index↔events alignment invariant is ever violated by a caller.
  return events.filter((_, i) => (index[i] ?? []).some((h) => h.includes(q)));
}

/**
 * Chat pane — the rightmost column. Card-style transcript with a
 * sticky header, suggested-action chips below the latest assistant
 * message, and a rounded composer floating against the pane's bottom.
 *
 * Streaming is visualised inside BlockView (a blinking block-cursor
 * trails the assistant text while chunks are still arriving). Auto-
 * scroll follows the bottom unless the user scrolls up to read.
 */
export function ChatSurface({
  phase,
  workspaceId,
  sessionLoading,
  warmingUp = false,
  title,
  notice,
  modelOwner,
  docked = false,
  workPanel,
}: ChatSurfaceProps): JSX.Element {
  const chat = useChat(workspaceId);
  const turnSteps = useTurnSteps(chat.events, chat.activeTurnId !== null);
  const actionCatalog = useActionCatalog(workspaceId);
  const desks = useDesks();
  const activeAsk = useActiveAsk(workspaceId);
  const question = useQuestion(workspaceId);
  // The run waits on the person: an approval it is blocked on, or a Question it asked.
  const waitingOnPerson = activeAsk !== null || question.question !== null;
  const ready = phase.phase === 'connected' && !sessionLoading && !chat.loading;
  const computer = useComputerControl(ready && phase.phase==='connected' && chat.activeTurnId && usesComputer(actionCatalog.tools)
    ? {workspaceId,sessionId:phase.sessionId,turnId:chat.activeTurnId} : null);
  // The live view exists only while a turn can still act on the computer.
  const preview = useComputerPreview(workspaceId, computer.view?.canStop === true);
  const voiceCall = useDesktopVoiceCall({
    surface: 'main',
    workspaceId,
    ready,
    chat,
    inputRequired: waitingOnPerson,
  });
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  // Keyboard shortcuts owned by the shell, executed here where the state lives.
  transcriptSearchPulse.use(() => setSearchQuery((q) => q ?? ''));
  abortTurnPulse.use(() => {
    if (chat.activeTurnId !== null || chat.sending) void chat.abort();
  });
  useVoiceMicrophonePulse(voiceCall);
  const imagePreview = useImagePreview();
  // A finished plan offers to be carried out; never while a turn runs or one waits on the person.
  const sendPrompt = useCallback((prompt: string): void => void chat.send(prompt), [chat.send]);
  const planNext = usePlanNext({
    workspaceId,
    ready,
    busy: chat.sending || chat.activeTurnId !== null || chat.compacting || waitingOnPerson,
    onSend: sendPrompt,
  });
  // workspaceId is a SESSION id (the runner-pool routing key) — resolve the
  // desk that owns it (first sessions share their desk's id, so old ids work).
  const activeDesk = deskForWorkspace(desks.desks, workspaceId);
  // ONE session-info fetch for the whole surface. The instrument bar's telemetry
  // and the composer's mode menu both read it; two independent hooks meant two
  // round-trips per refresh and two chances to disagree about the active model.
  const agent = useAgentSession(workspaceId, !ready || chat.activeTurnId !== null || chat.sending, modelOwner);
  // The active agent's account limit, recorded in the conversation, until it resets.
  useAgentUpdateToast(useAgentCliNotices(agent.info));
  const activeAgentName = agent.info?.providers.find((p) => p.name === agent.info?.activeProvider)?.agentName;
  // An agent connection's agent using the computer with its own tools: Moxxy can only stop its turn.
  const agentComputer = useAgentComputer(chat.events, chat.activeTurnId !== null, activeAgentName);
  const activeSessionName =
    activeDesk?.sessions.find((sn) => sn.id === activeDesk.activeSessionId)?.name ?? null;
  // The run's state, as the bar reports it. `awaiting` outranks `running`
  // because a blocked run is the one thing the supervisor has to act on.
  const runState: RunState = waitingOnPerson
    ? 'awaiting'
    : chat.activeTurnId !== null || chat.sending
      ? 'running'
      : chat.isEmpty
        ? 'idle'
        : 'done';

  // Precompute the searchable index ONCE per events change; the per-keystroke
  // filter then just scans it (no JSON.stringify on the keystroke path).
  const searchIndex = useMemo(() => buildSearchIndex(chat.events), [chat.events]);
  const filteredEvents = useMemo(() => {
    if (!searchQuery) return chat.events;
    return filterEventsBySearch(chat.events, searchIndex, searchQuery);
  }, [chat.events, searchQuery, searchIndex]);
  const compactTools = useMemo(() => {
    const compact = new Map<
      string,
      NonNullable<(typeof actionCatalog.tools)[number]['compact']>
    >();
    for (const tool of actionCatalog.tools) {
      if (tool.compact) compact.set(tool.name, tool.compact);
    }
    return compact;
  }, [actionCatalog]);

  const voicePresentation = useVoiceModePresentation({
    active: voiceCall.active,
    phase: voiceCall.phase,
    microphoneMuted: voiceCall.microphoneMuted,
    localVoiceInstallRequired: voiceCall.localVoiceInstallRequired,
    localVoiceInstalling: voiceCall.localVoiceInstalling,
    activeOperations: voiceCall.activeOperations,
    events: chat.events,
    agentTurn: {
      sending: chat.sending,
      activeTurnId: chat.activeTurnId,
      streamingText: chat.streamingText,
    },
  });

  useVoiceCallRequest(voiceCall.open);
  const voiceControl = {
    active: voiceCall.active,
    disabled: !ready || chat.compacting || chat.activeTurnId !== null || chat.sending,
    onToggle: voiceCall.active ? voiceCall.close : voiceCall.open,
  };
  const dock = useChatDock(docked, waitingOnPerson);
  // Files dropped anywhere on the chat go to the composer, which stages them.
  const drop = useFileDropZone();
  const mainClass = dock.minimized
    ? 'col-main col-main--flat col-main--docked col-main--minimized'
    : docked
      ? 'col-main col-main--flat col-main--docked'
      : 'col-main col-main--flat';

  // A session the registry knows is empty (just made with New session) has no
  // history to wait for: it keeps the surface — composer and empty state — while
  // its runner starts, instead of swapping it for a loader and back.
  // The same once the log of one was read where nobody wrote and only a setting
  // was saved, as auto-approve is for an agent that has it on by itself.
  const session = activeDesk?.sessions.find((sn) => sn.id === workspaceId);
  const knownEmpty = session?.eventCount === 0 || (session?.firstPrompt === null && !chat.loading);
  const showBlockingLoading = (sessionLoading || chat.loading) && chat.isEmpty && !knownEmpty;

  // Written ahead only under a conversation the person can see, and only in the
  // app's own chats: a bot's chat runs in the bot's process.
  const writeAhead = warmingUp && !ready && !modelOwner && (!chat.loading || knownEmpty);

  if (showBlockingLoading) {
    return (
      <main className={mainClass}>
        {!docked && <Header
          phase={phase}
          deskName={title?.context ?? activeDesk?.name ?? null}
          sessionName={title?.subject ?? activeSessionName}
          runState={runState}
          agent={agent}
          agentDisabled={!ready}
          workspaceId={workspaceId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          canRename={activeDesk !== undefined}
          onRename={() => setRenameOpen(true)}
          {...(workPanel ? { workPanel } : {})}
          voice={voiceControl}
        />}
        <div
          key={workspaceId}
          className="anim-fade-in"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        >
          <ChatLoading
            label={sessionLoading ? 'Moxxy is loading this session…' : undefined}
          />
        </div>
      </main>
    );
  }

  return (
    <main className={mainClass} {...drop.zone}>
      {!docked && <Header
        phase={phase}
        deskName={title?.context ?? activeDesk?.name ?? null}
        sessionName={title?.subject ?? activeSessionName}
        runState={runState}
        agent={agent}
        agentDisabled={!ready}
        workspaceId={workspaceId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        canRename={activeDesk !== undefined}
        onRename={() => setRenameOpen(true)}
        {...(workPanel ? { workPanel } : {})}
        voice={voiceControl}
      />}
      {/* Keyed by workspace so the message area cross-fades on switch
       *  instead of snapping — masks the content swap flicker. */}
      <div
        key={workspaceId}
        className="anim-fade-in"
        hidden={docked}
        style={{ flex: 1, minHeight: 0, display: docked ? 'none' : 'flex', flexDirection: 'column', position: 'relative' }}
      >
        {notice}
        {computer.view && <ComputerControlStrip view={computer.view} busy={computer.busy} error={computer.error} onCommand={command=>void computer.command(command)}
          previewHidden={preview.hidden} onShowPreview={preview.show} />}
        {!computer.view && agentComputer && <ComputerControlStrip view={agentComputer} busy={false} error={null} onCommand={() => void chat.abort()} />}
        {preview.view && <ComputerPreviewPip view={preview.view} target={computer.view?.target ?? null} cursor={computer.cursor} onHide={preview.hide} videoCanvas={preview.videoCanvas} />}
        {chat.isEmpty ? (
          <EmptyState ready={ready} />
        ) : (
          <Transcript
            events={filteredEvents}
            extensions={searchQuery ? EMPTY_EXTENSIONS : chat.extensions}
            streamingText={searchQuery ? '' : chat.streamingText}
            streamingCommentary={chat.streamingCommentary}
            streamingReasoning={searchQuery ? '' : chat.streamingReasoning}
            liveActivity={searchQuery ? null : chat.liveActivity}
            waitingForApproval={waitingOnPerson}
            connectionPhase={phase.phase}
            sending={chat.sending}
            workspaceId={workspaceId}
            hasOlder={!searchQuery && chat.hasOlder}
            oldestCursor={chat.oldestCursor}
            loadingOlder={!searchQuery && chat.loadingOlder}
            onReachedTop={chat.loadOlder}
            onPreviewImage={imagePreview.open}
            compactTools={compactTools}
            onPlanNext={searchQuery ? null : planNext}
          />
        )}
      </div>
      {docked && !dock.minimized && <ChatHideButton onHide={dock.hide} />}
      {dock.minimized && <ChatLauncher busy={chat.sending || (voiceCall.active && voiceCall.phase !== 'error')} onShow={dock.show} />}
      {/* Tucked away, the composer stays mounted so a half-typed message and a
       *  running voice call survive; `contents` keeps the column's own layout. */}
      <div hidden={dock.minimized} style={{ display: dock.minimized ? 'none' : 'contents' }}>
        {activeAsk ? (
          <AskSheet ask={activeAsk} />
        ) : (
          question.question && <QuestionSheet key={question.question.questionId} question={question} />
        )}
        {voiceCall.active && (
          <div className="voice-rail-shell">
            <VoicePresenceRail
              phase={voiceCall.phase}
              status={voicePresentation.status}
              rail={voicePresentation.rail}
              agentWork={voicePresentation.agentWork}
              microphoneMuted={voiceCall.microphoneMuted}
              localVoiceInstallRequired={voiceCall.localVoiceInstallRequired}
              localVoiceInstalling={voiceCall.localVoiceInstalling}
              localVoiceInstallError={voiceCall.localVoiceInstallError}
              errorReason={voiceCall.errorReason}
              inputAnalyser={voiceCall.inputAnalyser}
              outputAnalyser={voiceCall.outputAnalyser}
              onRetry={voiceCall.retry}
              onInstallLocalVoice={voiceCall.installLocalVoice}
              onMuteMicrophone={voiceCall.muteMicrophone}
              onUnmuteMicrophone={voiceCall.unmuteMicrophone}
              onClose={voiceCall.close}
            />
          </div>
        )}
        <Composer
          key={workspaceId}
          agent={agent}
          voiceModeActive={voiceCall.active}
          ready={ready}
          warmingUp={writeAhead}
          sending={chat.sending}
          compacting={chat.compacting}
          activeTurnId={chat.activeTurnId}
          turnSteps={turnSteps}
          workspaceId={workspaceId}
          onOpenVoiceCall={voiceCall.open}
          onSend={(p, atts) => (writeAhead ? chat.sendWhenReady(p, atts) : void chat.send(p, atts))}
          onAbort={() => void chat.abort()}
          onPreviewImage={imagePreview.open}
        />
      </div>
      {chat.error && <ErrorToast text={chat.error} />}
      {/* Floating over a pane, the composer takes the drop without a veil over the pane. */}
      {drop.over && !docked && <DropVeil />}
      <ImagePreviewModal image={imagePreview.image} onClose={imagePreview.close} />
      {renameOpen && activeDesk && (
        <RenameWorkspaceModal
          desk={activeDesk}
          onClose={() => setRenameOpen(false)}
          onSubmit={async (name) => {
            await desks.rename(activeDesk.id, name);
            setRenameOpen(false);
          }}
        />
      )}
    </main>
  );
}
