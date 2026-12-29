import type { IdleChats } from '../idle-chats/idle-chats';
import { handle } from './shared';

export function registerWindowChatsHandlers(idleChats: IdleChats): void {
  handle('window.chats', async (report) => idleChats.windowSays(report));
}
