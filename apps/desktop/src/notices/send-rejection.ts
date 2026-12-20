import { decodeError } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { pushToast } from './toast-store';

/** Only failures before the handler have no chat.sendFailed notice from the host. */
export function notifySendRejection(error: unknown): void {
  const { code } = decodeError(error);
  if (code !== 'invalid-payload' && code !== 'unknown') return;
  pushToast({
    id: 'chat-send-rejected',
    title: 'Message not sent',
    tone: 'error',
    body: code === 'invalid-payload'
      ? 'Try a shorter message or fewer attachments.'
      : 'Moxxy lost its connection. Reopen the app and try again.',
  });
}

export function withSendRejectionNotice(base: MoxxyApi): MoxxyApi {
  return {
    subscribe: base.subscribe,
    invoke(command, ...args) {
      const result = base.invoke(command, ...args);
      const input = args[0];
      if (command === 'session.runTurn' && input && typeof input === 'object'
        && !('visibility' in input && input.visibility === 'background')) {
        void result.catch(notifySendRejection);
      }
      return result;
    },
  };
}
