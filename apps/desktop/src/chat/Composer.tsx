import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type SetStateAction,
} from 'react';
import { Button, Icon, IconButton } from '@moxxy/desktop-ui';
import { useShellNav } from '../shell/navigation/ShellNav';
import { api } from '@moxxy/client-core';
import { useQueuedTurns } from '@moxxy/client-core';
import { chatStore, dropQueuedTurn, sendQueuedTurnNext } from '@moxxy/client-core';
import { composerDraftStore, usePendingComposerDraft } from '@moxxy/client-core';
import { focusComposerPulse } from '@/lib/chatPulses';
import { ShellPalette } from '../shell/navigation/ShellPalette';
import type { AgentSession } from './agent-picker/useAgentSession';
import { ComposerButton } from './composer/ComposerButton';
import { ComposerStatus } from './composer/ComposerStatus';
import { composerPlaceholder } from './composer/composer-placeholder';
import { SendButton } from './composer/SendButton';
import { OverflowMenu, type OverflowMenuItem } from './composer/OverflowMenu';
import { QueuedChip } from './composer/QueuedChip';
import { AttachmentChip } from './composer/AttachmentChip';
import { ComposerAlert } from './composer/ComposerAlert';
import { MentionMenu } from './composer/MentionMenu';
import { PromptField } from './mentions/PromptField';
import { SlashMenu } from './composer/slash/SlashMenu';
import { useSlashMenu, type SlashSession } from './composer/slash/useSlashMenu';
import { runSessionCommand } from './command-palette/run-command';
import { stepsForCommand } from './command-palette/steppers';
import type { CommandInfo } from './command-palette/types';
import { useComposerMentions } from './composer/useComposerMentions';
import { useComposerChats } from './composer/useComposerChats';
import { ChatMenu } from './composer/ChatMenu';
import { ContextPicker } from './composer/ContextPicker';
import { useComposerContexts } from './composer/useComposerContexts';
import { ChatChip } from './composer/ChatChip';
import { getSessionDraft, setSessionDraft } from './composer/sessionDrafts';
import { useDictation } from './composer/useDictation';
import {
  useComposerAttachments,
  type ComposerAttachment,
} from './composer/useComposerAttachments';
import { useComposerSubmit } from './composer/useComposerSubmit';
import { useAttachmentImagePreviews } from './image-preview/useAttachmentImagePreviews';
import type { ImagePreviewItem } from './image-preview/types';
import { DEFAULT_MODE, modeMeta } from './modes/mode-meta';
import { useActiveMode } from './modes/useActiveMode';
import { TurnStepsBar } from './composer/TurnStepsBar';
import { BackgroundWorkBar } from './composer/BackgroundWorkBar';
import { useBackgroundWorkBar } from './composer/useBackgroundWorkBar';
import type { StepListDisplay } from '@moxxy/sdk/tool-display';

/** Past this height the composer textarea stops growing and scrolls
 *  internally (≈ 8 lines at the composer's font/line metrics). */
const MAX_TEXTAREA_HEIGHT = 190;

interface ComposerProps {
  /** Session info + provider/model/mode mutations, owned by ChatSurface so the
   *  instrument bar's telemetry and this composer share one fetch. */
  readonly agent: AgentSession;
  readonly ready: boolean;
  readonly sending: boolean;
  /** Runner is compacting the context — lock the composer entirely. */
  readonly compacting: boolean;
  readonly activeTurnId: string | null;
  /** The agent's list of steps in the running turn, said above the field. */
  readonly turnSteps?: StepListDisplay | null;
  /** The active agent's CLI needs installing or updating. */
  readonly workspaceId: string;
  /** While a voice conversation is open the rail owns the microphone, so the
   *  composer hides its dictation button and the menu entry that would start a
   *  second conversation. Typing, attachments and Send stay. */
  readonly voiceModeActive?: boolean;
  readonly onOpenVoiceCall: () => void;
  readonly onSend: (
    prompt: string,
    attachments?: ReadonlyArray<ComposerAttachment>,
  ) => void;
  readonly onAbort: () => void;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
}

/**
 * The composer: one card at the foot of the conversation.
 *
 *   [+]  the field                         [mic] [send]
 *
 *   Enter         send, or queue while a turn is in flight
 *   Shift+Enter   newline
 *   ⌘↵ / Ctrl+↵   send (kept for terminal muscle memory)
 *   Esc           stand down an armed goal, else clear the draft
 *   /             the modes, the skills and the actions, picked by typing
 *   @             a skill called by name
 *   #             another chat of the workspace, written to by name
 *
 * Everything that is not typing or sending lives in the "+" menu. What the
 * next turn will do is said above the field only when it is not the default
 * (a mode other than the default one, auto-approve, an armed goal); the model
 * is read in the header.
 *
 * Pasting an image attaches it: the main process writes the bytes to a temp
 * file and it joins the staged attachments. The field grows with the draft.
 */
export function Composer({
  agent,
  ready,
  sending,
  compacting,
  activeTurnId,
  turnSteps = null,
  workspaceId,
  voiceModeActive = false,
  onOpenVoiceCall,
  onSend,
  onAbort,
  onPreviewImage,
}: ComposerProps): JSX.Element {
  const [draft, setDraftState] = useState(() => getSessionDraft(workspaceId));
  const setDraft = useCallback((value: SetStateAction<string>) => {
    setDraftState((current) => {
      const next = typeof value === 'function' ? value(current) : value;
      setSessionDraft(workspaceId, next);
      return next;
    });
  }, [workspaceId]);
  const dictation = useDictation({
    workspaceId,
    ready,
    suspended: voiceModeActive,
    onTranscript: (t) => setDraft((d) => (d ? `${d.trimEnd()} ${t}` : t)),
  });
  // The palette: closed, open on its list, or open on the form of one action.
  const [actions, setActions] = useState<{ readonly command?: CommandInfo } | null>(null);
  // A goal is a state of the composer, not a dialog: arming it reuses the draft
  // already typed and the same send path.
  const [goalArmed, setGoalArmed] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  /** Stable callback for the attachment hooks to refocus the textarea. */
  const focusInput = useCallback(() => taRef.current?.focus(), []);

  // Shell-owned shortcuts (⌘K / ⌘L) landing on the state that owns them.
  focusComposerPulse.use(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    ta.selectionStart = ta.selectionEnd = ta.value.length;
  });

  // Attachment handling (rail file-insert, native picker, image paste) lives
  // in its own hook so the attach path is independently testable.
  const {
    attachments,
    removeAttachment,
    clearAttachments,
    attachError,
    dismissAttachError,
    onAttach,
    onPaste,
  } = useComposerAttachments(focusInput);
  const attachmentPreviews = useAttachmentImagePreviews(workspaceId, attachments);

  const setDraftEmpty = useCallback(() => setDraft(''), [setDraft]);
  const mentions = useComposerMentions(agent.info?.skills, draft, setDraft, taRef);
  const chats = useComposerChats(workspaceId, draft, setDraft, taRef);
  const contexts = useComposerContexts(workspaceId, chats.others);
  const closeGoal = useCallback(() => setGoalArmed(false), []);

  const inFlight = activeTurnId !== null || sending;
  // The user can type / submit even while a turn is running — the
  // send() call queues it; the drainer ships it the moment the
  // current turn completes. A compaction is the one exception: the
  // composer locks fully until the runner finishes summarizing.
  const canSubmit =
    ready && !compacting && (draft.trim().length > 0 || attachments.length > 0);
  const queued = useQueuedTurns(workspaceId);
  const backgroundWork = useBackgroundWorkBar(workspaceId);
  // Auto-approve ("yolo") for this workspace — mirrored to the runner-side
  // driver so tool calls skip the approval sheet. Goal mode turns it on.
  const autoApprove = useSyncExternalStore(chatStore.subscribe, () =>
    chatStore.getAutoApprove(workspaceId),
  );
  // Every mode but the default one is said above the field, the same way.
  const mode = useActiveMode(workspaceId, agent.info);
  const inMode = mode !== null && mode !== DEFAULT_MODE;

  // Send orchestration (submit / auto-approve / one-click goal) lives in its
  // own hook; the composer still owns the draft + attachment state.
  const { submit, setAutoApprove, startIn, startGoal } = useComposerSubmit({
    ready,
    canSubmit,
    draft,
    attachments,
    workspaceId,
    onSend,
    clearDraft: setDraftEmpty,
    clearAttachments,
    closeGoal,
  });

  // The auto-approve flag lives on the per-workspace driver, which is
  // recreated when the runner reconnects (resetting to off). Re-apply our
  // known state whenever the connection comes (back) up so a reconnect
  // mid-goal-run doesn't silently start prompting again.
  useEffect(() => {
    if (!ready) return;
    if (chatStore.getAutoApprove(workspaceId)) {
      void api()
        .invoke('session.setAutoApprove', { workspaceId, enabled: true })
        .catch(() => {});
    }
  }, [ready, workspaceId]);

  // "Send to chat" from an app (or other off-chat surface) stages a draft for
  // this workspace via composerDraftStore; drain it into the composer for the
  // user to review and send. APPEND to an in-progress draft rather than clobber
  // it (the user may have started typing), then focus + put the caret at the end
  // so Enter sends immediately.
  const pendingDraft = usePendingComposerDraft(workspaceId);
  useEffect(() => {
    if (pendingDraft == null) return;
    composerDraftStore.takeDraft(workspaceId);
    setDraft((cur) => (cur.trim() ? `${cur.trimEnd()}\n\n${pendingDraft}` : pendingDraft));
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus();
      ta.selectionStart = ta.selectionEnd = ta.value.length;
    });
  }, [pendingDraft, workspaceId, setDraft]);

  const modeBusy = !ready || inFlight;
  const slashSource = useMemo(
    (): SlashSession => ({
      modes: agent.modes,
      activeMode: mode,
      modeBusy,
      autoApprove,
      skills: agent.info?.skills ?? [],
      commands: agent.info?.commands ?? [],
    }),
    [agent.modes, agent.info, mode, modeBusy, autoApprove],
  );
  const slash = useSlashMenu(slashSource, draft, setDraft, {
    setMode: agent.onMode,
    startIn,
    armGoal: () => setGoalArmed(true),
    toggleAutoApprove: () => setAutoApprove(!autoApprove),
    // An action that takes parameters asks for them in its form, never in the prompt field.
    runCommand: (command, args) => {
      if (args === '' && stepsForCommand(command.name).length > 0) setActions({ command });
      else void runSessionCommand(workspaceId, command, args);
    },
  });

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    // An open menu has the arrows, Enter/Tab and Escape before anything else.
    if (slash.handleKey(e) || mentions.handleKey(e) || chats.handleKey(e)) return;
    // Enter alone submits; Shift+Enter inserts a newline (the browser
    // default). ⌘↵ / Ctrl+↵ also submit so terminal-muscle-memory
    // users aren't surprised.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      // Escape stands down the goal first; only a second press clears the draft,
      // so arming by mistake never costs you what you had written.
      if (goalArmed) setGoalArmed(false);
      else setDraft('');
    }
  };

  /** The one send path. Armed for a goal it starts a goal run; otherwise it ships
   *  the draft. Both consume the same draft, which is the point of arming rather
   *  than opening a dialog. */
  const send = (): void => {
    if (goalArmed) {
      const objective = draft.trim();
      if (objective.length === 0) return;
      setGoalArmed(false);
      startGoal(objective);
      return;
    }
    if (slash.submit()) return;
    submit();
  };

  // The "+" menu. Mode joins as a submenu once session.info is ready and locks
  // while a turn is in flight.
  const overflowItems: OverflowMenuItem[] = [
    // Attach leads: it is the one reached for most often.
    { icon: 'attach', label: 'Attach file', onClick: () => void onAttach() },
    { icon: 'spark', label: 'Actions', onClick: () => setActions({}) },
    {
      icon: 'agent',
      label: goalArmed ? 'Stand down goal' : 'Set a goal',
      active: goalArmed,
      // A TOGGLE. Arming from a menu that cannot also disarm leaves the only way
      // out as Escape in the textarea, which nothing on screen says.
      onClick: () => {
        setGoalArmed((armed) => !armed);
        taRef.current?.focus();
      },
    },
    {
      icon: 'check',
      label: autoApprove ? 'Auto-approve ON' : 'Auto-approve',
      onClick: () => setAutoApprove(!autoApprove),
      active: autoApprove,
    },
  ];
  if (!voiceModeActive) {
    overflowItems.push({
      icon: 'phone',
      label: 'Voice conversation',
      disabled: !ready || compacting || inFlight,
      onClick: onOpenVoiceCall,
    });
  }
  if (chats.others.length > 0) {
    const chatOptions = chats.others.map((chat) => ({
      value: chat.id,
      label: chat.name,
      hint: chat.model ?? undefined,
    }));
    const submenu = { value: '', noValue: true, options: chatOptions };
    overflowItems.push({
      icon: 'chat',
      label: 'Join chats',
      submenu: {
        ...submenu,
        onSelect: (chatId) => {
          chats.join(chatId);
          taRef.current?.focus();
        },
      },
    }, {
      icon: 'attach',
      label: 'Use context from a chat',
      submenu: { ...submenu, onSelect: contexts.open },
    });
  }
  if (agent.info) {
    overflowItems.push({
      icon: 'sliders',
      label: 'Mode',
      active: inMode,
      disabled: !ready || inFlight || agent.modes.length === 0,
      submenu: {
        value: agent.info.activeMode ?? '',
        options: agent.modes.map((m) => {
          const meta = modeMeta(m);
          return { value: m, label: meta.label, hint: meta.hint || undefined };
        }),
        onSelect: (m) => agent.onMode(m),
      },
    });
  }

  const nav = useShellNav();
  const notice = dictation.notice;
  const sendAction = goalArmed ? 'Start goal' : queued.length > 0 ? 'Queue' : 'Send';

  return (
    <form
      data-testid="composer"
      className="cmdbar"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {turnSteps ? <TurnStepsBar steps={turnSteps} /> : null}
      {backgroundWork ? <BackgroundWorkBar bar={backgroundWork} /> : null}
      <div className="cmdbar__card">
        <ComposerStatus
          mode={mode}
          modeBusy={modeBusy}
          onLeaveMode={
            agent.modes.includes(DEFAULT_MODE) ? () => agent.onMode(DEFAULT_MODE) : undefined
          }
          autoApprove={autoApprove}
          goalArmed={goalArmed}
          onStandDownGoal={closeGoal}
        />
        {(attachments.length > 0 || queued.length > 0 || chats.joined.length > 0 || contexts.parts.length > 0) && (
          <div className="cmdbar__pending">
            {chats.joined.map((chat) => (
              <ChatChip
                key={chat.sessionId}
                id={chat.sessionId}
                name={chat.name}
                onRemove={() => chats.unjoin(chat.sessionId)}
              />
            ))}
            {contexts.parts.map((part, index) => (
              <span className="chat-chip" data-testid="context-chip" key={index} title={part.text}>
                <Icon name="attach" size={12} />
                <span className="chat-chip__name">#{part.name} · {part.text}</span>
                <button type="button" className="chat-chip__remove" aria-label={`Remove context from #${part.name}`}
                  onClick={() => contexts.remove(index)}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            ))}
            {attachments.map((a) => (
              <AttachmentChip
                key={a.path}
                name={a.name}
                path={a.path}
                preview={attachmentPreviews.get(a.path)}
                onPreview={onPreviewImage}
                onRemove={() => removeAttachment(a.path)}
              />
            ))}
            {queued.map((q) => (
              <QueuedChip
                key={q.id}
                text={q.from ? `#${q.from.chatName}: ${q.prompt}` : q.prompt}
                onForceSend={() => sendQueuedTurnNext(workspaceId, q.id)}
                onRemove={() => dropQueuedTurn(workspaceId, q.id)}
              />
            ))}
          </div>
        )}
        {attachError && <ComposerAlert text={attachError} onDismiss={dismissAttachError} />}
        {compacting && (
          <div className="cmdbar__notice" role="status">
            <span className="spinner" aria-hidden />
            Compacting context — summarizing older turns to free up the window…
          </div>
        )}
        <div className="cmdbar__in">
          {slash.open && <SlashMenu options={slash.options} active={slash.active} onPick={slash.pick} />}
          {mentions.open && (
            <MentionMenu options={mentions.options} active={mentions.active} onPick={mentions.pick} />
          )}
          {chats.open && <ChatMenu options={chats.options} active={chats.active} onPick={chats.pick} />}
          <OverflowMenu highlighted={autoApprove || inMode} items={overflowItems} />
          <PromptField
            inputRef={taRef}
            maxHeight={MAX_TEXTAREA_HEIGHT}
            chats={chats.mentions}
            skills={agent.info?.skills}
            data-testid="composer-input"
            data-hotkey="chat.focusComposer"
            aria-label="prompt"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              mentions.trackCaret(e.target);
              chats.trackCaret(e.target);
            }}
            onSelect={(e) => {
              mentions.trackCaret(e.currentTarget);
              chats.trackCaret(e.currentTarget);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={composerPlaceholder({
              ready,
              compacting,
              goalArmed,
              inFlight,
              hasAttachments: attachments.length > 0,
              mode,
            })}
            disabled={!ready || compacting}
          />
          <div className="cmdbar__acts">
            {!voiceModeActive && (
              <ComposerButton
                label={dictation.phase === 'recording' ? 'Stop recording' : 'Voice input'}
                wide={dictation.phase !== 'idle'}
                onClick={dictation.press}
                tone={
                  dictation.phase === 'recording'
                    ? 'recording'
                    : dictation.phase === 'transcribing'
                      ? 'busy'
                      : 'idle'
                }
              >
                <Icon name="mic" size={16} />
                {/* The word shows only while recording or transcribing: states
                    that have to be readable without hovering. */}
                {dictation.phase !== 'idle' && (
                  <span>{dictation.phase === 'recording' ? 'Listening…' : 'Transcribing…'}</span>
                )}
              </ComposerButton>
            )}
            <SendButton
              running={inFlight}
              action={sendAction}
              disabled={!canSubmit}
              onStop={onAbort}
            />
          </div>
        </div>
      </div>
      {dictation.needsSetup && (
        <div className="cmdbar__dictation-setup">
          <span role="status">To dictate, download a voice model or add your OpenAI API key in Voice settings.</span>
          {nav && (
            <Button onClick={() => nav.open({ destination: 'settings', section: 'voice' })}>
              Open voice settings
            </Button>
          )}
          <IconButton aria-label="Dismiss dictation setup" onClick={dictation.dismissSetup}>
            <Icon name="x" size={13} />
          </IconButton>
        </div>
      )}
      {notice && (
        <p className="cmdbar__error" role="status">
          {notice}
        </p>
      )}
      {contexts.picker && <ContextPicker picker={contexts.picker} />}
      {actions && (
        <ShellPalette
          workspaceId={workspaceId}
          {...(actions.command ? { command: actions.command } : {})}
          onClose={() => setActions(null)}
        />
      )}
    </form>
  );
}
