/**
 * Everything a shared work's card needs: the work as the host keeps it, the
 * chats a step can go to (the workspace's, without the leading chat), and the
 * person's actions with the host's refusal kept for the card to show.
 */
import { useCallback, useMemo, useState } from 'react';
import { toErrorMessage, useDesks, useSharedWork, useSharedWorkActions } from '@moxxy/client-core';
import { interruptedAttempts } from '@moxxy/desktop-ipc-contract';
import type { SharedWorkDisplay } from '@moxxy/sdk/tool-display';
import { useDecision } from './useDecision';
import { useOpenChat } from '../chat-talk/useOpenChat';
import { workCardView, type WorkCardView } from './work-card-rules';

export interface WorkChatOption {
  readonly id: string;
  readonly name: string;
}

export interface SharedWorkCard {
  readonly view: WorkCardView;
  readonly decision: ReturnType<typeof useDecision>;
  readonly chats: ReadonlyArray<WorkChatOption>;
  /** The step being reworded, if any. */
  readonly editing: string | null;
  readonly error: string | null;
  readonly busy: boolean;
  readonly openChat: (chatId: string, turnId?: string) => void;
  readonly startEdit: (stepId: string) => void;
  readonly cancelEdit: () => void;
  readonly saveEdit: (stepId: string, title: string) => Promise<void>;
  readonly assign: (stepId: string, chatId: string) => Promise<void>;
  readonly needsReview: boolean;
  readonly reviewed: boolean;
  readonly review: (checked: boolean) => void;
  readonly retry: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

export function useSharedWorkCard(display: SharedWorkDisplay): SharedWorkCard {
  const work = useSharedWork(display.workId);
  const view = useMemo(() => workCardView(work, display), [work, display]);
  const actions = useSharedWorkActions();
  const chats = useWorkChats(view.lead?.chatId ?? null);
  const openChat = useOpenChat();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const interrupted = work ? interruptedAttempts(work).join(',') : '';
  const [checked, setChecked] = useState('');
  const reviewed = !!interrupted && checked === interrupted;
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const decision = useDecision(work, actions, run);
  const workId = view.workId;
  return {
    view,
    decision,
    chats,
    editing,
    error,
    busy,
    openChat,
    startEdit: setEditing,
    cancelEdit: () => setEditing(null),
    saveEdit: (stepId, title) =>
      run(async () => {
        await actions.editStep(workId, stepId, title);
        setEditing(null);
      }),
    assign: (stepId, chatId) => run(() => actions.assign(workId, stepId, chatId)),
    needsReview: !!interrupted,
    reviewed,
    review: (value) => setChecked(value ? interrupted : ''),
    retry: () => run(() => actions.retry(workId, reviewed)),
    stop: () => run(() => actions.stop(workId)),
  };
}

/** The chats of the leading chat's workspace that a step can go to. */
function useWorkChats(leadId: string | null): ReadonlyArray<WorkChatOption> {
  const { desks } = useDesks();
  return useMemo(() => {
    if (!leadId) return [];
    const desk = desks.find((d) => d.sessions.some((s) => s.id === leadId));
    return (desk?.sessions ?? []).filter((s) => s.id !== leadId).map((s) => ({ id: s.id, name: s.name }));
  }, [desks, leadId]);
}
