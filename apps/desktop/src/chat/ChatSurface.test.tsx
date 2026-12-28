import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChatSurface } from './ChatSurface';

const chatState = vi.hoisted(() => ({
  send: vi.fn(),
  sendWhenReady: vi.fn(),
  loading: false,
  events: [] as Array<{ type: string; text?: string; content?: string }>,
}));

/** The desk the surface's session belongs to, as the registry reports it. */
const deskState = vi.hoisted(() => ({
  desk: undefined as
    | { id: string; name: string; activeSessionId: string; sessions: Array<{ id: string; name: string; eventCount?: number; firstPrompt?: string | null }> }
    | undefined,
}));

const voiceCallState = vi.hoisted(() => ({
  active: false,
  phase: 'idle' as const,
  activity: null,
  activeOperations: [],
  errorReason: null as string | null,
  lastTranscript: null as string | null,
  inputAnalyser: null,
  outputAnalyser: null,
  open: vi.fn(),
  close: vi.fn(),
  retry: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  finishUtterance: vi.fn(),
  restartListening: vi.fn(),
  bargeIn: vi.fn(),
}));

const focusModeToggle = vi.hoisted(() => vi.fn());

/** The question the runner is blocked on, if any. */
const askState = vi.hoisted(() => ({ ask: null as null | { id: string } }));

/** The Question the agent asked the person, if any. */
const questionState = vi.hoisted(() => ({ question: null as null | { questionId: string } }));

vi.mock('./AskSheet', () => ({
  AskSheet: () => <div data-testid="ask-mock">Allow Bash?</div>,
}));

vi.mock('./QuestionSheet', () => ({
  QuestionSheet: () => <div data-testid="question-mock">Which colour?</div>,
}));

vi.mock('./chat-surface/Header', () => ({
  Header: ({ sessionName }: { readonly sessionName: string | null }) => (
    <header data-testid="header-mock">{sessionName}</header>
  ),
}));

vi.mock('./chat-surface/useFocusModeToggle', () => ({
  useFocusModeToggle: () => focusModeToggle,
}));

vi.mock('./Composer', () => ({
  Composer: ({
    ready,
    warmingUp,
    onSend,
    onOpenVoiceCall,
  }: {
    readonly ready: boolean;
    readonly warmingUp?: boolean;
    readonly onSend: (prompt: string) => void;
    readonly onOpenVoiceCall: () => void;
  }) => (
    <div data-testid="composer-mock" data-ready={String(ready)} data-warming={String(warmingUp)}>
      <button type="button" onClick={() => onSend('hello')}>Send hello</button>
      <span>Model: fake</span>
      <span>Attach</span>
      <button type="button" onClick={onOpenVoiceCall}>Voice mode</button>
    </div>
  ),
}));

vi.mock('../voice-call/VoicePresenceRail', () => ({
  VoicePresenceRail: ({ onClose }: { readonly onClose: () => void }) => (
    <div data-testid="voice-rail-mock">
      <button type="button" onClick={onClose}>End voice mode</button>
    </div>
  ),
}));

vi.mock('./Transcript', () => ({
  Transcript: ({
    events,
  }: {
    readonly events: ReadonlyArray<{ readonly text?: string; readonly content?: string }>;
  }) => (
    <div data-testid="transcript-mock">
      {events.map((event) => event.text ?? event.content ?? '').join('\n')}
    </div>
  ),
}));

vi.mock('@moxxy/client-core', () => ({
  api: () => ({
    invoke: vi.fn(async () => undefined),
    subscribe: () => () => undefined,
  }),
  useChat: () => ({
    events: chatState.events,
    extensions: [],
    streamingText: '',
    sending: false,
    activeTurnId: null,
    error: null,
    isEmpty: chatState.events.length === 0,
    loading: chatState.loading,
    compacting: false,
    send: chatState.send,
    sendWhenReady: chatState.sendWhenReady,
    abort: vi.fn(),
    clear: vi.fn(),
    hasOlder: false,
    loadOlder: vi.fn(),
  }),
  useActionCatalog: () => ({ loaded: true, skills: [], tools: [] }),
  useAgentClis: () => ({ jobs: {}, checking: false, run: vi.fn(), check: vi.fn() }),
  usePrefs: () => ({ prefs: null, loading: false, update: vi.fn() }),
  useDesks: () => ({
    desks: deskState.desk ? [deskState.desk] : [],
    activeId: null,
    loading: false,
    error: null,
    refresh: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
    setActive: vi.fn(),
    pickFolder: vi.fn(),
    rename: vi.fn(),
  }),
  useActiveAsk: () => askState.ask,
  useQuestion: () => ({ question: questionState.question }),
  useVoiceCall: () => ({ ...voiceCallState }),
  useQueuedTurns: () => [],
  deskForWorkspace: () => deskState.desk,
  // ChatSurface owns the session-info fetch now (one fetch shared by the
  // instrument bar's telemetry and the composer's mode menu), so its hook's
  // dependencies have to exist on the mock too.
  useConnection: () => ({ snapshot: undefined, hasEverConnected: false, retry: vi.fn() }),
  isSessionInfoReady: () => false,
  // The live Computer Use view rides a surface, which reads the connection too.
  isConnected: () => false,
  toErrorMessage: (error: unknown) => String(error),
  chatStore: {
    subscribe: () => () => undefined,
    getModel: () => null,
    setActive: vi.fn(),
    dropFromQueue: vi.fn(),
  },
  useContextUsage: () => ({
    contextTokens: null,
    contextWindow: null,
    fraction: null,
    summary: { calls: 0, totalPrompt: 0, totalOutput: 0 },
    perCall: [],
    hasData: false,
  }),
}));

const loadingPhase = {
  phase: 'reconnecting',
  reason: 'loading selected session',
  attempt: 0,
} as const;

describe('ChatSurface session readiness', () => {
  beforeEach(() => {
    chatState.loading = false;
    chatState.events = [];
    deskState.desk = undefined;
    voiceCallState.active = false;
    voiceCallState.activeOperations = [];
    voiceCallState.open.mockClear();
    voiceCallState.close.mockClear();
    focusModeToggle.mockClear();
    askState.ask = null;
  });

  it('uses the full loading state while the selected session runner is loading before transcript is available', () => {
    render(
      <ChatSurface
        phase={loadingPhase}
        workspaceId="fresh-session"
        sessionLoading
      />,
    );

    expect(screen.getByText('Moxxy is loading this session…')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-mock')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Model:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Attach')).not.toBeInTheDocument();
  });

  it('uses the full loading state while the selected session history is loading before transcript is available', () => {
    chatState.loading = true;

    render(
      <ChatSurface
        phase={{
          phase: 'connected',
          socket: '/tmp/fresh-session.sock',
          sessionId: 'fresh-session',
          activeProvider: 'codex-agent',
          activeMode: 'default',
        }}
        workspaceId="fresh-session"
        sessionLoading={false}
      />,
    );

    expect(screen.getByText('Loading conversation…')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-mock')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Model:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Attach')).not.toBeInTheDocument();
  });

  /**
   * A session just made with New session has nothing to load. Swapping the
   * whole surface for a loader and back — composer gone, then back — is the
   * flash seen on every New session.
   */
  it('keeps the composer and the empty state for a brand-new session while its runner starts', () => {
    deskState.desk = { id: 'desk', name: 'Moxxy', activeSessionId: 'new-session', sessions: [{ id: 'new-session', name: 'New session', eventCount: 0 }] };
    chatState.loading = true;

    render(<ChatSurface phase={loadingPhase} workspaceId="new-session" sessionLoading />);

    expect(screen.queryByText('Moxxy is loading this session…')).not.toBeInTheDocument();
    expect(screen.getByText('Getting your workspace ready…')).toBeInTheDocument();
    expect(screen.getByTestId('composer-mock')).toHaveAttribute('data-ready', 'false');
  });

  describe('for a session where nobody wrote yet, only a setting such as auto-approve was saved', () => {
    const withSettings = (firstPrompt: string | null) => {
      deskState.desk = { id: 'desk', name: 'Moxxy', activeSessionId: 'new-session', sessions: [{ id: 'new-session', name: 'New session', eventCount: 1, firstPrompt }] };
      render(<ChatSurface phase={loadingPhase} workspaceId="new-session" sessionLoading warmingUp />);
    };

    it('shows the empty state and takes a message while its runner starts', () => {
      withSettings(null);

      expect(screen.queryByText('Moxxy is loading this session…')).not.toBeInTheDocument();
      expect(screen.getByText('Getting your workspace ready…')).toBeInTheDocument();
      expect(screen.getByTestId('composer-mock')).toHaveAttribute('data-warming', 'true');
    });

    it('waits until its log was read', () => {
      chatState.loading = true;
      withSettings(null);

      expect(screen.getByText('Moxxy is loading this session…')).toBeInTheDocument();
    });

    it('waits for the runner when somebody did write there', () => {
      withSettings('an earlier message');

      expect(screen.getByText('Moxxy is loading this session…')).toBeInTheDocument();
    });
  });

  it('still waits for the history of a session that has one', () => {
    deskState.desk = { id: 'desk', name: 'Moxxy', activeSessionId: 'old-session', sessions: [{ id: 'old-session', name: 'Old', eventCount: 12 }] };

    render(<ChatSurface phase={loadingPhase} workspaceId="old-session" sessionLoading />);

    expect(screen.getByText('Moxxy is loading this session…')).toBeInTheDocument();
    expect(screen.queryByText('Getting your workspace ready…')).not.toBeInTheDocument();
  });

  it('keeps an already loaded transcript mounted while the selected session runner reconnects', () => {
    chatState.events = [
      { type: 'user_prompt', text: 'cached prompt from a huge session' },
      { type: 'assistant_message', content: 'cached answer from a huge session' },
    ];

    render(
      <ChatSurface
        phase={loadingPhase}
        workspaceId="huge-session"
        sessionLoading
      />,
    );

    expect(screen.queryByText('Moxxy is loading this session…')).not.toBeInTheDocument();
    expect(screen.getByTestId('transcript-mock')).toHaveTextContent(
      'cached answer from a huge session',
    );
    expect(screen.getByTestId('composer-mock')).toHaveAttribute('data-ready', 'false');
  });

  describe('while the chat starts', () => {
    const history = [{ type: 'user_prompt', text: 'an earlier message' }];
    const connected = { phase: 'connected', socket: '/tmp/s', sessionId: 's', activeProvider: 'p', activeMode: 'default' } as const;
    const composer = (): HTMLElement => screen.getByTestId('composer-mock');
    beforeEach(() => {
      chatState.send.mockClear();
      chatState.sendWhenReady.mockClear();
    });

    it('lets a message be written once the conversation is on screen, and holds it for the chat', () => {
      chatState.events = history;
      render(<ChatSurface phase={loadingPhase} workspaceId="old" sessionLoading warmingUp />);

      expect(composer()).toHaveAttribute('data-warming', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Send hello' }));

      expect(chatState.sendWhenReady).toHaveBeenCalledExactlyOnceWith('hello', undefined);
      expect(chatState.send).not.toHaveBeenCalled();
    });

    it('lets a message be written in a brand-new session at once', () => {
      deskState.desk = { id: 'desk', name: 'Moxxy', activeSessionId: 'new', sessions: [{ id: 'new', name: 'New session', eventCount: 0 }] };
      chatState.loading = true;
      render(<ChatSurface phase={loadingPhase} workspaceId="new" sessionLoading warmingUp />);

      expect(composer()).toHaveAttribute('data-warming', 'true');
    });

    it('keeps the loading screen, with no field to write in, until the conversation is there', () => {
      render(<ChatSurface phase={loadingPhase} workspaceId="old" sessionLoading warmingUp />);

      expect(screen.getByText('Moxxy is loading this session…')).toBeInTheDocument();
      expect(screen.queryByTestId('composer-mock')).not.toBeInTheDocument();
    });

    /** A bot's chat runs in the bot's process, which this window does not start. */
    it("does not write ahead in a bot's chat", () => {
      chatState.events = history;
      render(<ChatSurface phase={loadingPhase} workspaceId="bot" sessionLoading warmingUp modelOwner={{ pick: async () => {} }} />);

      expect(composer()).toHaveAttribute('data-warming', 'false');
    });

    /** It may never come back, so the field must not promise to send anything. */
    it('does not write ahead in a chat that lost its runner', () => {
      chatState.events = history;
      render(<ChatSurface phase={{ phase: 'reconnecting', reason: 'runner closed', attempt: 2 }} workspaceId="old" sessionLoading warmingUp={false} />);

      expect(composer()).toHaveAttribute('data-ready', 'false');
      expect(composer()).toHaveAttribute('data-warming', 'false');
    });

    it('does not write ahead while the conversation is still being read', () => {
      chatState.events = history;
      chatState.loading = true;
      render(<ChatSurface phase={loadingPhase} workspaceId="old" sessionLoading warmingUp />);

      expect(composer()).toHaveAttribute('data-warming', 'false');
    });

    it('sends at once when the chat is ready', () => {
      chatState.events = history;
      render(<ChatSurface phase={connected} workspaceId="old" sessionLoading={false} warmingUp={false} />);

      fireEvent.click(screen.getByRole('button', { name: 'Send hello' }));

      expect(composer()).toHaveAttribute('data-warming', 'false');
      expect(chatState.send).toHaveBeenCalledExactlyOnceWith('hello', undefined);
      expect(chatState.sendWhenReady).not.toHaveBeenCalled();
    });

    it('sends at once when the chat is ready, even if it still counts as starting', () => {
      chatState.events = history;
      render(<ChatSurface phase={connected} workspaceId="old" sessionLoading={false} warmingUp />);

      fireEvent.click(screen.getByRole('button', { name: 'Send hello' }));

      expect(composer()).toHaveAttribute('data-warming', 'false');
      expect(chatState.send).toHaveBeenCalledExactlyOnceWith('hello', undefined);
      expect(chatState.sendWhenReady).not.toHaveBeenCalled();
    });
  });

  it('keeps the whole chat surface mounted when a voice conversation starts', () => {
    chatState.events = [
      { type: 'user_prompt', text: 'Keep the complete formatted conversation' },
      { type: 'assistant_message', content: 'Voice mode uses the shared transcript' },
    ];
    const props = {
      phase: {
        phase: 'connected',
        socket: '/tmp/voice-session.sock',
        sessionId: 'voice-session',
        activeProvider: 'codex-agent',
        activeMode: 'default',
      } as const,
      workspaceId: 'voice-session',
      sessionLoading: false,
      railPane: null,
      onPickPane: vi.fn(),
      onView: vi.fn(),
    };
    const view = render(<ChatSurface {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Voice mode' }));
    expect(voiceCallState.open).toHaveBeenCalledOnce();

    // The transcript node itself must SURVIVE the switch. Remounting it would
    // throw away scroll position and re-parse the whole history, which is the
    // whole reason the rail lives inside the surface instead of replacing it.
    const transcriptBefore = screen.getByTestId('transcript-mock');
    const composerBefore = screen.getByTestId('composer-mock');

    voiceCallState.active = true;
    view.rerender(<ChatSurface {...props} />);

    expect(screen.getByTestId('transcript-mock')).toBe(transcriptBefore);
    expect(screen.getByTestId('composer-mock')).toBe(composerBefore);
    expect(screen.getByTestId('transcript-mock')).toHaveTextContent('Voice mode uses the shared transcript');
    const voiceRail = screen.getByTestId('voice-rail-mock');
    expect(voiceRail).toBeInTheDocument();
    expect(voiceRail.parentElement).toHaveClass('voice-rail-shell');

    fireEvent.click(screen.getByRole('button', { name: 'End voice mode' }));
    expect(voiceCallState.close).toHaveBeenCalledOnce();

    voiceCallState.active = false;
    view.rerender(<ChatSurface {...props} />);
    expect(screen.queryByTestId('voice-rail-mock')).not.toBeInTheDocument();
    expect(screen.getByTestId('transcript-mock')).toBe(transcriptBefore);
  });

});

/**
 * Docked is the chat while the workbench is in full view: a composer floating
 * over the pane. What it keeps is what the person must still be able to do —
 * type, and answer a question the agent is blocked on. The transcript stays
 * mounted, hidden, so coming back finds it where it was.
 */
describe('ChatSurface, docked', () => {
  beforeEach(() => {
    chatState.loading = false;
    chatState.events = [{ type: 'user_prompt', text: 'open the page' }];
    deskState.desk = undefined;
    voiceCallState.active = false;
    askState.ask = null;
    questionState.question = null;
  });

  const connected = {
    phase: 'connected',
    socket: '/tmp/s.sock',
    sessionId: 's',
    activeProvider: 'codex-agent',
    activeMode: 'default',
  } as const;

  it('floats as a composer: no header, the transcript hidden but kept', () => {
    const view = render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} title={{ context: 'Ws', subject: 'My run' }} />);
    const transcript = screen.getByTestId('transcript-mock');
    expect(screen.getByTestId('header-mock')).toBeInTheDocument();

    view.rerender(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} title={{ context: 'Ws', subject: 'My run' }} docked />);

    expect(view.container.querySelector('main')).toHaveClass('col-main--docked');
    expect(screen.queryByTestId('header-mock')).not.toBeInTheDocument();
    expect(screen.getByTestId('transcript-mock')).toBe(transcript);
    expect(transcript).not.toBeVisible();
    expect(screen.getByTestId('composer-mock')).toBeVisible();
  });

  it('says it takes files while they are held over the chat, and stops saying so when they leave', () => {
    const files = { dataTransfer: { types: ['Files'], dropEffect: 'none', items: [] } };
    const view = render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} />);
    const chat = view.container.querySelector('main');
    if (!chat) throw new Error('expected the chat column');
    expect(screen.queryByText('Drop files to attach')).not.toBeInTheDocument();

    fireEvent.dragEnter(chat, files);
    expect(screen.getByText('Drop files to attach')).toBeInTheDocument();
    expect(screen.getByText('Images up to 8 MB, other files up to 32 MB')).toBeInTheDocument();

    fireEvent.dragLeave(chat, files);
    expect(screen.queryByText('Drop files to attach')).not.toBeInTheDocument();
  });

  it('takes a drop on the floating composer without covering the pane behind it', () => {
    const files = { dataTransfer: { types: ['Files'], dropEffect: 'none', items: [] } };
    const view = render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} docked />);
    const chat = view.container.querySelector('main');
    if (!chat) throw new Error('expected the chat column');

    fireEvent.dragEnter(chat, files);

    expect(screen.queryByText('Drop files to attach')).not.toBeInTheDocument();
    expect(fireEvent.dragOver(chat, files)).toBe(false);
  });

  it('still shows a question the agent is waiting on', () => {
    askState.ask = { id: 'a1' };
    render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} docked />);
    expect(screen.getByTestId('ask-mock')).toBeVisible();
  });

  it('shows a Question the agent asked, after any approval it waits on first', () => {
    questionState.question = { questionId: 'qa' };
    const view = render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} docked />);
    expect(screen.getByTestId('question-mock')).toBeVisible();

    askState.ask = { id: 'a1' };
    view.rerender(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} docked />);

    expect(screen.getByTestId('ask-mock')).toBeVisible();
    expect(screen.queryByTestId('question-mock')).not.toBeInTheDocument();
  });

  it('tucks into a moxxy button and opens again, keeping the composer mounted', () => {
    render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} docked />);
    const composer = screen.getByTestId('composer-mock');

    fireEvent.click(screen.getByRole('button', { name: 'Hide the chat' }));

    expect(screen.getByTestId('composer-mock')).toBe(composer);
    expect(composer).not.toBeVisible();
    const launcher = screen.getByRole('button', { name: 'Show the chat' });
    expect(launcher.querySelector('img[alt="moxxy"]')).not.toBeNull();

    fireEvent.click(launcher);

    expect(composer).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show the chat' })).not.toBeInTheDocument();
  });

  it('offers no hide button beside the chat outside full view', () => {
    render(<ChatSurface phase={connected} workspaceId="s" sessionLoading={false} />);
    expect(screen.queryByRole('button', { name: 'Hide the chat' })).not.toBeInTheDocument();
  });
});
