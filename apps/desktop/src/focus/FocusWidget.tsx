/**
 * FocusWidget — the floating mini surface.
 *
 * Stages:
 *
 *   inactive    84×104  animated Moxxy pet. An active Voice Mode reserves
 *                       136px for the two radio-wave fans. Click → ACTIVE.
 *
 *   active     232×56   logo + voice + text + restore-main + close.
 *                       Mic button starts an in-place recording overlay
 *                       (spectrum visualiser fills the panel background).
 *                       Stopping the recording pops open the mini-text
 *                       panel so the transcript + answer are visible.
 *
 *   mini-text  380×440  scrollable, markdown transcript of the latest turn
 *                       + a composer. The user can drag the window edges to
 *                       resize it (the only stage that's edge-resizable).
 *
 * Resize is driven from here via the `focus.resize` IPC (size + whether
 * edge-resize is allowed); the main process applies it (focus-window.ts).
 *
 * Voice capture lives in this orchestrator (not in Active) so a recording
 * that's still transcribing survives the active → mini-text stage switch.
 *
 * The tile / action bar stay compact; current-task and reply copy is rendered
 * in a collapsible bubble above Moxxy. The native window stays bottom-anchored
 * so showing the bubble never makes the character jump on screen.
 */

import { useEffect, useRef, useState } from 'react';
import {
  api,
  ChatStoreBridge,
  ConnectionBridge,
  useActiveWorkspaceId,
  useChat,
  useConnection,
  useVoiceRecorder,
  type VoiceCallPhase,
} from '@moxxy/client-core';
import {
  FOCUS_PET_ACTIVE_RESTORE_LAYOUT,
  FOCUS_PET_ACTIVE_EXTRA_WIDTH,
  FOCUS_PET_BUBBLE_LAYOUT,
  FOCUS_PET_LAYOUT,
  FOCUS_PET_RESTORE_LAYOUT,
} from '@moxxy/desktop-ipc-contract';
import { Inactive } from './Inactive';
import { Active } from './Active';
import { MiniText } from './MiniText';
import { HeldMessages } from '../chat/held-messages/HeldMessages';
import { useHandOverOnClose } from '../chat/held-messages/hand-over';
import { useReportChats } from '../chat/held-messages/report-chats';
import { MoxxyBrowserContext } from '../chat/moxxy-browser-context';
import { useTheme } from '@/lib/useTheme';
import { useFocusTileGesture, type FocusTileHorizontalAnchor } from './useFocusTileGesture';
import { useInactiveReplyPreview } from './useInactiveReplyPreview';
import { useFocusAsk } from './useFocusAsk';
import {
  FOCUS_MINI_TEXT_DEFAULT_SIZE,
  useFocusMiniTextSize,
} from './useFocusMiniTextSize';
import { useDesktopVoiceCall } from '../voice-call/useDesktopVoiceCall';
import { useFocusVoiceMicrophoneHotkey } from '../voice-call/useVoiceMicrophoneShortcut';
import { deriveFocusAudioVisualization } from './focus-audio-visualization';
import { resolveFocusPetPhase } from './focus-pet-state';
import { useFocusTaskStatus } from './focus-task-status';
import { useFocusBubbleVisibility } from './useFocusBubbleVisibility';
import type { FocusPetBubbleContent } from './FocusPetBubble';

type Stage = 'inactive' | 'active' | 'mini-text';

// The compact bar always carries text, restore-main and close. Its base width
// is exactly those three controls plus the inset that clears the overlapping
// Moxxy mark. Full Voice Mode adds only the controls it actually renders.
const ACTIVE_BAR_BASE_WIDTH = 144;
const ACTIVE_ACTION_WIDTH = 36;
const INACTIVE_ASK_SIZE = { width: 588, height: 216 };
const ACTIVE_ASK_EXTRA_WIDTH = 500 + FOCUS_PET_ACTIVE_EXTRA_WIDTH;
const ASK_HEIGHT = 216;

const SIZE: Record<Stage, { width: number; height: number }> = {
  inactive: {
    width: FOCUS_PET_LAYOUT.collapsedWidth,
    height: FOCUS_PET_LAYOUT.collapsedHeight,
  },
  active: {
    width: ACTIVE_BAR_BASE_WIDTH + FOCUS_PET_ACTIVE_EXTRA_WIDTH,
    height: FOCUS_PET_LAYOUT.activeHeight,
  },
  // Taller default so a few lines of the latest message are readable
  // before the user even resizes; the panel scrolls + is drag-resizable.
  'mini-text': FOCUS_MINI_TEXT_DEFAULT_SIZE,
};

export function focusActiveWidth({
  hasTranscriber,
  voiceModeAvailable,
  voiceModeActive,
  voiceModePhase,
  voiceModeRetryAvailable,
}: {
  readonly hasTranscriber: boolean;
  readonly voiceModeAvailable: boolean;
  readonly voiceModeActive: boolean;
  readonly voiceModePhase: VoiceCallPhase;
  readonly voiceModeRetryAvailable: boolean;
}): number {
  if (!voiceModeActive) {
    const actionCount = Number(hasTranscriber) + Number(voiceModeAvailable);
    return ACTIVE_BAR_BASE_WIDTH + ACTIVE_ACTION_WIDTH * actionCount;
  }
  const voiceActionCount = voiceModePhase === 'error'
    ? 1 + Number(voiceModeRetryAvailable)
    : 3;
  return ACTIVE_BAR_BASE_WIDTH + ACTIVE_ACTION_WIDTH * voiceActionCount;
}

// ---- Top-level wrapper ---------------------------------------------------

export function FocusWidget(): JSX.Element {
  useTheme();
  useHandOverOnClose();
  useReportChats('focus');
  const workspaceId = useActiveWorkspaceId();
  return (
    // The Mini Chat's links open in the default browser: the Moxxy browser
    // lives in the main window, which may be closed.
    <MoxxyBrowserContext.Provider value={false}>
      <ConnectionBridge />
      <ChatStoreBridge />
      <HeldMessages />
      <Surface workspaceId={workspaceId} />
    </MoxxyBrowserContext.Provider>
  );
}

function Surface({
  workspaceId,
}: {
  readonly workspaceId: string | null;
}): JSX.Element {
  const [stage, setStage] = useState<Stage>('inactive');
  // Lifted from Active so the resize IPC knows whether to tighten
  // the panel before painting (no flicker on first activation).
  const [hasTranscriber, setHasTranscriber] = useState<boolean | null>(null);
  const [localVoiceInstalled, setLocalVoiceInstalled] = useState<boolean | null>(null);
  const [analyser, setAnalyser] = useState<unknown | null>(null);
  const [horizontalAnchor, setHorizontalAnchor] = useState<FocusTileHorizontalAnchor>('right');
  const chat = useChat(workspaceId);
  const connection = useConnection(workspaceId);
  const { preview, dismissPreview, pinPreview } = useInactiveReplyPreview({ stage, workspaceId });
  const ask = useFocusAsk(workspaceId);
  const askVisible = ask !== null;
  const chromePreview = askVisible ? null : preview;
  const ready = workspaceId !== null
    && connection.snapshot?.phase.phase === 'connected'
    && !chat.loading;
  const voiceCall = useDesktopVoiceCall({
    surface: 'focus',
    workspaceId: workspaceId ?? '',
    ready,
    chat,
    inputRequired: askVisible,
  });
  useFocusVoiceMicrophoneHotkey(voiceCall);
  const taskStatus = useFocusTaskStatus({
    events: chat.events,
    activeTurnId: chat.activeTurnId,
    sending: chat.sending,
    voiceModeActive: voiceCall.active,
    voiceModePhase: voiceCall.phase,
    activity: voiceCall.activity,
  });
  const bubbleKey = chromePreview
    ? `reply:${chromePreview.key}`
    : taskStatus
      ? `task:${taskStatus.key}`
      : null;
  const bubbleVisibility = useFocusBubbleVisibility(bubbleKey);
  const bubbleAvailable = chromePreview !== null || taskStatus !== null;
  let bubble: FocusPetBubbleContent | null = null;
  if (!askVisible && !bubbleVisibility.hidden) {
    if (chromePreview) {
      bubble = {
        kind: 'reply',
        title: voiceCall.active ? 'Voice Mode' : 'Moxxy',
        text: chromePreview.text,
        busy: false,
      };
    } else if (taskStatus) {
      bubble = {
        kind: 'task',
        title: taskStatus.title,
        text: taskStatus.text,
        busy: taskStatus.busy,
      };
    }
  }
  const bubbleVisible = bubble !== null;
  const bubbleRestoreVisible = !askVisible && bubbleVisibility.hidden && bubbleAvailable;
  const previousVoiceModeActive = useRef(false);
  const voiceModeAvailable = voiceCall.active || (
    localVoiceInstalled === true && hasTranscriber === true && ready
  );
  const baseActiveWidth = focusActiveWidth({
    hasTranscriber: hasTranscriber !== false,
    voiceModeAvailable,
    voiceModeActive: voiceCall.active,
    voiceModePhase: voiceCall.phase,
    voiceModeRetryAvailable: !voiceCall.localVoiceInstallRequired,
  });
  const activeWidth = baseActiveWidth;
  const inactiveVoiceWidthDelta = voiceCall.active
    ? FOCUS_PET_LAYOUT.voiceActiveCollapsedWidth - FOCUS_PET_LAYOUT.collapsedWidth
    : 0;
  const miniTextSize = useFocusMiniTextSize(stage === 'mini-text');
  const openBubble = (): void => {
    if (bubble?.kind === 'reply') pinPreview();
    setStage('mini-text');
  };
  const openInactive = (): void => {
    if (bubble?.kind === 'reply') {
      setStage('mini-text');
      return;
    }
    setStage('active');
  };
  const hideBubble = (): void => {
    if (bubble?.kind === 'reply') {
      dismissPreview();
      return;
    }
    bubbleVisibility.hide();
  };
  const tileGesture = useFocusTileGesture({
    onClick: openInactive,
    onPlacement: setHorizontalAnchor,
  });

  // Voice capture lives here, not in Active: when the user stops a
  // recording we switch to the mini-text stage (which unmounts Active),
  // and the in-flight transcription + send must keep running.
  const voice = useVoiceRecorder({
    ...(workspaceId ? { workspaceId } : {}),
    onTranscript: (text) => {
      if (workspaceId) void chat.send(text);
    },
    onAnalyser: setAnalyser,
  });
  const audioVisualization = deriveFocusAudioVisualization({
    voiceModeActive: voiceCall.active,
    voiceInputAnalyser: voiceCall.inputAnalyser,
    voiceOutputAnalyser: voiceCall.outputAnalyser,
    oneShotRecording: voice.phase === 'recording',
    oneShotAnalyser: analyser,
  });
  const petPhase = resolveFocusPetPhase({
    voiceModeActive: voiceCall.active,
    voiceModePhase: voiceCall.phase,
    recording: voice.phase === 'recording',
    transcribing: voice.phase === 'transcribing',
  });
  const petInputAnalyser = voiceCall.active ? voiceCall.inputAnalyser : analyser;
  const petOutputAnalyser = voiceCall.active ? voiceCall.outputAnalyser : null;
  const openVoiceMode = (): void => {
    if (voice.phase !== 'idle') voice.cancel();
    voiceCall.open();
  };

  useEffect(() => {
    const becameActive = !previousVoiceModeActive.current && voiceCall.active;
    previousVoiceModeActive.current = voiceCall.active;
    // A call started from the Mini Chat is held there; from anywhere else it opens the controls.
    if (becameActive) setStage((current) => (current === 'mini-text' ? current : 'active'));
  }, [voiceCall.active]);

  // Stopping a recording (recording → transcribing) opens the mini-text
  // panel so the user watches the transcript + streaming answer there.
  const prevVoicePhase = useRef(voice.phase);
  useEffect(() => {
    if (prevVoicePhase.current === 'recording' && voice.phase === 'transcribing') {
      setStage('mini-text');
    }
    prevVoicePhase.current = voice.phase;
  }, [voice.phase]);

  useEffect(() => {
    let cancelled = false;
    void api()
      .invoke('session.hasTranscriber')
      .then((has) => {
        if (!cancelled) setHasTranscriber(Boolean(has));
      })
      .catch(() => {
        if (!cancelled) setHasTranscriber(false);
      });
    void api()
      .invoke('voice.isLocalVoiceInstalled')
      .then((installed) => {
        if (!cancelled) setLocalVoiceInstalled(Boolean(installed));
      })
      .catch(() => {
        if (!cancelled) setLocalVoiceInstalled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let { width, height } = SIZE[stage];
    if (stage === 'inactive' && voiceCall.active) {
      width = FOCUS_PET_LAYOUT.voiceActiveCollapsedWidth;
    }
    if (stage === 'active') {
      width = activeWidth + FOCUS_PET_ACTIVE_EXTRA_WIDTH;
      if (bubbleRestoreVisible) height = FOCUS_PET_ACTIVE_RESTORE_LAYOUT.height;
    } else if (stage === 'mini-text') {
      width = miniTextSize.width;
      height = miniTextSize.height;
    }
    if (stage === 'inactive' && askVisible) {
      width = INACTIVE_ASK_SIZE.width + inactiveVoiceWidthDelta;
      height = INACTIVE_ASK_SIZE.height;
    } else if (stage === 'inactive' && bubbleVisible) {
      width = FOCUS_PET_BUBBLE_LAYOUT.width;
      height = FOCUS_PET_BUBBLE_LAYOUT.height;
    } else if (stage === 'inactive' && bubbleRestoreVisible) {
      width = voiceCall.active
        ? FOCUS_PET_LAYOUT.voiceActiveCollapsedWidth + 36
        : FOCUS_PET_RESTORE_LAYOUT.width;
      height = FOCUS_PET_RESTORE_LAYOUT.height;
    }
    if (stage === 'active' && askVisible) {
      width = Math.min(activeWidth + ACTIVE_ASK_EXTRA_WIDTH, 760);
      height = ASK_HEIGHT;
    } else if (stage === 'active' && bubbleVisible) {
      width = Math.max(
        activeWidth + FOCUS_PET_ACTIVE_EXTRA_WIDTH,
        FOCUS_PET_BUBBLE_LAYOUT.width,
      );
      height = FOCUS_PET_BUBBLE_LAYOUT.height;
    }
    const verticalAnchor = (stage === 'inactive' || stage === 'active') && !askVisible
      ? 'bottom'
      : 'center';
    void api()
      .invoke('focus.resize', {
        width,
        height,
        resizable: stage === 'mini-text',
        verticalAnchor,
      })
      .then((placement) => {
        if (placement?.horizontalAnchor) setHorizontalAnchor(placement.horizontalAnchor);
      })
      .catch(() => undefined);
  }, [
    stage,
    activeWidth,
    bubbleVisible,
    bubbleRestoreVisible,
    askVisible,
    miniTextSize.width,
    miniTextSize.height,
    voiceCall.active,
    inactiveVoiceWidthDelta,
  ]);

  // Collapsing back to the inactive pet hides the recording UI but the voice
  // recorder lives on the always-mounted Surface — so without explicitly
  // stopping it, the mic would keep capturing with NO visible indicator (a
  // privacy leak). Stop any in-flight recording before collapsing.
  const collapse = (): void => {
    if (voice.phase === 'recording') voice.stop();
    setStage('inactive');
  };

  if (stage === 'inactive')
    return (
      <Inactive
        bubble={bubble}
        ask={ask}
        horizontalAnchor={horizontalAnchor}
        dragging={tileGesture.dragging}
        gestureProps={tileGesture.gestureProps}
        voiceModeActive={voiceCall.active}
        voiceModePhase={petPhase}
        voiceModeMuted={voiceCall.microphoneMuted}
        inputAnalyser={petInputAnalyser}
        outputAnalyser={petOutputAnalyser}
        bubbleRestoreVisible={bubbleRestoreVisible}
        onBubbleActivate={openBubble}
        onHideBubble={hideBubble}
        onShowBubble={bubbleVisibility.show}
      />
    );
  if (stage === 'active')
    return (
      <Active
        bubble={bubble}
        ask={ask}
        horizontalAnchor={horizontalAnchor}
        width={activeWidth}
        hasTranscriber={hasTranscriber === true}
        recording={voice.phase === 'recording'}
        transcribing={voice.phase === 'transcribing'}
        audioVisualization={audioVisualization}
        voiceModeAvailable={voiceModeAvailable}
        voiceModeActive={voiceCall.active}
        voiceModePhase={voiceCall.phase}
        voiceModeErrorReason={voiceCall.errorReason}
        voiceModeMuted={voiceCall.microphoneMuted}
        localVoiceInstallRequired={voiceCall.localVoiceInstallRequired}
        petPhase={petPhase}
        petInputAnalyser={petInputAnalyser}
        petOutputAnalyser={petOutputAnalyser}
        onToggleMic={voice.toggle}
        onStartVoiceMode={openVoiceMode}
        onEndVoiceMode={voiceCall.close}
        onRetryVoiceMode={voiceCall.retry}
        onMuteVoiceMode={voiceCall.muteMicrophone}
        onUnmuteVoiceMode={voiceCall.unmuteMicrophone}
        onCollapse={collapse}
        onText={() => setStage('mini-text')}
        bubbleRestoreVisible={bubbleRestoreVisible}
        onBubbleActivate={openBubble}
        onHideBubble={hideBubble}
        onShowBubble={bubbleVisibility.show}
      />
    );
  return (
    <MiniText
      workspaceId={workspaceId}
      ask={ask}
      voiceModeAvailable={voiceModeAvailable}
      voiceModeActive={voiceCall.active}
      voiceModePhase={voiceCall.phase}
      onStartVoiceMode={openVoiceMode}
      onEndVoiceMode={voiceCall.close}
      remoteQueuedTurns={voiceCall.remoteQueuedTurns}
      onRemoveRemoteQueuedTurn={voiceCall.dropRemoteQueuedTurn}
      transcribing={
        voice.phase === 'transcribing' || voiceCall.phase === 'transcribing'
      }
      onBack={() => setStage('active')}
    />
  );
}
