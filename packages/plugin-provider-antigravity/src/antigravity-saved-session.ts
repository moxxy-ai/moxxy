import { readdir } from 'node:fs/promises';
import { fieldOf, nothingStandsUnderName, sessionFileName, type SessionVerdict } from '@moxxy/agent-connection-kit';

const NOT_FOUND = -32002;
const INTERNAL_ERROR = -32603;
const DAMAGED = [
  'file is not a database',
  'database disk image is malformed',
  'trajectory db is not initialized',
];

/** Reads from an answer of Antigravity, and from its chats folder, what became of the saved session. */
export async function antigravitySavedSession(
  error: unknown,
  sessionId: string,
  chatsFolder: string,
): Promise<SessionVerdict> {
  const code = fieldOf(error, 'code');
  if (code === NOT_FOUND) return (await isGone(sessionId, chatsFolder)) ? 'missing' : 'unclear';
  return code === INTERNAL_ERROR && saysDamaged(fieldOf(error, 'message')) ? 'unusable' : 'unclear';
}

function saysDamaged(message: unknown): boolean {
  return typeof message === 'string' && DAMAGED.some((words) => message.trimEnd().endsWith(words));
}

/** Antigravity also says "not found" when it may not read its own folder, so the folder has to confirm it. */
async function isGone(sessionId: string, chatsFolder: string): Promise<boolean> {
  const fileName = sessionFileName(sessionId, '.db')?.toLowerCase();
  if (fileName === undefined) return false;
  try {
    return !(await readdir(chatsFolder)).some((name) => name.toLowerCase() === fileName);
  } catch (error) {
    return fieldOf(error, 'code') === 'ENOENT' && nothingStandsUnderName(chatsFolder);
  }
}
