/**
 * The chat media library: the photos, files and links of one chat, read from
 * its whole log through the index {@link ChatMediaStore} keeps. Every command
 * names its chat the way the history commands do, and is refused for a chat
 * that is not this desktop's.
 */

import type { ChatMediaStore } from '../chat-media/store';
import type { DeskStore } from '../desks';
import { isReadableSession } from './chat';
import { openLocalPath, type FilesHandlerDependencies } from './files';
import { handle, IpcError } from './shared';
import type { EventBus } from '../event-bus';

/** The registry announces deletions from every surface through the same bus. */
export function watchChatMediaCleanup(store: ChatMediaStore, bus: EventBus): () => void {
  return bus.addSink({
    broadcast(channel) {
      if (channel === 'desks.changed') void store.sweep().catch(() => undefined);
    },
  });
}

export function registerChatMediaHandlers(
  desks: DeskStore,
  store: ChatMediaStore,
  files: FilesHandlerDependencies,
): void {
  handle('chat.media', async ({ workspaceId }) => {
    if (!(await isReadableSession(workspaceId, desks))) return null;
    const entries = await store.library(workspaceId);
    return { items: entries.map((entry) => entry.item) };
  });

  handle('chat.mediaThumbnail', async ({ workspaceId, id }) => {
    if (!(await isReadableSession(workspaceId, desks))) return null;
    return store.thumbnail(workspaceId, id);
  });

  handle('chat.saveMediaThumbnail', async ({ workspaceId, id, version, base64 }) => {
    if (!(await isReadableSession(workspaceId, desks))) return false;
    return store.saveThumbnail(workspaceId, id, { version, bytes: Buffer.from(base64, 'base64') });
  });

  handle('chat.readMediaImage', async ({ workspaceId, id, offset }) => {
    if (!(await isReadableSession(workspaceId, desks))) return null;
    return store.imageChunk(workspaceId, id, offset);
  });

  handle('chat.openMediaFile', async ({ workspaceId, id }) => {
    if (!(await isReadableSession(workspaceId, desks))) throw new IpcError('invalid-payload', 'unknown chat');
    const target = await store.file(workspaceId, id);
    if (!target) throw new IpcError('invalid-payload', 'not a file of this chat');
    return openLocalPath(target, files);
  });
}
