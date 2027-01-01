/**
 * Tests for the three-stage focus widget. The point of these tests
 * is to lock down:
 *
 *   1. Each stage renders a visible, clickable affordance — no
 *      empty / blank tile regressions.
 *   2. Stage transitions are wired correctly (inactive → active →
 *      mini-text / mini-voice → back).
 *   3. Every transition fires focus.resize so the BrowserWindow
 *      grows / shrinks with the content — and the mini-text stage
 *      enables edge-resize (`resizable: true`).
 *   4. The text composer in mini-text actually invokes
 *      session.runTurn for the active workspace (the bidirectional
 *      sync test — the focus widget must send to the runner just
 *      like the main window does).
 *   5. A runner.event arriving on the runner.event channel updates
 *      the focus widget's latest preview, rendered as Markdown
 *      (the receive side of the bidirectional sync).
 */

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { __setApiOverride, configurePlatform } from '@moxxy/client-core';
import { askStore, chatStore, composerDraftStore, connectionStore, reportAutoApprove } from '@moxxy/client-core';
import type { MoxxyEvent } from '@moxxy/sdk';
import { asToolCallId, asTurnId, assertDefined } from '@moxxy/sdk';
import {
  FOCUS_PET_LAYOUT,
  type AskRequest,
  type ThemePreference,
} from '@moxxy/desktop-ipc-contract';
import { FocusWidget, focusActiveWidth } from './FocusWidget';
import { setSessionDraft, setSessionFiles } from '@/chat/composer/sessionDrafts';
import { __resetThemeForTests } from '@/lib/useTheme';
import { style as focusStyle } from './focus-styles';
import { DESKTOP_VOICE_CALL_CHANNEL } from '../voice-call/desktop-voice-call-bridge';

import { withTranscriptLayout } from '../chat/transcript-test-layout';

withTranscriptLayout();

interface IpcSpy {
  invokes: Array<{ channel: string; args: unknown }>;
  emit: (channel: string, payload: unknown) => void;
}

interface FakeApiOptions {
  /** A command the main process answers with an error. */
  readonly refuses?: string;
  /** Extra fields the runner reports in `session.info` (mode, auto-approve). */
  readonly sessionInfo?: Record<string, unknown>;
  readonly historyEvents?: ReadonlyArray<MoxxyEvent>;
  readonly activeTurnId?: string | null;
  readonly hasTranscriber?: boolean;
  readonly theme?: ThemePreference;
  readonly horizontalAnchor?: 'left' | 'right';
  readonly focusMiniTextSize?: { readonly width: number; readonly height: number } | null;
  readonly activeSynthesizer?: string | null;
  readonly localVoiceInstalled?: boolean;
}

interface FakeMedia {
  matches: boolean;
  fire: () => void;
}

function event(
  seq: number,
  patch: Partial<MoxxyEvent> & { type: MoxxyEvent['type']; turnId?: string },
): MoxxyEvent {
  return {
    id: `e-${seq}`,
    seq,
    ts: seq,
    sessionId: 's-test',
    turnId: patch.turnId ?? `t-${seq}`,
    ...patch,
  } as MoxxyEvent;
}

function permissionAsk(requestId = 'ask-focus-1'): AskRequest {
  return {
    requestId,
    workspaceId: 'ws-test',
    kind: 'permission',
    tool: {
      name: 'Bash',
      description: 'Run a shell command',
      input: { command: 'pnpm build' },
    },
  };
}

function installFakeApi(options: FakeApiOptions = {}): IpcSpy {
  const invokes: Array<{ channel: string; args: unknown }> = [];
  const subs = new Map<string, Set<(payload: unknown) => void>>();
  const historyEvents = options.historyEvents ?? [];
  const activeTurnId = options.activeTurnId ?? null;
  const hasTranscriber = options.hasTranscriber ?? true;
  const theme = options.theme ?? 'system';
  const horizontalAnchor = options.horizontalAnchor ?? 'right';
  const focusMiniTextSize = options.focusMiniTextSize ?? null;
  let activeSynthesizer = options.activeSynthesizer ?? 'local-supertonic';
  let localVoiceInstalled = options.localVoiceInstalled ?? true;

  __setApiOverride({
    invoke: ((channel: string, args: unknown) => {
      invokes.push({ channel, args });
      if (channel === options.refuses) return Promise.reject(new Error('refused'));
      // Connection / chat read APIs need sensible defaults so the
      // bridges don't reject on mount.
      if (channel === 'connection.snapshotAll') {
        return Promise.resolve([
          {
            workspaceId: 'ws-test',
            phase: { phase: 'connected' },
            cliPath: null,
            attempts: 0,
            log: [],
          },
        ]);
      }
      if (channel === 'connection.activeWorkspace') {
        return Promise.resolve('ws-test');
      }
      if (channel === 'chat.loadHistory') {
        return Promise.resolve({ events: historyEvents, prevCursor: null });
      }
      if (channel === 'session.activeTurn') {
        return Promise.resolve({ turnId: activeTurnId });
      }
      if (channel === 'focus.resize') {
        return Promise.resolve({ horizontalAnchor });
      }
      if (channel === 'focus.moveBy') {
        return Promise.resolve({ horizontalAnchor });
      }
      if (
        channel === 'focus.dragStart' ||
        channel === 'focus.dragMove'
      ) {
        return Promise.resolve({ horizontalAnchor });
      }
      if (channel === 'focus.dragEnd') {
        return Promise.resolve(undefined);
      }
      if (channel === 'session.runTurn') {
        return Promise.resolve({ turnId: 't-1' });
      }
      if (channel === 'session.runCommand') {
        return Promise.resolve({ kind: 'noop' });
      }
      if (channel === 'workflows.list') {
        return Promise.resolve([
          { name: 'daily-digest', description: 'Mails the morning digest', enabled: true, scope: 'user', steps: 3, triggers: 'on-demand' },
        ]);
      }
      if (channel === 'session.saveImageAttachment') {
        return Promise.resolve({ path: '/tmp/moxxy-focus/screen.png', name: 'screen.png' });
      }
      if (channel === 'session.previewAttachment') {
        return Promise.resolve({
          kind: 'image',
          name: 'screen.png',
          mediaType: 'image/png',
          base64: 'iVBORw0KGgo=',
          byteLength: 8,
        });
      }
      if (channel === 'session.hasTranscriber') {
        return Promise.resolve(hasTranscriber);
      }
      if (channel === 'session.info') {
        return Promise.resolve({ activeSynthesizer, skills: [], tools: [], ...options.sessionInfo });
      }
      if (channel === 'voice.isLocalVoiceInstalled') {
        return Promise.resolve(localVoiceInstalled);
      }
      if (channel === 'voice.installLocalVoice') {
        localVoiceInstalled = true;
        activeSynthesizer = 'local-supertonic';
        return Promise.resolve(undefined);
      }
      if (channel === 'session.synthesize') {
        return Promise.resolve({ audioBase64: 'AA==', mimeType: 'audio/wav' });
      }
      if (channel === 'prefs.read') {
        return Promise.resolve({ theme, focusMiniTextSize });
      }
      if (channel === 'prefs.update') {
        return Promise.resolve({
          theme: (args as { theme?: ThemePreference }).theme ?? theme,
          focusMiniTextSize:
            (args as { focusMiniTextSize?: { width: number; height: number } | null })
              .focusMiniTextSize ?? focusMiniTextSize,
        });
      }
      return Promise.resolve(undefined);
    }) as never,
    subscribe: ((channel: string, cb: (payload: unknown) => void) => {
      let set = subs.get(channel);
      if (!set) {
        set = new Set();
        subs.set(channel, set);
      }
      set.add(cb);
      return () => {
        set?.delete(cb);
      };
    }) as never,
  } as never);

  return {
    invokes,
    emit: (channel, payload) => {
      const set = subs.get(channel);
      if (set) for (const cb of set) cb(payload);
    },
  };
}

function installMatchMedia(initialMatches: boolean): FakeMedia {
  const listeners = new Set<() => void>();
  const state: FakeMedia = {
    matches: initialMatches,
    fire: () => {
      for (const l of listeners) l();
    },
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      media: query,
      get matches() {
        return state.matches;
      },
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    }),
  });
  return state;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  installMatchMedia(false);
  __resetThemeForTests();
  // Each test gets a fresh workspace chat so latest-line / sending
  // states don't bleed across cases.
  chatStore.drop('ws-test');
  setSessionDraft('ws-test', '');
  setSessionFiles('ws-test', []);
  reportAutoApprove('ws-test', false);
  // A window opens without knowing the chat is there.
  connectionStore.setSnapshot('ws-test', { phase: { phase: 'idle' }, cliPath: null, attempts: 0, log: [] });
  for (const ask of askStore.getAll()) askStore.resolve(ask.requestId);
});

afterEach(() => {
  vi.useRealTimers();
  configurePlatform({});
  for (const ask of askStore.getAll()) askStore.resolve(ask.requestId);
  cleanup();
  __setApiOverride(null);
  __resetThemeForTests();
  vi.restoreAllMocks();
});

const themeAttr = (): string | undefined => document.documentElement.dataset.theme;
const focusCss = (): string => document.getElementById('focus-keyframes')?.textContent ?? '';

function pasteImage(input: HTMLElement): void {
  const file = new File(['focus image'], 'screen.png', { type: 'image/png' });
  fireEvent.paste(input, {
    clipboardData: {
      items: [
        {
          kind: 'file',
          type: 'image/png',
          getAsFile: () => file,
        },
      ],
    },
  });
}

describe('FocusWidget Mini Chat with dropped files', () => {
  /** A drag of files from outside the window, as the browser describes it. */
  const dragOf = (files: File[]) => ({
    dataTransfer: {
      types: ['Files'],
      dropEffect: 'none',
      items: files.map((file) => ({
        kind: 'file',
        getAsFile: () => file,
        webkitGetAsEntry: () => ({ isDirectory: false, name: file.name }),
      })),
    },
  });

  async function openMiniChat(): Promise<HTMLElement> {
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    await screen.findByPlaceholderText('Message Moxxy…');
    return screen.getByTestId('focus-mini-chat');
  }

  it('takes a file dropped anywhere on it, the way the desktop chat does', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    const chat = await openMiniChat();
    const drag = dragOf([new File(['focus image'], 'screen.png', { type: 'image/png' })]);

    fireEvent.dragEnter(chat, drag);
    expect(screen.getByText('Drop files to attach')).toBeTruthy();
    fireEvent.drop(chat, drag);

    expect(screen.queryByText('Drop files to attach')).toBeNull();
    await waitFor(() => {
      expect(spy.invokes.some((i) => i.channel === 'session.saveImageAttachment')).toBe(true);
      expect(screen.getByRole('button', { name: /preview screen\.png/i })).toBeTruthy();
    });
  });

  it('raises the desktop composer’s alert for a file that is too large, until it is dismissed', async () => {
    installFakeApi();
    render(<FocusWidget />);
    const chat = await openMiniChat();
    const film = new File(['x'], 'film.mov', { type: 'video/quicktime' });
    Object.defineProperty(film, 'size', { value: 80 * 1024 * 1024 });

    fireEvent.drop(chat, dragOf([film]));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('film.mov is 80 MB. Dropped or pasted, a file can be up to 32 MB. Attach file in the chat takes a larger one from the disk.');
    expect(alert).toHaveClass('cmdbar__alert');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('FocusWidget stages', () => {
  it('renders the inactive Moxxy pet with a visible activate button', () => {
    installFakeApi();
    render(<FocusWidget />);
    const button = screen.getByRole('button', { name: /click to expand/i });
    expect(button).toBeTruthy();
    expect(screen.getByTestId('focus-pet')).toHaveAttribute('data-phase', 'idle');
  });

  it('draws the pet as the Moxxy mark, not the retired raster mascot', () => {
    installFakeApi();
    const { container } = render(<FocusWidget />);

    const mark = screen.getByTestId('focus-pet-mark');
    expect(mark.querySelector('img[src$="moxxy-mark.png"]')).toBeTruthy();
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('img[src*="brick-girl"]')).toBeNull();
  });

  it('drives the pet mark from the same voice pulse Voice Mode uses', () => {
    installFakeApi();
    render(<FocusWidget />);

    // The mark stands still; only the pulse moves, published on the widget root
    // as one custom property that the stylesheet turns into a scale.
    expect(screen.getByTestId('focus-pet-mark')).toBeTruthy();
    const pulse = Number(screen.getByTestId('focus-pet').style.getPropertyValue('--voice-pulse'));
    expect(pulse).toBeGreaterThanOrEqual(0);
    expect(pulse).toBeLessThanOrEqual(1);
  });

  it('renders the inactive pet without native button chrome', () => {
    installFakeApi({ theme: 'dark' });
    render(<FocusWidget />);

    const button = screen.getByRole('button', { name: /click to expand/i });
    expect(button.getAttribute('style')).toContain('appearance: none');
    expect(focusStyle.inactiveButton).toMatchObject({
      appearance: 'none',
      WebkitAppearance: 'none',
      outline: 'none',
    });
  });

  it('keeps the collapsed window tight to the Moxxy pet', async () => {
    const spy = installFakeApi({ theme: 'dark' });
    render(<FocusWidget />);

    await waitFor(() => {
      const resize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width?: number; height?: number }).width === 84 &&
          (i.args as { width?: number; height?: number }).height === 104,
      );
      expect(resize).toBeTruthy();
    });

    const button = screen.getByRole('button', { name: /click to expand/i });
    expect(button.getAttribute('style')).toContain('width: 84px');
    expect(button.getAttribute('style')).toContain('height: 104px');
    expect(focusStyle.inactiveRoot).toMatchObject({
      background: 'transparent',
    });
  });

  it('inactive → active fires focus.resize and shows the action row', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    expect(screen.getByRole('button', { name: /^text$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /open main window/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /close focus mode/i })).toBeTruthy();
    expect(screen.getByTestId('focus-pet')).toBeTruthy();
    await waitFor(() => {
      const resize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width: number; height: number }).width === 270 &&
          (i.args as { width: number; height: number }).height === 90,
      );
      expect(resize).toBeTruthy();
    });
  });

  it('sizes the active bar from its visible controls without a dead spacer', () => {
    expect(focusActiveWidth({
      hasTranscriber: false,
      voiceModeAvailable: false,
      voiceModeActive: false,
      voiceModePhase: 'idle',
      voiceModeRetryAvailable: false,
    })).toBe(144);
    expect(focusActiveWidth({
      hasTranscriber: true,
      voiceModeAvailable: true,
      voiceModeActive: false,
      voiceModePhase: 'idle',
      voiceModeRetryAvailable: false,
    })).toBe(216);
    expect(focusActiveWidth({
      hasTranscriber: true,
      voiceModeAvailable: true,
      voiceModeActive: true,
      voiceModePhase: 'speaking',
      voiceModeRetryAvailable: false,
    })).toBe(252);
  });

  it('places the active controls directly beside Moxxy without a separator', () => {
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    const actions = screen.getByTestId('focus-active-actions');

    expect(actions.previousElementSibling).toBeNull();
    expect(actions.style.marginLeft).not.toBe('auto');
  });

  it('active → mini-text shows the composer input + send', () => {
    installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    expect(screen.getByPlaceholderText(/message moxxy|no active workspace/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^send$/i })).toBeTruthy();
  });

  it('heads mini-text with the shared brand mark, not the app icon', () => {
    installFakeApi();
    const { container } = render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    // The floating window paints the SAME mark the main window does: the
    // shared cut-out raster, never the app icon with its own tile.
    const mark = screen.getByRole('img', { name: 'moxxy' });
    expect(mark.tagName).toBe('IMG');
    expect(mark.getAttribute('src')).toMatch(/(^|\/)moxxy-mark\.png$/);
    expect(container.querySelector('img[src*="logo.png"]')).toBeNull();
  });

  it('keeps the active listening state visible after opening mini-text', async () => {
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => ({ stop: vi.fn(), cancel: vi.fn() }),
      },
    });
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));
    await waitFor(() => {
      expect(screen.getByTestId('focus-pet')).toHaveAttribute('data-phase', 'listening');
    });
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    const status = screen.getByRole('status', { name: /voice mode: i'm listening/i });
    expect(status).toHaveAttribute('data-phase', 'listening');
    const waves = Array.from(status.querySelectorAll('.voice-radio-waves'));
    expect(waves).toHaveLength(2);
    expect(waves.every((wave) => wave.getAttribute('data-active') === 'true')).toBe(true);
  });

  it('active → mini-text enables edge-resize via focus.resize', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    await waitFor(() => {
      const resize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { resizable?: boolean }).resizable === true,
      );
      expect(resize).toBeTruthy();
    });
  });

  it('shows the mic button when the runner has a transcriber', async () => {
    installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^record voice$/i })).toBeTruthy();
    });
  });

  it('hides the mic button when the runner has no transcriber', async () => {
    installFakeApi({ hasTranscriber: false });
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    // Text / restore / close stay visible; mic is gone.
    expect(screen.getByRole('button', { name: /^text$/i })).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /record voice/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /start voice mode/i })).toBeNull();
    });
  });

  it('keeps a full voice conversation active while the focus widget is collapsed', async () => {
    let captureStarts = 0;
    const cancelCapture = vi.fn();
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => {
          captureStarts += 1;
          return { stop: vi.fn(), cancel: cancelCapture };
        },
      },
    });
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    const start = await screen.findByRole('button', { name: /start voice mode/i });
    // The phone the desktop header calls with; put down, it ends the call.
    expect(start.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'phone');
    fireEvent.click(start);

    const end = await screen.findByRole('button', { name: /end voice mode/i });
    expect(end.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'phone-down');
    await waitFor(() => expect(captureStarts).toBe(1));
    expect(screen.queryByRole('button', { name: /^record voice$/i })).toBeNull();
    expect(screen.getByRole('button', { name: /mute microphone/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /waiting sound/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^collapse$/i }));
    expect(screen.getByRole('button', { name: /voice mode active.*click to expand/i })).toBeTruthy();
    expect(cancelCapture).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /voice mode active.*click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /end voice mode/i }));
    await waitFor(() => expect(cancelCapture).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: /start voice mode/i })).toBeTruthy();
  });

  it('adopts an active main-window call without restarting it and routes controls back', async () => {
    const ipc = installFakeApi();
    const canvasContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    const owner = new BroadcastChannel(DESKTOP_VOICE_CALL_CHANNEL);
    const received: unknown[] = [];
    owner.addEventListener('message', (message: MessageEvent<unknown>) => {
      received.push(message.data);
    });

    try {
      render(<FocusWidget />);
      await waitFor(() => {
        expect(received).toContainEqual(expect.objectContaining({
          type: 'snapshot-request',
          source: 'focus',
          workspaceId: 'ws-test',
        }));
      });

      owner.postMessage({
        type: 'snapshot',
        source: 'main',
        workspaceId: 'ws-test',
        snapshot: {
          active: true,
          phase: 'listening',
          activity: null,
          errorReason: null,
          microphoneMuted: false,
          localVoiceInstallRequired: false,
          localVoiceInstalling: false,
          localVoiceInstallError: null,
        },
      });
      owner.postMessage({
        type: 'spectrum',
        source: 'main',
        workspaceId: 'ws-test',
        audioSource: 'microphone',
        bins: new Uint8Array([8, 18, 32, 48]),
      });

      expect(await screen.findByRole('button', { name: /end voice mode/i })).toBeTruthy();
      expect(screen.getByTestId('focus-audio-waveform')).toHaveAttribute(
        'data-audio-source',
        'microphone',
      );
      expect(screen.getByTestId('focus-pet')).toHaveAttribute('data-phase', 'listening');
      fireEvent.click(screen.getByRole('button', { name: /mute microphone/i }));
      await waitFor(() => {
        expect(received).toContainEqual(expect.objectContaining({
          type: 'command',
          source: 'focus',
          workspaceId: 'ws-test',
          command: 'mute-microphone',
        }));
      });

      fireEvent.click(screen.getByRole('button', { name: /^collapse$/i }));
      expect(screen.getByRole('button', {
        name: /voice mode active.*click to expand/i,
      })).toBeTruthy();
      const waves = Array.from(
        screen.getByTestId('focus-pet').querySelectorAll('.voice-radio-waves'),
      );
      expect(waves).toHaveLength(2);
      expect(waves.every((wave) => wave.getAttribute('data-active') === 'true')).toBe(true);
      await waitFor(() => {
        expect(ipc.invokes).toContainEqual({
          channel: 'focus.resize',
          args: expect.objectContaining({
            width: FOCUS_PET_LAYOUT.voiceActiveCollapsedWidth,
            height: FOCUS_PET_LAYOUT.collapsedHeight,
          }),
        });
      });

      owner.postMessage({
        type: 'snapshot',
        source: 'main',
        workspaceId: 'ws-test',
        snapshot: {
          active: true,
          phase: 'working',
          activity: 'editing',
          errorReason: null,
          microphoneMuted: false,
          localVoiceInstallRequired: false,
          localVoiceInstalling: false,
          localVoiceInstallError: null,
        },
      });
      await waitFor(() => {
        expect(document.querySelector('.focus-voice-live')?.getAttribute('data-phase'))
          .toBe('working');
      });
      expect(waves.every((wave) => wave.getAttribute('data-active') === 'false')).toBe(true);
      expect(screen.queryByRole('button', { name: /end voice mode/i })).toBeNull();

      act(() => ipc.emit('ask.request', permissionAsk('ask-during-collapsed-voice')));
      await screen.findByRole('group', { name: /approval required/i });
      await waitFor(() => {
        expect(ipc.invokes).toContainEqual({
          channel: 'focus.resize',
          args: expect.objectContaining({ width: 640, height: 216 }),
        });
      });
    } finally {
      owner.close();
      canvasContext.mockRestore();
    }
  });

  it('shows and removes a voice follow-up queued by the main renderer', async () => {
    installFakeApi();
    const canvasContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    const owner = new BroadcastChannel(DESKTOP_VOICE_CALL_CHANNEL);
    const received: unknown[] = [];
    owner.addEventListener('message', (message: MessageEvent<unknown>) => {
      received.push(message.data);
    });

    try {
      render(<FocusWidget />);
      await waitFor(() => {
        expect(received).toContainEqual(expect.objectContaining({
          type: 'snapshot-request',
          workspaceId: 'ws-test',
        }));
      });
      owner.postMessage({
        type: 'snapshot',
        source: 'main',
        workspaceId: 'ws-test',
        snapshot: {
          active: true,
          phase: 'thinking',
          activity: null,
          errorReason: null,
          microphoneMuted: false,
          localVoiceInstallRequired: false,
          localVoiceInstalling: false,
          localVoiceInstallError: null,
          queuedTurns: [{ id: 'q-voice-1', prompt: 'Transcribed voice follow-up' }],
        },
      });

      await screen.findByRole('button', { name: /end voice mode/i });
      fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

      expect(await screen.findByText('Transcribed voice follow-up')).toBeTruthy();
      expect(screen.getByRole('status', { name: /1 queued message/i })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /drop queued message/i }));
      await waitFor(() => {
        expect(received).toContainEqual({
          type: 'queue-drop',
          source: 'focus',
          workspaceId: 'ws-test',
          queueId: 'q-voice-1',
        });
      });
      expect(screen.queryByText('Transcribed voice follow-up')).toBeNull();
    } finally {
      owner.close();
      canvasContext.mockRestore();
    }
  });

  it('exposes the voice microphone control in focus mode', async () => {
    let captureStarts = 0;
    const cancelCapture = vi.fn();
    const preferences = new Map<string, string>();
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => {
          captureStarts += 1;
          return { stop: vi.fn(), cancel: cancelCapture };
        },
      },
      kv: {
        get length() { return preferences.size; },
        key: (index) => [...preferences.keys()][index] ?? null,
        getItem: (key) => preferences.get(key) ?? null,
        setItem: (key, value) => preferences.set(key, value),
        removeItem: (key) => preferences.delete(key),
      },
    });
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));
    await waitFor(() => expect(captureStarts).toBe(1));

    const muteButton = screen.getByRole('button', { name: /mute microphone/i });
    expect(muteButton.querySelector('[data-voice-microphone-muted="false"]')).toBeTruthy();
    expect(muteButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /^record voice$/i })).toBeNull();

    fireEvent.click(muteButton);
    await waitFor(() => expect(cancelCapture).toHaveBeenCalledTimes(1));
    const unmuteButton = screen.getByRole('button', { name: /unmute microphone/i });
    expect(unmuteButton.querySelector('[data-voice-microphone-muted="true"]')).toBeTruthy();
    expect(unmuteButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /unmute microphone/i }));
    await waitFor(() => expect(captureStarts).toBe(2));
  });

  it('renders the existing Focus waveform from the full voice microphone analyser', async () => {
    const canvasContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    try {
      const inputAnalyser = {
        frequencyBinCount: 128,
        getByteFrequencyData: (data: Uint8Array) => data.fill(72),
      };
      configurePlatform({
        audioCapture: {
          isSupported: () => true,
          start: async (options) => {
            options.onAnalyser?.(inputAnalyser);
            return { stop: () => undefined, cancel: () => options.onAnalyser?.(null) };
          },
        },
      });
      installFakeApi();
      render(<FocusWidget />);

      fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
      fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));

      const waveform = await screen.findByTestId('focus-audio-waveform');
      expect(waveform.getAttribute('data-audio-source')).toBe('microphone');
      expect(screen.queryByRole('button', { name: /^record voice$/i })).toBeNull();
    } finally {
      canvasContext.mockRestore();
    }
  });

  it('switches the Focus waveform to voice output while Moxxy speaks', async () => {
    const canvasContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    try {
      const inputAnalyser = {
        frequencyBinCount: 128,
        getByteFrequencyData: (data: Uint8Array) => data.fill(32),
      };
      const outputAnalyser = {
        frequencyBinCount: 128,
        getByteFrequencyData: (data: Uint8Array) => data.fill(96),
      };
      configurePlatform({
        audioCapture: {
          isSupported: () => true,
          start: async (options) => {
            options.onAnalyser?.(inputAnalyser);
            return { stop: () => undefined, cancel: () => options.onAnalyser?.(null) };
          },
        },
        tts: {
          isSupported: () => true,
          speak: () => undefined,
          cancel: () => undefined,
          playClip: (_base64, _mimeType, options) => {
            options?.onAnalyser?.(outputAnalyser);
            return { stop: () => options?.onAnalyser?.(null) };
          },
        },
      });
      const spy = installFakeApi();
      const outputTurnId = asTurnId('t-voice-output');
      render(<FocusWidget />);

      fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
      fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));
      await screen.findByTestId('focus-audio-waveform');

      act(() => {
        spy.emit('runner.turn.started', { workspaceId: 'ws-test', turnId: outputTurnId });
        spy.emit('runner.event', {
          workspaceId: 'ws-test',
          event: event(301, {
            type: 'assistant_chunk',
            turnId: outputTurnId,
            delta: 'Hello from Moxxy.',
          }),
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId('focus-audio-waveform').getAttribute('data-audio-source'))
          .toBe('assistant');
        expect(screen.getByTestId('focus-pet')).toHaveAttribute('data-phase', 'speaking');
      });
    } finally {
      canvasContext.mockRestore();
    }
  });

  it('releases a one-shot recording before starting the full voice conversation', async () => {
    const captureCancels: Array<ReturnType<typeof vi.fn>> = [];
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => {
          const cancel = vi.fn();
          captureCancels.push(cancel);
          return { stop: vi.fn(), cancel };
        },
      },
    });
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^record voice$/i }));
    await waitFor(() => expect(captureCancels).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: /start voice mode/i }));
    await waitFor(() => {
      expect(captureCancels[0]).toHaveBeenCalledTimes(1);
      expect(captureCancels).toHaveLength(2);
    });
  });

  it('shows retry and end controls when the shared voice preflight fails', async () => {
    const spy = installFakeApi({ activeSynthesizer: 'elevenlabs' });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));

    const retry = await screen.findByRole('button', { name: /retry voice mode/i });
    expect(screen.getByRole('button', { name: /end voice mode/i })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/gemini tts or the offline voice/i);

    const reads = (): number => spy.invokes.filter((invoke) => invoke.channel === 'session.info').length;
    const before = reads();
    fireEvent.click(retry);
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it('hides Voice Mode entirely when offline voice is not installed', async () => {
    const spy = installFakeApi({
      activeSynthesizer: 'elevenlabs',
      localVoiceInstalled: false,
    });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    await screen.findByRole('button', { name: /^record voice$/i });
    await waitFor(() => {
      expect(spy.invokes.some((invoke) => (
        invoke.channel === 'voice.isLocalVoiceInstalled'
      ))).toBe(true);
    });
    expect(screen.queryByRole('button', { name: /start voice mode/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /install offline voice/i })).toBeNull();
  });

  it('mini-text → back returns to the active stage', () => {
    installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    expect(screen.getByRole('button', { name: /^text$/i })).toBeTruthy();
    expect(screen.queryByPlaceholderText(/message moxxy/i)).toBeNull();
  });

  it('active → close fires focus.close IPC', () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /close focus mode/i }));
    expect(spy.invokes.some((i) => i.channel === 'focus.close')).toBe(true);
  });

  it('mini → restore-main fires focus.restoreMain IPC', () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    fireEvent.click(screen.getByRole('button', { name: /open main window/i }));
    expect(spy.invokes.some((i) => i.channel === 'focus.restoreMain')).toBe(true);
  });

  it('dragging the inactive pet tracks screen coordinates and does not expand it', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    const pet = screen.getByRole('button', { name: /click to expand/i });
    fireEvent.pointerDown(pet, {
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
      screenX: 610,
      screenY: 410,
    });
    fireEvent.pointerMove(pet, {
      pointerId: 1,
      clientX: 14,
      clientY: 13,
      screenX: 690,
      screenY: 470,
    });
    fireEvent.pointerUp(pet, {
      pointerId: 1,
      clientX: 14,
      clientY: 13,
      screenX: 690,
      screenY: 470,
    });

    await waitFor(() => {
      expect(spy.invokes.some((i) => i.channel === 'focus.dragStart')).toBe(true);
      const move = spy.invokes.find((i) => i.channel === 'focus.dragMove');
      expect(move).toBeTruthy();
      assertDefined(move, 'focus.dragMove invoke');
      expect(move.args).toEqual({ screenX: 690, screenY: 470 });
      expect(spy.invokes.some((i) => i.channel === 'focus.dragEnd')).toBe(true);
    });
    expect(spy.invokes.some((i) => i.channel === 'focus.moveBy')).toBe(false);
    expect(screen.queryByRole('button', { name: /^text$/i })).toBeNull();
  });
});

describe('FocusWidget theme', () => {
  it('mirrors the persisted desktop dark theme onto the focus document', async () => {
    installFakeApi({ theme: 'dark' });
    render(<FocusWidget />);

    await waitFor(() => expect(themeAttr()).toBe('dark'));
  });

  it('resolves the system desktop theme to the OS dark scheme inside focus mode', async () => {
    installMatchMedia(true);
    installFakeApi({ theme: 'system' });
    render(<FocusWidget />);

    await waitFor(() => expect(themeAttr()).toBe('dark'));
  });

  it('styles the preview bubble through focus theme variables and the field through the shared sheet', async () => {
    const spy = installFakeApi({ theme: 'light' });
    render(<FocusWidget />);

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(24, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-themed-preview'),
        text: 'Show the theme-aware reply',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-themed-preview',
        seq: 25,
        ts: 25,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-themed-preview',
        delta: 'theme-aware preview reply',
      } as MoxxyEvent,
    });

    const previewButton = await screen.findByRole('button', {
      name: /open latest reply/i,
    });
    expect(previewButton.getAttribute('style')).toContain(
      'background: var(--focus-preview-bg)',
    );
    expect(previewButton.getAttribute('style')).toContain(
      'color: var(--focus-preview-text)',
    );
    expect(focusStyle.replyPreviewBubble).toMatchObject({
      backdropFilter: 'none',
      WebkitBackdropFilter: 'none',
    });
    expect(focusCss()).toContain('--focus-preview-shadow: none');

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));

    const input = await screen.findByPlaceholderText(
      /message moxxy|no active workspace/i,
    );
    // The field is the desktop composer's, themed by the stylesheet both share.
    expect(input).toHaveClass('cmdbar__ta');
    expect(input.getAttribute('style') ?? '').not.toContain('background');
  });

  it('injects a local dark-token block for the standalone focus bundle', () => {
    installFakeApi();
    render(<FocusWidget />);

    expect(focusCss()).toContain('[data-theme="dark"]');
    expect(focusCss()).toContain('--focus-panel-bg: #202020');
    expect(focusCss()).toContain('--focus-preview-bg: rgba(32, 32, 32, 0.96)');
  });

  it('wears the desktop palette: neutral ink, and the conversation\'s own bubble tones', () => {
    installFakeApi();
    render(<FocusWidget />);
    const css = focusCss();
    const light = css.slice(css.indexOf(':root {'), css.indexOf('[data-theme="dark"]'));
    const dark = css.slice(css.indexOf('[data-theme="dark"]'), css.indexOf('@media (prefers-color-scheme: dark)'));

    expect(light).toContain('--color-text: #141414');
    expect(light).toContain('--color-bubble: #f2f2f2');
    expect(dark).toContain('--color-text: #f5f5f5');
    expect(dark).toContain('--color-bubble: #262626');
    // The old panel ink was blue-green; none of it may survive in either theme.
    expect(css).not.toMatch(/11, 15, 18|147, 162, 171|#0b0f12|#151b20/);
  });

  it('resolves system-dark to exactly the same palette as an explicit dark theme', () => {
    installFakeApi();
    render(<FocusWidget />);
    const css = focusCss();

    // The two dark paths used to be hand-maintained copies, and the
    // `prefers-color-scheme` one had drifted: it omitted shared colour vars, so
    // a system-dark user with no
    // stored theme pref got the LIGHT accent on a dark panel. Both paths now
    // interpolate one shared constant; assert the accent reaches both, and
    // that the light accent appears exactly once (in the :root block).
    const systemDark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    expect(systemDark).toContain(':root:not([data-theme])');
    for (const decl of [
      '--color-primary: #ff4a1e',
      '--color-primary-strong: #ff8a3d',
      '--color-action: #d62a00',
      '--color-on-action: #ffffff',
      '--color-red: #f2545b',
    ]) {
      expect(systemDark, `system-dark is missing ${decl}`).toContain(decl);
    }
    expect(css.match(/--color-primary: #d62a00/g)).toHaveLength(1);
  });
});

describe('FocusWidget bidirectional sync', () => {
  it('shows the complete conversation, attachments, and answers in mini chat', async () => {
    const spy = installFakeApi({
      historyEvents: [
        event(1, {
          type: 'user_prompt',
          turnId: 't-old',
          source: 'user',
          text: 'older user prompt',
        } as never),
        event(2, {
          type: 'assistant_message',
          turnId: 't-old',
          source: 'model',
          content: 'older assistant answer',
          stopReason: 'end_turn',
        } as never),
        event(3, {
          type: 'user_prompt',
          turnId: 't-history',
          source: 'user',
          text: 'cached user prompt',
          attachments: [{
            kind: 'image',
            name: 'question.png',
            mediaType: 'image/png',
            content: 'iVBORw0KGgo=',
          }],
        } as never),
        event(4, {
          type: 'assistant_message',
          turnId: 't-history',
          source: 'model',
          content: 'cached assistant answer',
          stopReason: 'end_turn',
        } as never),
      ],
    });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    await waitFor(() => {
      const load = spy.invokes.find((i) => i.channel === 'chat.loadHistory');
      expect(load).toBeTruthy();
      assertDefined(load, 'chat.loadHistory invoke');
      expect((load.args as { workspaceId: string }).workspaceId).toBe('ws-test');
    });
    await waitFor(() => {
      expect(screen.getByText(/cached user prompt/i)).toBeTruthy();
      expect(screen.getByText(/cached assistant answer/i)).toBeTruthy();
      expect(screen.getByRole('button', {
        name: /preview attached image question\.png/i,
      })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', {
      name: /preview attached image question\.png/i,
    }));
    expect(screen.getByRole('dialog', { name: /question\.png/i })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText(/older user prompt/i)).toBeTruthy();
    expect(screen.getByText(/older assistant answer/i)).toBeTruthy();
    expect(screen.getByTestId('focus-transcript').getAttribute('style')).toContain(
      'user-select: text',
    );
  });

  it('preserves intermediate tool-use messages in the canonical mini chat timeline', async () => {
    installFakeApi({
      historyEvents: [
        event(1, {
          type: 'user_prompt',
          turnId: 't-tool',
          source: 'user',
          text: 'Run the requested operation',
        } as never),
        event(2, {
          type: 'assistant_message',
          turnId: 't-tool',
          source: 'model',
          content: 'internal tool preamble',
          stopReason: 'tool_use',
        } as never),
      ],
    });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    expect(await screen.findByText('Run the requested operation')).toBeTruthy();
    expect(screen.getByText('internal tool preamble')).toBeTruthy();
  });

  it('sending from mini-text invokes session.runTurn for the active workspace', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    // Wait for ConnectionBridge to push the active workspace id
    // through, which un-disables the input.
    await waitFor(() => {
      const input = screen.getByPlaceholderText(/message moxxy|no active workspace/i) as HTMLTextAreaElement;
      expect(input.disabled).toBe(false);
    });

    const input = screen.getByPlaceholderText(/message moxxy/i) as HTMLTextAreaElement;
    expect(input.tagName).toBe('TEXTAREA');
    fireEvent.change(input, { target: { value: 'hello from focus' } });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));

    await waitFor(() => {
      const turnCall = spy.invokes.find((i) => i.channel === 'session.runTurn');
      expect(turnCall).toBeTruthy();
      assertDefined(turnCall, 'session.runTurn invoke');
      expect((turnCall.args as { prompt: string }).prompt).toBe('hello from focus');
      expect((turnCall.args as { workspaceId: string }).workspaceId).toBe(
        'ws-test',
      );
    });
  });

  it('uses Shift+Enter for a newline and Enter to send the multiline prompt', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i) as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: 'first line' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(spy.invokes.some((invoke) => invoke.channel === 'session.runTurn')).toBe(false);

    fireEvent.change(input, { target: { value: 'first line\nsecond line' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      const turnCall = spy.invokes.find((invoke) => invoke.channel === 'session.runTurn');
      expect(turnCall).toBeTruthy();
      assertDefined(turnCall, 'multiline session.runTurn invoke');
      expect((turnCall.args as { prompt: string }).prompt).toBe('first line\nsecond line');
    });
  });

  it('grows the mini-text textarea up to its bounded maximum height', async () => {
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i) as HTMLTextAreaElement;

    Object.defineProperty(input, 'scrollHeight', { configurable: true, value: 86 });
    fireEvent.change(input, { target: { value: 'first\nsecond\nthird' } });
    expect(input.style.height).toBe('86px');

    Object.defineProperty(input, 'scrollHeight', { configurable: true, value: 180 });
    fireEvent.change(input, { target: { value: 'first\nsecond\nthird\nfourth' } });
    expect(input.style.height).toBe('112px');
  });

  it('does not send Enter while an IME composition is active', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i) as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: 'composed text' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });

    expect(spy.invokes.some((invoke) => invoke.channel === 'session.runTurn')).toBe(false);
    expect(input.value).toBe('composed text');
  });

  it('shows a removable queue chip instead of starting a second concurrent turn', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i) as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: 'first prompt' } });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(chatStore.getChat('ws-test').activeTurnId).toBe('t-1'));

    // While a turn runs the round button is Stop, as on the desktop; Enter queues.
    fireEvent.change(input, { target: { value: 'queued prompt' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(spy.invokes.filter((invoke) => invoke.channel === 'session.runTurn')).toHaveLength(1);
    expect(screen.getByRole('status', { name: /1 queued message/i })).toBeTruthy();
    expect(await screen.findByText('queued prompt')).toBeTruthy();
    const remove = screen.getByRole('button', { name: /drop queued message/i });
    fireEvent.click(remove);
    expect(screen.queryByText('queued prompt')).toBeNull();
    expect(chatStore.getQueue('ws-test')).toHaveLength(0);
  });

  it('edits a queued message in a dialog, as the desktop does', async () => {
    installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i);
    act(() => {
      chatStore.dispatch('ws-test', { type: 'send_started', turnId: 't-running' });
      chatStore.enqueue('ws-test', 'queued prompt');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit queued message' }));
    const text = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    expect(text.value).toBe('queued prompt');
    fireEvent.change(text, { target: { value: 'edited prompt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(chatStore.getQueue('ws-test').map((turn) => turn.prompt)).toEqual(['edited prompt']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it('gets back a message its chat refused, and one held while the chat was away goes out by itself', async () => {
    const info = { providers: [{ name: 'claude-code', models: [] }], modes: ['default'] };
    const spy = installFakeApi({ sessionInfo: info });
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = (await screen.findByPlaceholderText(/message moxxy/i)) as HTMLTextAreaElement;

    act(() => composerDraftStore.giveBack('ws-test', [{ prompt: 'refused', attachments: [{ path: '/a.png', name: 'a.png' }] }]));
    expect(input.value).toBe('refused');
    expect(screen.getByText('a.png')).toBeTruthy();

    act(() => {
      chatStore.holdQueue('ws-test');
      chatStore.enqueue('ws-test', 'held');
    });
    await waitFor(() => expect(spy.invokes.filter((i) => i.channel === 'session.runTurn')).toHaveLength(1));
    expect(spy.invokes.find((i) => i.channel === 'session.runTurn')?.args).toMatchObject({ prompt: 'held' });
  });

  it('still has what was written, texts and files, after the person went back to the pet', async () => {
    installFakeApi();
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    await screen.findByPlaceholderText(/message moxxy/i);
    act(() => composerDraftStore.giveBack('ws-test', [{ prompt: 'not sent', attachments: [{ path: '/a.png', name: 'a.png' }] }]));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: /^text$/i }));

    expect(await screen.findByDisplayValue('not sent')).toBeTruthy();
    expect(screen.getByText('a.png')).toBeTruthy();
  });

  it('aborts the current turn from mini-text through the canonical session action', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = await screen.findByPlaceholderText(/message moxxy/i);

    fireEvent.change(input, { target: { value: 'long running task' } });
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(chatStore.getChat('ws-test').activeTurnId).toBe('t-1'));

    fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));

    await waitFor(() => {
      const abort = spy.invokes.find((invoke) => invoke.channel === 'session.abortTurn');
      expect(abort?.args).toEqual({ workspaceId: 'ws-test', turnId: 't-1' });
    });
  });

  it('pasting an image in mini-text stages a preview attachment and enables image-only send', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    const input = await screen.findByPlaceholderText(/message moxxy/i);
    pasteImage(input);

    await waitFor(() => {
      expect(spy.invokes.some((i) => i.channel === 'session.saveImageAttachment')).toBe(true);
      expect(screen.getByRole('button', { name: /preview screen\.png/i })).toBeTruthy();
    });

    const send = screen.getByRole('button', { name: /^send$/i }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
  });

  it('sends staged mini-text image attachments and clears them after submit', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    const input = await screen.findByPlaceholderText(/message moxxy/i);
    pasteImage(input);
    await screen.findByRole('button', { name: /preview screen\.png/i });

    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));

    await waitFor(() => {
      const turnCall = spy.invokes.find((i) => i.channel === 'session.runTurn');
      expect(turnCall).toBeTruthy();
      assertDefined(turnCall, 'session.runTurn invoke');
      expect((turnCall.args as { attachments?: ReadonlyArray<{ path: string; name: string }> }).attachments).toEqual([
        { path: '/tmp/moxxy-focus/screen.png', name: 'screen.png' },
      ]);
    });
    expect(screen.queryByRole('button', { name: /preview screen\.png/i })).toBeNull();
  });

  it('opens and removes staged mini-text image previews without leaving the panel', async () => {
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    const input = await screen.findByPlaceholderText(/message moxxy/i);
    pasteImage(input);
    const preview = await screen.findByRole('button', { name: /preview screen\.png/i });

    fireEvent.click(preview);
    expect(await screen.findByRole('dialog', { name: /screen\.png/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /close image preview/i }));

    fireEvent.click(screen.getByRole('button', { name: /remove screen\.png/i }));
    expect(screen.queryByRole('button', { name: /preview screen\.png/i })).toBeNull();
    expect(screen.getByPlaceholderText(/message moxxy/i)).toBeTruthy();
  });

  it('uses the persisted mini-text size when opening the text panel', async () => {
    const spy = installFakeApi({ focusMiniTextSize: { width: 720, height: 620 } });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    await waitFor(() => {
      const resize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width?: number; height?: number }).width === 720 &&
          (i.args as { width?: number; height?: number }).height === 620,
      );
      expect(resize).toBeTruthy();
    });
  });

  it('debounces mini-text resize persistence through desktop prefs', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    await screen.findByPlaceholderText(/message moxxy/i);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 });
    fireEvent(window, new Event('resize'));

    await waitFor(() => {
      const update = spy.invokes.find(
        (i) =>
          i.channel === 'prefs.update' &&
          (i.args as { focusMiniTextSize?: { width: number; height: number } }).focusMiniTextSize
            ?.width === 900,
      );
      expect(update).toBeTruthy();
      assertDefined(update, 'prefs.update invoke');
      expect(update.args).toMatchObject({ focusMiniTextSize: { width: 900, height: 700 } });
    });
  });

  it('a runner.event flowing into chatStore surfaces in mini-text latest line', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    // Simulate the runner streaming an assistant_chunk event — this
    // is what bindWindow's SessionDriver delivers to the focus
    // window when the main window sends a turn.
    spy.emit('runner.turn.started', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-incoming'),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(9, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-incoming'),
        text: 'Question from the main window',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-incoming',
        seq: 10,
        ts: 10,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-incoming',
        delta: 'response from the main window',
      } as MoxxyEvent,
    });

    expect(chatStore.getChat('ws-test')).toMatchObject({
      activeTurnId: 't-incoming',
      streamingText: 'response from the main window',
    });
    await waitFor(() => {
      expect(screen.getByText(/response from the main window/i)).toBeTruthy();
    });
  });

  it('tells the host which chat it shows, so that chat keeps its process', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);
    const report = { channel: 'window.chats', args: { window: 'focus', shown: 'ws-test', waiting: [] } };
    await waitFor(() => expect(spy.invokes).toContainEqual(report));
  });

  it('recovers a main-chat task that started before Focus mounted', async () => {
    const turnId = asTurnId('turn-started-in-main-before-focus');
    const spy = installFakeApi({
      activeTurnId: turnId,
      historyEvents: [
        event(1, {
          type: 'user_prompt',
          source: 'user',
          turnId,
          text: 'Generate the PDF from the main chat',
        }),
        event(2, {
          type: 'tool_call_requested',
          source: 'model',
          turnId,
          callId: asToolCallId('call-main-before-focus'),
          name: 'Write',
          input: { file_path: 'report.pdf' },
        }),
      ],
    });
    render(<FocusWidget />);

    const status = await screen.findByRole('status', { name: /current task/i });
    expect(status).toHaveTextContent('Generate the PDF from the main chat');

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const liveRow = await screen.findByRole('button', { name: /Writing report\.pdf/ });
    expect(liveRow).toHaveAttribute('aria-expanded', 'false');
    expect(within(liveRow).getByRole('status')).toHaveTextContent('Writing report.pdf');

    act(() => {
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(3, {
          type: 'assistant_message',
          source: 'model',
          turnId,
          content: 'The PDF is ready.',
          stopReason: 'end_turn',
        }),
      });
      spy.emit('runner.turn.complete', {
        workspaceId: 'ws-test',
        turnId,
        error: null,
      });
    });

    await waitFor(() => expect(liveRow).not.toBeInTheDocument());
    expect(screen.getByText('The PDF is ready.')).toBeVisible();
  });

  it('renders the latest assistant message as Markdown, not raw text', async () => {
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    chatStore.dispatch('ws-test', {
      type: 'send_started',
      turnId: asTurnId('t-md'),
    });
    chatStore.dispatch('ws-test', {
      type: 'event',
      event: event(1, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-md'),
        text: 'Fetch the newest page',
      }),
    });
    chatStore.dispatch('ws-test', {
      type: 'event',
      event: {
        type: 'assistant_chunk',
        turnId: 't-md',
        delta: 'Fetched the **newest** page\n\n```ts\nconst answer = 42;\n```',
      } as never,
    });

    expect(chatStore.getChat('ws-test')).toMatchObject({
      activeTurnId: 't-md',
      streamingText: 'Fetched the **newest** page\n\n```ts\nconst answer = 42;\n```',
    });
    // The `**newest**` must render as a <strong>, not literal asterisks —
    // this is the fix for the mini-text showing raw markdown on one line.
    await waitFor(() => {
      expect(screen.getByText('newest').tagName).toBe('STRONG');
      expect(screen.getByText('const answer = 42;').tagName).toBe('CODE');
    });
  });

  it('offers a web link in the default browser only, since the Mini Chat has no Moxxy browser', async () => {
    installFakeApi({
      historyEvents: [
        event(1, { type: 'user_prompt', turnId: 't-link', source: 'user', text: 'Where are the docs?' } as never),
        event(2, {
          type: 'assistant_message',
          turnId: 't-link',
          source: 'model',
          content: 'See [docs](https://example.com/docs).',
          stopReason: 'end_turn',
        } as never),
      ],
    });
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    fireEvent.click(await screen.findByRole('link', { name: 'docs' }));

    const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual(['Open in browser', 'Copy link']);
  });

  it('renders canonical tool activity in mini chat and exposes its details', async () => {
    installFakeApi({
      historyEvents: [
        event(1, {
          type: 'user_prompt',
          turnId: 't-tool-detail',
          source: 'user',
          text: 'Inspect the project',
        } as never),
        event(2, {
          type: 'tool_call_requested',
          turnId: 't-tool-detail',
          source: 'model',
          callId: 'call-read-1',
          name: 'Read',
          input: { file_path: 'src/app.ts' },
        } as never),
        event(3, {
          type: 'tool_result',
          turnId: 't-tool-detail',
          source: 'tool',
          callId: 'call-read-1',
          ok: true,
          output: 'export const ready = true;',
        } as never),
      ],
    });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    const activity = await screen.findByRole('button', { name: /read/i });
    expect(activity.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(activity);
    expect(screen.getAllByText(/src\/app\.ts/i)).not.toHaveLength(0);
    expect(screen.getByText(/export const ready = true/i)).toBeTruthy();
  });

  it('shows an inactive assistant preview bubble and opens mini-text when the pet is clicked', async () => {
    const spy = installFakeApi({ activeTurnId: 't-preview' });
    render(<FocusWidget />);

    spy.emit('runner.turn.started', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-preview'),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(19, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-preview'),
        text: 'Question while collapsed',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-preview',
        seq: 20,
        ts: 20,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-preview',
        delta: 'live reply while collapsed',
      } as MoxxyEvent,
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open latest reply/i }))
        .toHaveTextContent(/live reply while collapsed/i);
    });

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));

    // The turn is still running, so the field offers to queue, as on the desktop.
    await waitFor(() => {
      expect(screen.getByPlaceholderText('Queue a follow-up…')).toBeTruthy();
    });
    expect(screen.getByText(/live reply while collapsed/i)).toBeTruthy();
  });

  it('opens mini-text when the inactive reply bubble is clicked', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('runner.turn.started', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-preview-click'),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(20, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-preview-click'),
        text: 'Question behind the clickable reply',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-preview-click',
        seq: 21,
        ts: 21,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: asTurnId('t-preview-click'),
        delta: 'clickable preview reply',
      } as MoxxyEvent,
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(22, {
        type: 'assistant_message',
        source: 'model',
        turnId: asTurnId('t-preview-click'),
        content: 'clickable preview reply',
        stopReason: 'end_turn',
      }),
    });
    spy.emit('runner.turn.complete', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-preview-click'),
      error: null,
    });

    const previewButton = await screen.findByRole('button', {
      name: /open latest reply/i,
    });
    fireEvent.click(previewButton);

    expect(await screen.findByPlaceholderText(/message moxxy|no active workspace/i)).toBeTruthy();
    expect(screen.getByText(/question behind the clickable reply/i)).toBeTruthy();
    expect(screen.getByText(/clickable preview reply/i)).toBeTruthy();
  });

  it('opens mini-text from a reply bubble while Voice Mode is active', async () => {
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => ({ stop: vi.fn(), cancel: vi.fn() }),
      },
    });
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(await screen.findByRole('button', { name: /start voice mode/i }));
    await screen.findByRole('button', { name: /end voice mode/i });

    spy.emit('runner.turn.started', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-voice-preview-click'),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(22, {
        type: 'user_prompt',
        source: 'user',
        turnId: asTurnId('t-voice-preview-click'),
        text: 'Voice question behind the reply',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(23, {
        type: 'assistant_chunk',
        turnId: asTurnId('t-voice-preview-click'),
        delta: 'Voice reply opens the mini chat',
      }),
    });
    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: event(24, {
        type: 'assistant_message',
        source: 'model',
        turnId: asTurnId('t-voice-preview-click'),
        content: 'Voice reply opens the mini chat',
        stopReason: 'end_turn',
      }),
    });
    spy.emit('runner.turn.complete', {
      workspaceId: 'ws-test',
      turnId: asTurnId('t-voice-preview-click'),
      error: null,
    });

    fireEvent.click(await screen.findByRole('button', { name: /open latest reply/i }));

    expect(await screen.findByPlaceholderText(/message moxxy|no active workspace/i)).toBeTruthy();
    expect(screen.getByText(/voice question behind the reply/i)).toBeTruthy();
    expect(screen.getByText(/voice reply opens the mini chat/i)).toBeTruthy();
  });

  it('shows assistant preview above the active controls', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-active-preview',
        seq: 22,
        ts: 22,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-active-preview',
        delta: 'reply while controls are open',
      } as MoxxyEvent,
    });

    expect(await screen.findByRole('button', { name: /open latest reply/i }))
      .toHaveTextContent(/reply while controls are open/i);
    expect(screen.getByRole('button', { name: /^text$/i })).toBeTruthy();

    await waitFor(() => {
      const previewResize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width: number; height: number }).height === 190,
      );
      expect(previewResize).toBeTruthy();
      assertDefined(previewResize, 'focus.resize preview invoke');
      expect(previewResize.args).toMatchObject({ verticalAnchor: 'bottom' });
    });
  });

  it('keeps long assistant preview text scrollable instead of truncating it', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-scrollable-preview',
        seq: 23,
        ts: 23,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-scrollable-preview',
        delta:
          'To jest długa odpowiedź do dymku focus mode, która ma wystarczająco dużo tekstu, żeby przekroczyć kilka linii i wymusić przewijanie w obrębie samego dymku zamiast ucinania treści po kilku zdaniach. Finalny fragment do przewijania musi nadal być dostępny w treści.',
      } as MoxxyEvent,
    });

    const previewButton = await screen.findByRole('button', {
      name: /open latest reply/i,
    });
    expect(previewButton.textContent).toContain('Finalny fragment do przewijania');
    expect(previewButton.textContent?.endsWith('...')).toBe(false);
    expect(previewButton.style.maxHeight).toBe('84px');
    expect(previewButton.style.overflowY).toBe('auto');
  });

  it('reserves enough window height for a three-line inactive preview', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-preview-height',
        seq: 24,
        ts: 24,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-preview-height',
        delta:
          'Tak — jest kilka sensownych sposobów na tworzenie napisów w locie, zależnie od tego, czy chodzi Ci o szybki podgląd czy finalny eksport.',
      } as MoxxyEvent,
    });

    expect(await screen.findByRole('button', { name: /open latest reply/i }))
      .toHaveTextContent(/tworzenie napisów/i);

    await waitFor(() => {
      const previewResize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width: number; height: number }).height === 190,
      );
      expect(previewResize).toBeTruthy();
      assertDefined(previewResize, 'focus.resize preview invoke');
      expect(previewResize.args).toMatchObject({ verticalAnchor: 'bottom' });
    });
  });

  it('keeps the inactive preview window size stable while assistant chunks stream', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    const latestPreviewDimensions = (): { width: number; height: number } | undefined => {
      const resize = spy.invokes.findLast((invoke) => {
        if (invoke.channel !== 'focus.resize') return false;
        const args = invoke.args as { width?: unknown; height?: unknown };
        return (
          typeof args.width === 'number' &&
          typeof args.height === 'number' &&
          args.height > 104
        );
      });
      if (!resize) return undefined;
      const args = resize.args as { width: number; height: number };
      return { width: args.width, height: args.height };
    };

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-preview-1',
        seq: 21,
        ts: 21,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-preview-size',
        delta: 'first live chunk',
      } as MoxxyEvent,
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open latest reply/i }))
        .toHaveTextContent(/first live chunk/i);
    });

    let dimensionsAfterFirstPreview: { width: number; height: number } | undefined;
    await waitFor(() => {
      dimensionsAfterFirstPreview = latestPreviewDimensions();
      expect(dimensionsAfterFirstPreview).toBeDefined();
    });
    assertDefined(dimensionsAfterFirstPreview, 'first inactive preview dimensions');

    spy.emit('runner.event', {
      workspaceId: 'ws-test',
      event: {
        id: 'e-preview-2',
        seq: 22,
        ts: 22,
        sessionId: 's-test',
        type: 'assistant_chunk',
        turnId: 't-preview-size',
        delta: ' and second live chunk',
      } as MoxxyEvent,
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /open latest reply/i }))
        .toHaveTextContent(/first live chunk and second live chunk/i);
    });

    expect(latestPreviewDimensions()).toEqual(dimensionsAfterFirstPreview);
  });

  it('shows the active task above Moxxy and keeps the native window bottom-anchored', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-focus-task'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(30, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-focus-task'),
          text: 'Dodaj dymek aktywnego zadania nad Moxxy',
        }),
      });
    });

    const status = await screen.findByRole('status', { name: /current task/i });
    expect(status).toHaveTextContent('Moxxy');
    expect(status).toHaveTextContent('Dodaj dymek aktywnego zadania nad Moxxy');

    await waitFor(() => {
      const resize = spy.invokes.find(
        (invoke) => invoke.channel === 'focus.resize'
          && (invoke.args as { height?: number }).height === 190,
      );
      expect(resize).toBeTruthy();
      assertDefined(resize, 'focus.resize task bubble invoke');
      expect(resize.args).toMatchObject({ verticalAnchor: 'bottom' });
    });
  });

  it('lets the user hide and restore task bubbles without ending the turn', async () => {
    const spy = installFakeApi({ activeTurnId: 'turn-hide-task' });
    render(<FocusWidget />);

    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-hide-task'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(31, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-hide-task'),
          text: 'Keep this task running',
        }),
      });
    });

    await screen.findByText('Keep this task running');
    fireEvent.click(screen.getByRole('button', { name: /hide task status/i }));

    expect(screen.queryByText('Keep this task running')).toBeNull();
    const restore = screen.getByRole('button', { name: /show task status/i });
    expect(restore.getAttribute('style')).not.toContain('position: absolute');
    expect(restore.parentElement?.style.flexDirection).toBe('row');
    expect(chatStore.getChat('ws-test').activeTurnId).toBe('turn-hide-task');

    await waitFor(() => {
      expect(spy.invokes.some((invoke) => (
        invoke.channel === 'focus.resize'
        && Number((invoke.args as { width?: number; height?: number }).width) > 84
        && (invoke.args as { width?: number; height?: number }).height === 104
      ))).toBe(true);
    });

    fireEvent.click(restore);
    expect(await screen.findByText('Keep this task running')).toBeTruthy();
  });

  it('keeps the inactive restore control inward when Focus is docked on the left', async () => {
    const spy = installFakeApi({
      activeTurnId: 'turn-left-restore',
      horizontalAnchor: 'left',
    });
    render(<FocusWidget />);

    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-left-restore'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(35, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-left-restore'),
          text: 'Keep restore control inward',
        }),
      });
    });

    await screen.findByText('Keep restore control inward');
    fireEvent.click(screen.getByRole('button', { name: /hide task status/i }));

    const restore = screen.getByRole('button', { name: /show task status/i });
    await waitFor(() => expect(restore.parentElement?.style.flexDirection).toBe('row-reverse'));
    expect(spy.invokes.some((invoke) => (
      invoke.channel === 'focus.resize'
      && (invoke.args as { width?: number; height?: number }).width === 120
      && (invoke.args as { width?: number; height?: number }).height === 104
    ))).toBe(true);
  });

  it('keeps the active restore arrow above Moxxy and outside the action bar', async () => {
    const spy = installFakeApi({ activeTurnId: 'turn-active-restore' });
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-active-restore'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(36, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-active-restore'),
          text: 'Keep the active restore control near Moxxy',
        }),
      });
    });

    await screen.findByText('Keep the active restore control near Moxxy');
    fireEvent.click(screen.getByRole('button', { name: /hide task status/i }));

    const restore = screen.getByRole('button', { name: /show task status/i });
    const restoreDock = screen.getByTestId('focus-active-restore-dock');
    const actions = screen.getByTestId('focus-active-actions');
    expect(restoreDock).toContainElement(restore);
    expect(actions).not.toContainElement(restore);
    expect(restoreDock.getAttribute('style')).toContain('position: absolute');
    expect(restoreDock.getAttribute('style')).toContain('top: 0');

    await waitFor(() => {
      expect(spy.invokes.some((invoke) => (
        invoke.channel === 'focus.resize'
        && (invoke.args as { height?: number }).height === 126
      ))).toBe(true);
    });
  });

  it('places the main-window action before the close action', async () => {
    installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    const actions = screen.getByTestId('focus-active-actions');
    const openMain = within(actions).getByRole('button', { name: /open main window/i });
    const close = within(actions).getByRole('button', { name: /close focus mode/i });

    expect(openMain.nextElementSibling).toBe(close);
  });

  it('lets the user dismiss a final reply with X without restoring the completed task', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-final-reply'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(40, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-final-reply'),
          text: 'Finish this task',
        }),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(41, {
          type: 'assistant_chunk',
          turnId: asTurnId('turn-final-reply'),
          delta: 'The task is complete.',
        }),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(42, {
          type: 'assistant_message',
          source: 'model',
          turnId: asTurnId('turn-final-reply'),
          content: 'The task is complete.',
          stopReason: 'end_turn',
        }),
      });
      spy.emit('runner.turn.complete', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-final-reply'),
        error: null,
      });
    });

    expect(await screen.findByText('The task is complete.')).toBeTruthy();
    const dismiss = screen.getByRole('button', { name: /dismiss latest reply/i });
    expect(dismiss.getAttribute('style')).toContain('top: 10px');
    expect(dismiss.getAttribute('style')).not.toContain('bottom:');
    fireEvent.click(dismiss);

    expect(screen.queryByText('The task is complete.')).toBeNull();
    expect(screen.queryByText('Finish this task')).toBeNull();
    expect(screen.queryByRole('button', { name: /show task status/i })).toBeNull();
  });

  it('keeps required user decisions visible while ordinary task bubbles are hidden', async () => {
    const spy = installFakeApi({ activeTurnId: 'turn-hidden-task-ask' });
    render(<FocusWidget />);

    act(() => {
      spy.emit('runner.turn.started', {
        workspaceId: 'ws-test',
        turnId: asTurnId('turn-hidden-task-ask'),
      });
      spy.emit('runner.event', {
        workspaceId: 'ws-test',
        event: event(32, {
          type: 'user_prompt',
          source: 'user',
          turnId: asTurnId('turn-hidden-task-ask'),
          text: 'Run the required command',
        }),
      });
    });

    await screen.findByText('Run the required command');
    fireEvent.click(screen.getByRole('button', { name: /hide task status/i }));
    act(() => spy.emit('ask.request', permissionAsk('ask-visible-over-hidden-task')));

    expect(await screen.findByRole('group', { name: /approval required/i })).toBeTruthy();
    expect(screen.getByText(/pnpm build/i)).toBeTruthy();
  });

  it('shows a pending permission as an inactive focus toast and answers from it', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('ask.request', permissionAsk('ask-focus-toast'));

    await screen.findByRole('group', { name: /approval required/i });
    expect(screen.getByText('Bash needs your approval')).toBeTruthy();
    expect(screen.getByText(/pnpm build/i)).toBeTruthy();

    await waitFor(() => {
      const askResize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width: number; height: number }).width >= 520,
      );
      expect(askResize).toBeTruthy();
      assertDefined(askResize, 'focus.resize ask invoke');
      expect((askResize.args as { height: number }).height).toBeGreaterThanOrEqual(130);
    });

    fireEvent.click(screen.getByRole('button', { name: /^allow once$/i }));

    await waitFor(() => {
      const respond = spy.invokes.find((i) => i.channel === 'ask.respond');
      expect(respond).toBeTruthy();
      assertDefined(respond, 'ask.respond invoke');
      expect(respond.args).toEqual({
        requestId: 'ask-focus-toast',
        response: { mode: 'allow' },
      });
    });
  });

  it('keeps the inactive sidecar gutter transparent behind permission cards', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('ask.request', permissionAsk('ask-focus-transparent-gutter'));

    const card = await screen.findByRole('group', { name: /approval required/i });
    expect(card.parentElement?.style.backgroundColor).toBe('transparent');
    expect(focusStyle.inactiveRootWithPreview).toMatchObject({
      background: 'transparent',
    });
  });

  it('renders permission body markdown instead of showing raw markdown markers', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('ask.request', {
      ...permissionAsk('ask-focus-markdown'),
      tool: {
        name: 'Bash',
        description: 'Run **trusted checks** before continuing.\n\n- Verify build output',
        input: { command: 'pnpm build' },
      },
    });

    const card = await screen.findByRole('group', { name: /approval required/i });
    expect(card.textContent).not.toContain('**trusted checks**');
    expect(within(card).getByText('trusted checks').tagName.toLowerCase()).toBe('strong');
    expect(within(card).getByText('Verify build output').closest('li')).toBeTruthy();
  });

  it('keeps a pending permission visible inside mini-text until it is answered', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    spy.emit('ask.request', permissionAsk('ask-focus-mini'));

    await screen.findByRole('group', { name: /approval required/i });
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/message moxxy|no active workspace/i)).toBeTruthy();
    });
    expect(screen.getByRole('group', { name: /approval required/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /always allow/i }));

    await waitFor(() => {
      const respond = spy.invokes.find((i) => i.channel === 'ask.respond');
      expect(respond).toBeTruthy();
      assertDefined(respond, 'ask.respond invoke');
      expect(respond.args).toEqual({
        requestId: 'ask-focus-mini',
        response: { mode: 'allow_always' },
      });
    });
  });

  it('reserves enough active-toast height for permission details and action buttons', async () => {
    const spy = installFakeApi();
    render(<FocusWidget />);

    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    spy.emit('ask.request', {
      ...permissionAsk('ask-focus-tall-toast'),
      tool: {
        name: 'nutrition_search_usda',
        description:
          'Search USDA FoodData Central for generic ingredients and return verified nutrition data.',
        input: {
          query: 'chicken breast cooked roasted skinless with rice and vegetables',
          pageSize: 3,
        },
      },
    });

    await screen.findByRole('group', { name: /approval required/i });
    expect(screen.getByRole('button', { name: /^deny$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^allow once$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /always allow/i })).toBeTruthy();

    await waitFor(() => {
      const askResize = spy.invokes.find(
        (i) =>
          i.channel === 'focus.resize' &&
          (i.args as { width: number; height: number }).width >= 600,
      );
      expect(askResize).toBeTruthy();
      assertDefined(askResize, 'focus.resize ask invoke');
      expect((askResize.args as { height: number }).height).toBeGreaterThanOrEqual(210);
    });
  });

});

describe('FocusWidget Mini Chat is the desktop composer', () => {
  async function openMiniChat(): Promise<HTMLTextAreaElement> {
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    return (await screen.findByPlaceholderText('Message Moxxy…')) as HTMLTextAreaElement;
  }

  it('types into the same card and field as the desktop, with no look of its own', async () => {
    installFakeApi();
    render(<FocusWidget />);
    const input = await openMiniChat();

    expect(input).toHaveClass('cmdbar__ta');
    expect(input.closest('.cmdbar__card')).not.toBeNull();
    expect(input.style.background).toBe('');
    expect(input.style.border).toBe('');
  });

  it('sends with the desktop send button, which is Stop while a turn runs', async () => {
    installFakeApi();
    render(<FocusWidget />);
    const input = await openMiniChat();

    const send = screen.getByTestId('composer-send');
    expect(send).toHaveClass('composer-send');
    expect(send).toBeDisabled();

    fireEvent.change(input, { target: { value: 'long running task' } });
    fireEvent.click(send);
    await waitFor(() => expect(chatStore.getChat('ws-test').activeTurnId).toBe('t-1'));

    expect(screen.getByTestId('composer-abort')).toHaveAccessibleName('Stop');
    expect(screen.queryByTestId('composer-send')).toBeNull();
    expect(input.placeholder).toBe('Queue a follow-up…');
  });

  it('says the mode and auto-approve of the session above the field', async () => {
    installFakeApi({
      sessionInfo: { modes: ['default', 'plan'], activeMode: 'plan', autoApprove: true },
    });
    render(<FocusWidget />);
    const input = await openMiniChat();

    expect(await screen.findByTestId('composer-mode')).toHaveTextContent('Plan mode · read-only');
    expect(screen.getByTestId('composer-auto-approve')).toHaveTextContent('Auto-approve on');
    await waitFor(() => expect(input.placeholder).toBe('Describe what to plan…'));
  });

  it('follows a switch made on another surface', async () => {
    const info: Record<string, unknown> = { modes: ['default', 'plan'], activeMode: 'default' };
    const spy = installFakeApi({ sessionInfo: info });
    render(<FocusWidget />);
    await openMiniChat();
    expect(screen.queryByTestId('composer-auto-approve')).toBeNull();

    info.activeMode = 'plan';
    act(() => {
      spy.emit('session.info.changed', { workspaceId: 'ws-test' });
      spy.emit('session.autoApprove.changed', { workspaceId: 'ws-test', enabled: true });
    });

    expect(await screen.findByTestId('composer-auto-approve')).toBeTruthy();
    expect(screen.getByTestId('composer-mode')).toHaveTextContent('Plan mode');
  });

  it('leaves a mode from its chip through the session', async () => {
    const spy = installFakeApi({
      sessionInfo: { modes: ['default', 'plan'], activeMode: 'plan' },
    });
    render(<FocusWidget />);
    await openMiniChat();

    fireEvent.click(await screen.findByRole('button', { name: 'Back to Default mode' }));

    await waitFor(() => {
      const call = spy.invokes.find((invoke) => invoke.channel === 'session.setMode');
      expect(call?.args).toEqual({ workspaceId: 'ws-test', mode: 'default' });
    });
  });

  it('names its header controls in tooltips, like the desktop header', async () => {
    installFakeApi();
    render(<FocusWidget />);
    await openMiniChat();

    expect(screen.getByRole('button', { name: 'Back' })).toHaveAttribute('data-tip', 'Back');
    expect(screen.getByRole('button', { name: 'Open main window' })).toHaveAttribute(
      'data-tip',
      'Open main window',
    );
  });
});

describe('FocusWidget Mini Chat voice conversation', () => {
  async function openMiniChat(): Promise<void> {
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    await screen.findByPlaceholderText('Message Moxxy…');
  }

  /** The microphone is the machine's, so it is the one thing stood in for. */
  function installMicrophone(): { readonly cancel: ReturnType<typeof vi.fn> } {
    const cancel = vi.fn();
    configurePlatform({
      audioCapture: {
        isSupported: () => true,
        start: async () => ({ stop: vi.fn(), cancel }),
      },
    });
    return { cancel };
  }

  it('offers the conversation in its header, named as the desktop header names it', async () => {
    installFakeApi();
    render(<FocusWidget />);
    await openMiniChat();

    const call = await screen.findByRole('button', { name: 'Start voice conversation' });
    expect(call).toHaveAttribute('data-tip', 'Voice conversation');
    expect(call).toHaveAttribute('aria-pressed', 'false');
    expect(call).toHaveClass('composer-btn');
    expect(call.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'phone');
  });

  it('starts the conversation without leaving the Mini Chat, and ends it from the same place', async () => {
    const microphone = installMicrophone();
    installFakeApi();
    render(<FocusWidget />);
    await openMiniChat();

    fireEvent.click(await screen.findByRole('button', { name: 'Start voice conversation' }));

    const end = await screen.findByRole('button', { name: 'End voice conversation' });
    expect(end).toHaveAttribute('aria-pressed', 'true');
    expect(end).toHaveAttribute('data-tone', 'live');
    expect(end).toHaveAttribute('data-tip', 'End voice conversation');
    expect(end.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'phone-down');
    expect(screen.getByPlaceholderText('Message Moxxy…')).toBeTruthy();
    expect(screen.getByRole('status', { name: /^voice mode:/i })).toBeTruthy();

    fireEvent.click(end);

    await waitFor(() => expect(microphone.cancel).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Start voice conversation' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Message Moxxy…')).toBeTruthy();
  });

  it('keeps the brand mark in the middle, with the controls on either side of it', async () => {
    installFakeApi();
    render(<FocusWidget />);
    await openMiniChat();

    const call = await screen.findByRole('button', { name: 'Start voice conversation' });
    const header = call.closest('header');
    assertDefined(header, 'the Mini Chat header');
    const [left, title, right] = Array.from(header.children);
    expect(within(left as HTMLElement).getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(within(title as HTMLElement).getByRole('img', { name: 'moxxy' })).toBeTruthy();
    const controls = within(right as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(controls).toEqual(['Start voice conversation', 'Open main window']);
    expect(header.style.gridTemplateColumns).toBe('1fr auto 1fr');
  });

  it('has no call button where a conversation cannot be held', async () => {
    const spy = installFakeApi({ activeSynthesizer: 'elevenlabs', localVoiceInstalled: false });
    render(<FocusWidget />);
    await openMiniChat();

    await waitFor(() => {
      expect(spy.invokes.some((invoke) => invoke.channel === 'voice.isLocalVoiceInstalled')).toBe(true);
    });
    expect(screen.queryByRole('button', { name: 'Start voice conversation' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open main window' })).toBeTruthy();
  });
});

describe('FocusWidget Mini Chat slash menu', () => {
  const sessionInfo = {
    modes: ['default', 'plan', 'goal', 'research'],
    activeMode: 'default',
    skills: [
      { id: 'builtin/browser', name: 'browser', label: 'Moxxy Browser', aliases: ['moxxy_browser'], description: 'Drive the in-window browser' },
    ],
    commands: [
      { name: 'compact', description: 'Summarize older turns' },
      { name: 'vault', description: 'Store a secret' },
      { name: 'workflows', description: 'List and run workflows', aliases: ['workflow'] },
    ],
  };

  async function openMiniChat(options: FakeApiOptions = {}): Promise<{ readonly spy: IpcSpy; readonly input: HTMLTextAreaElement }> {
    const spy = installFakeApi({ sessionInfo, ...options });
    render(<FocusWidget />);
    fireEvent.click(screen.getByRole('button', { name: /click to expand/i }));
    fireEvent.click(screen.getByRole('button', { name: /^text$/i }));
    const input = (await screen.findByPlaceholderText('Message Moxxy…')) as HTMLTextAreaElement;
    await waitFor(() => expect(spy.invokes.some((invoke) => invoke.channel === 'session.info')).toBe(true));
    return { spy, input };
  }

  const type = (input: HTMLTextAreaElement, value: string): boolean =>
    fireEvent.change(input, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
  const enter = (input: HTMLTextAreaElement): boolean => fireEvent.keyDown(input, { key: 'Enter' });
  const menu = (): Promise<HTMLElement> => screen.findByRole('listbox', { name: 'Modes, skills and actions' });
  const sent = (spy: IpcSpy, channel: string): unknown[] =>
    spy.invokes.filter((invoke) => invoke.channel === channel).map((invoke) => invoke.args);

  it('opens on a slash with the same modes, skills and actions as the desktop composer', async () => {
    const { input } = await openMiniChat();

    type(input, '/');

    const text = (await menu()).textContent ?? '';
    for (const word of ['Modes', 'Plan', 'Research', 'Skills', 'Moxxy Browser', 'Actions', 'Compact', 'Auto-approve']) {
      expect(text).toContain(word);
    }
  });

  it('switches the mode of the session, and says so above the field', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/pl');
    await menu();
    enter(input);

    await waitFor(() => expect(sent(spy, 'session.setMode')).toEqual([{ workspaceId: 'ws-test', mode: 'plan' }]));
    expect(input.value).toBe('');
    expect(sent(spy, 'session.runTurn')).toEqual([]);
    expect(await screen.findByTestId('composer-mode')).toHaveTextContent('Plan mode');
  });

  it('puts a skill in as its mention', async () => {
    const { input } = await openMiniChat();

    type(input, '/brow');
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Moxxy Browser/u }));

    expect(input.value).toBe('@moxxy_browser ');
  });

  it('starts a prompt in the mode a typed line names, once the mode is on', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/plan move the list to SQLite');
    enter(input);

    await waitFor(() => {
      const turn = sent(spy, 'session.runTurn')[0] as { prompt: string } | undefined;
      expect(turn?.prompt).toBe('move the list to SQLite');
    });
    const order = spy.invokes.map((invoke) => invoke.channel).filter((c) => c === 'session.setMode' || c === 'session.runTurn');
    expect(order).toEqual(['session.setMode', 'session.runTurn']);
    expect(input.value).toBe('');
  });

  /** The process of the chat went away: the next one starts in another mode. */
  it('puts the line back when the chat does not take its mode, instead of sending it in another one', async () => {
    const { spy, input } = await openMiniChat({ refuses: 'session.setMode' });

    type(input, '/plan move the list to SQLite');
    enter(input);

    await waitFor(() => expect(sent(spy, 'session.setMode')).toHaveLength(1));
    await waitFor(() => expect(input.value).toBe('/plan move the list to SQLite'));
    expect(sent(spy, 'session.runTurn')).toEqual([]);
  });

  it('arms a goal, and starts the run from the objective typed next', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/goal');
    await menu();
    enter(input);
    const armed = await screen.findByTestId('composer-goal-armed');
    expect(armed).toBeTruthy();
    expect(sent(spy, 'session.setMode')).toEqual([]);

    type(input, 'ship the redesign');
    enter(input);

    await waitFor(() => {
      const turn = sent(spy, 'session.runTurn')[0] as { prompt: string } | undefined;
      expect(turn?.prompt).toBe('ship the redesign');
    });
    expect(sent(spy, 'session.setMode')).toEqual([{ workspaceId: 'ws-test', mode: 'goal' }]);
    expect(screen.queryByTestId('composer-goal-armed')).toBeNull();
  });

  it('runs an action, and keeps one that needs words in the field to take them', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/comp');
    await menu();
    enter(input);
    await waitFor(() =>
      expect(sent(spy, 'session.runCommand')).toEqual([{ workspaceId: 'ws-test', name: 'compact', args: '' }]),
    );

    type(input, '/vault');
    await menu();
    enter(input);
    expect(input.value).toBe('/vault ');
    expect(sent(spy, 'session.runCommand')).toHaveLength(1);

    type(input, '/vault set KEY');
    enter(input);
    await waitFor(() =>
      expect(sent(spy, 'session.runCommand')[1]).toEqual({ workspaceId: 'ws-test', name: 'vault', args: 'set KEY' }),
    );
    expect(sent(spy, 'session.runTurn')).toEqual([]);
  });

  it('turns auto-approve on for the session', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/auto');
    await menu();
    enter(input);

    await waitFor(() =>
      expect(sent(spy, 'session.setAutoApprove')).toEqual([{ workspaceId: 'ws-test', enabled: true }]),
    );
    expect(await screen.findByTestId('composer-auto-approve')).toBeTruthy();
  });

  it('runs a workflow picked from the menu', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/daily');
    await screen.findByRole('option', { name: /daily-digest/u });
    enter(input);

    await waitFor(() =>
      expect(sent(spy, 'session.runCommand')).toEqual([{ workspaceId: 'ws-test', name: 'workflows', args: 'run daily-digest' }]),
    );
    expect(sent(spy, 'session.runTurn')).toEqual([]);
  });

  it('sends a path as the prompt it is', async () => {
    const { spy, input } = await openMiniChat();

    type(input, '/Users/me/notes.md explain this');
    enter(input);

    await waitFor(() => {
      const turn = sent(spy, 'session.runTurn')[0] as { prompt: string } | undefined;
      expect(turn?.prompt).toBe('/Users/me/notes.md explain this');
    });
  });
});
