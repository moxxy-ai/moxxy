import { api, settleAutoApprove } from '@moxxy/client-core';
import { isSessionInfoReady } from '../../app-session-readiness';
import { applyModelPreference, getModelPreference } from '../agent-picker/modelPreferences';
import { restoreTuning } from '../agent-picker/useModelTuning';

/**
 * Gives a chat's new runner what the person chose in that chat: the model, its
 * effort and fast mode, and auto-approve. The chat's own surface does the same
 * when it is on screen; a held message must not run before it is done, or it
 * would run on the defaults. A setting the runner refuses keeps the runner's own.
 * False when a message may not go out yet: a switch of auto-approve has not
 * reached the chat, so its tools could run on the other setting.
 */
export async function applyChatSettings(workspaceId: string): Promise<boolean> {
  const info = await api().invoke('session.info', { workspaceId }).catch(() => null);
  if (!isSessionInfoReady(info)) return false;
  const provider = info.activeProvider;
  // Without a pick the model is not this window's to set: a bot's chat runs the bot's.
  if (provider && getModelPreference(workspaceId, provider) !== null) await applyModelPreference(workspaceId, provider);
  await restoreTuning(workspaceId, info);
  return settleAutoApprove(workspaceId);
}
