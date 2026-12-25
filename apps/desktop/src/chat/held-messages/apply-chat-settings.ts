import { api, chatStore } from '@moxxy/client-core';
import { isSessionInfoReady } from '../../app-session-readiness';
import { applyModelPreference } from '../agent-picker/modelPreferences';
import { restoreTuning } from '../agent-picker/useModelTuning';

/**
 * Gives a chat's new runner what the person chose in that chat: the model, its
 * effort and fast mode, and auto-approve. The chat's own surface does the same
 * when it is on screen; a held message must not run before it is done, or it
 * would run on the defaults. A setting the runner refuses keeps the runner's own.
 */
export async function applyChatSettings(workspaceId: string): Promise<void> {
  const info = await api().invoke('session.info', { workspaceId }).catch(() => null);
  if (!isSessionInfoReady(info)) return;
  if (info.activeProvider) await applyModelPreference(workspaceId, info.activeProvider);
  await restoreTuning(workspaceId, info);
  if (chatStore.getAutoApprove(workspaceId)) {
    await api().invoke('session.setAutoApprove', { workspaceId, enabled: true }).catch(() => undefined);
  }
}
