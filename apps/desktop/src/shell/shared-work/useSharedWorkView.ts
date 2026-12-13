/**
 * The Shared work view of one workspace: its works grouped as running, needing
 * the person, and finished (done or stopped), newest first in each group.
 */
import { useCallback, useMemo } from 'react';
import { useSharedWorks } from '@moxxy/client-core';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import { useOpenChat } from '../../chat/chat-talk/useOpenChat';
import { closeSharedWorkView } from './shared-work-view';

export type SharedWorkGroupId = 'running' | 'needs-you' | 'finished';

export interface SharedWorkGroup {
  readonly id: SharedWorkGroupId;
  readonly title: string;
  readonly works: ReadonlyArray<SharedWork>;
}

const GROUPS: ReadonlyArray<{ readonly id: SharedWorkGroupId; readonly title: string }> = [
  { id: 'running', title: 'Running' },
  { id: 'needs-you', title: 'Needs you' },
  { id: 'finished', title: 'Finished' },
];

function groupOf(work: SharedWork): SharedWorkGroupId {
  if (work.status === 'running') return 'running';
  if (work.status === 'needs-you') return 'needs-you';
  return 'finished';
}

export interface SharedWorkViewModel {
  readonly groups: ReadonlyArray<SharedWorkGroup>;
  readonly empty: boolean;
  readonly close: () => void;
  /** Bring a work's leading chat on screen, closing the view. */
  readonly openLead: (work: SharedWork) => void;
}

export function useSharedWorkView(deskId: string): SharedWorkViewModel {
  const works = useSharedWorks(deskId);
  const openChat = useOpenChat();
  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, works: works.filter((w) => groupOf(w) === g.id) })).filter((g) => g.works.length > 0),
    [works],
  );
  const openLead = useCallback(
    (work: SharedWork) => {
      closeSharedWorkView();
      openChat(work.lead.chatId);
    },
    [openChat],
  );
  return { groups, empty: works.length === 0, close: closeSharedWorkView, openLead };
}
