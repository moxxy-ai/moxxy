import { fieldOf, type SessionVerdict } from '@moxxy/agent-connection-kit';

/** What OpenCode 1 answers over HTTP when it is asked for one session. */
export interface SessionLookup {
  readonly status: number;
  readonly body: unknown;
}

type Lookup = () => Promise<SessionLookup | undefined>;

const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

/** Reads from an answer of OpenCode what became of the saved session. */
export async function openCodeSavedSession(
  error: unknown,
  sessionId: string,
  lookup?: Lookup,
): Promise<SessionVerdict> {
  if (isGeneralFailure(error)) return (await isNotFound(sessionId, lookup)) ? 'missing' : 'unclear';
  return verdictOf(error, sessionId);
}

/** OpenCode 1 answers the same to everything that goes wrong, so this alone says nothing about the session. */
function isGeneralFailure(error: unknown): boolean {
  return fieldOf(error, 'code') === INTERNAL_ERROR && isText(fieldOf(fieldOf(error, 'data'), 'service'));
}

async function isNotFound(sessionId: string, lookup: Lookup | undefined): Promise<boolean> {
  try {
    const found: unknown = await lookup?.();
    const body = fieldOf(found, 'body');
    return (
      fieldOf(found, 'status') === 404 &&
      fieldOf(body, 'name') === 'NotFoundError' &&
      fieldOf(fieldOf(body, 'data'), 'message') === `Session not found: ${sessionId}`
    );
  } catch {
    return false;
  }
}

function verdictOf(error: unknown, sessionId: string): SessionVerdict {
  const data = fieldOf(error, 'data');
  const named = fieldOf(data, 'sessionId');
  if (named !== undefined && named !== sessionId) return 'unclear';
  if (fieldOf(data, 'errorName') === 'LocationNotFoundError') return 'other-folder';
  if (fieldOf(error, 'code') !== INVALID_PARAMS) return 'unclear';

  const folder = fieldOf(data, 'directory');
  if (isText(folder)) return 'other-folder';
  if (isSessionIdField(fieldOf(data, 'field'))) return 'unusable';
  const notFound = named === sessionId && folder === undefined && saysNotFound(fieldOf(error, 'message'));
  return notFound ? 'missing' : 'unclear';
}

function isSessionIdField(field: unknown): boolean {
  return typeof field === 'string' && field.toLowerCase() === 'sessionid';
}

function saysNotFound(message: unknown): boolean {
  return typeof message === 'string' && /\bsession not found\b/i.test(message);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}
