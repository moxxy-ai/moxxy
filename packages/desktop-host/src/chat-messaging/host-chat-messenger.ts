/**
 * The chat messenger as the desktop app runs it. A message to a chat whose
 * runner is not running starts that runner first, in the chat's own folder,
 * and runs on the model that chat uses. Every driver gets a resolver that
 * reaches the one messenger the app sets at start, so the order in which the
 * window and the IPC handlers come up does not matter.
 */
import type { ChatsResolver } from '@moxxy/runner';
import { cwdForSession, type DeskStore } from '../desks.js';
import { drivers, whenDriverReady } from '../ipc/shared.js';
import type { RunnerPool } from '../runner-pool.js';
import type { SessionDriver } from '../session-driver.js';
import { getSessionModel, getSessionModelContextWindow } from '../session-models.js';
import { ChatMessenger } from './chat-messenger.js';

/** How long a message waits for the other chat's runner to come up. */
const DRIVER_READY_TIMEOUT_MS = 60_000;

export interface HostChatMessengerDeps {
  readonly desks: DeskStore;
  readonly pool: Pick<RunnerPool, 'getOrCreate'>;
}

export function createHostChatMessenger({ desks, pool }: HostChatMessengerDeps): ChatMessenger {
  return new ChatMessenger({
    registry: desks,
    driverOf: (sessionId) => drivers.get(sessionId),
    deliver: async (sessionId, request) => {
      const desk = await desks.deskForSession(sessionId);
      if (!desk) throw new Error('that chat no longer exists');
      await pool.getOrCreate(sessionId, cwdForSession(desk, sessionId));
      const driver = await driverReady(sessionId);
      const model = getSessionModel(sessionId);
      const contextWindow = getSessionModelContextWindow(sessionId);
      return driver.enqueueTurn({
        ...request,
        ...(model !== null ? { model } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
      });
    },
  });
}

function driverReady(sessionId: string): Promise<SessionDriver> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cancel();
      reject(new Error('that chat did not start in time'));
    }, DRIVER_READY_TIMEOUT_MS);
    const cancel = whenDriverReady(sessionId, (driver) => {
      clearTimeout(timer);
      resolve(driver);
    });
  });
}

let current: ChatMessenger | null = null;

/** The messenger every chat's tools go to; null turns them off. */
export function setChatMessenger(messenger: ChatMessenger | null): void {
  current = messenger;
}

const UNAVAILABLE = { text: 'Talking to other chats is not available right now.' };

/** What a chat's runner calls for `list_chats` and `message_chat`. */
export function chatsResolverFor(sessionId: string): ChatsResolver {
  return {
    list: async (request) => (current ? current.list(sessionId, request) : UNAVAILABLE),
    message: async (request) => (current ? current.message(sessionId, request) : UNAVAILABLE),
  };
}
