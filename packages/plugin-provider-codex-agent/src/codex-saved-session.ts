import { fieldOf, type SessionVerdict } from '@moxxy/agent-connection-kit';

const INVALID_REQUEST = -32600;

/** Reads from an answer of Codex what became of the saved thread. */
export function codexSavedSession(error: unknown, threadId: string): SessionVerdict {
  const message = fieldOf(error, 'message');
  if (fieldOf(error, 'code') !== INVALID_REQUEST || typeof message !== 'string') return 'unclear';
  if (missingThread(message) === threadId) return 'missing';
  return message.startsWith('invalid session id') ? 'unusable' : 'unclear';
}

/** Codex says it in exactly these words; anything added to them could mean that the thread still exists. */
function missingThread(message: string): string | undefined {
  return /^no rollout found for thread id (\S+)$/.exec(message)?.[1];
}
