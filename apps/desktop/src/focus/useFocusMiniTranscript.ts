import { useCallback, useMemo } from 'react';
import { useActionCatalog, useConnection, useQuestion, type LiveTurnActivity, type UseChat } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import type { CompactToolMap } from '@moxxy/chat-model';
import { usePlanNext, type AnswerPlan } from '@/chat/modes/plan-next';

export interface FocusMiniTranscriptModel {
  readonly events: UseChat['events'];
  readonly extensions: UseChat['extensions'];
  readonly streamingText: string;
  readonly streamingCommentary?: boolean;
  readonly streamingReasoning: string;
  readonly liveActivity: LiveTurnActivity | null;
  readonly waitingForApproval: boolean;
  readonly connectionPhase?: ConnectionPhase['phase'];
  readonly sending: boolean;
  readonly isEmpty: boolean;
  readonly hasOlder: boolean;
  readonly oldestCursor: number | null;
  readonly loadingOlder: boolean;
  readonly loadOlder: () => void;
  readonly compactTools: CompactToolMap;
  /** Carries the open plan out, as the desktop conversation does; null while a turn runs. */
  readonly planNext: AnswerPlan | null;
}

/** Headless presentation model for the shared chat transcript in Mini Chat. */
export function useFocusMiniTranscript(
  workspaceId: string | null,
  chat: UseChat,
): FocusMiniTranscriptModel {
  const actionCatalog = useActionCatalog(workspaceId ?? undefined);
  const connection = useConnection(workspaceId);
  const question = useQuestion(workspaceId);
  const compactTools = useMemo<CompactToolMap>(() => {
    const compact = new Map<string, NonNullable<(typeof actionCatalog.tools)[number]['compact']>>();
    for (const tool of actionCatalog.tools) {
      if (tool.compact) compact.set(tool.name, tool.compact);
    }
    return compact;
  }, [actionCatalog.tools]);

  const send = useCallback((prompt: string): void => void chat.send(prompt), [chat.send]);
  const planNext = usePlanNext({
    workspaceId: workspaceId ?? '',
    ready: workspaceId !== null,
    busy: chat.sending || chat.activeTurnId !== null || chat.compacting,
    onSend: send,
  });

  return {
    events: chat.events,
    extensions: chat.extensions,
    streamingText: chat.streamingText,
    streamingCommentary: chat.streamingCommentary,
    streamingReasoning: chat.streamingReasoning,
    liveActivity: chat.liveActivity,
    waitingForApproval: question.question !== null,
    connectionPhase: connection.snapshot?.phase.phase,
    sending: chat.sending,
    isEmpty: chat.isEmpty,
    hasOlder: chat.hasOlder,
    oldestCursor: chat.oldestCursor,
    loadingOlder: chat.loadingOlder,
    loadOlder: chat.loadOlder,
    compactTools,
    planNext,
  };
}
