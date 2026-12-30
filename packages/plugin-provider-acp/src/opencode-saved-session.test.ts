import { describe, expect, it, vi } from 'vitest';
import { openCodeSavedSession, type SessionLookup } from './opencode-saved-session.js';

const session = 'ses_0000000000000000000000000X';
const otherSession = 'ses_0000000000000000000000000Y';
const generalFailure = {
  code: -32603,
  message: 'Internal error: OpenCode service failure',
  data: { service: 'session' },
};
const notFound = (id: string) => ({ name: 'NotFoundError', data: { message: `Session not found: ${id}` } });

describe('what an answer of OpenCode 2 says about the saved session', () => {
  it('is missing when OpenCode does not find this session', async () => {
    const error = {
      code: -32602,
      message: `Invalid params: session not found: ${session}`,
      data: { sessionId: session },
    };

    expect(await openCodeSavedSession(error, session)).toBe('missing');
  });

  it('is unusable when OpenCode does not accept the id', async () => {
    const error = { code: -32602, message: 'Invalid params: Invalid session ID', data: { field: 'sessionID' } };

    expect(await openCodeSavedSession(error, 'nonsense')).toBe('unusable');
  });

  it('belongs to another folder when the project folder was renamed', async () => {
    const error = {
      code: -32602,
      message: `Invalid params: session ${session} does not belong to cwd: /home/me/new-name`,
      data: { sessionId: session, cwd: '/home/me/new-name', directory: '/home/me/old-name' },
    };

    expect(await openCodeSavedSession(error, session)).toBe('other-folder');
  });

  it('belongs to another folder when that one is gone', async () => {
    const error = {
      code: -32603,
      message: 'Internal error: Internal service failure',
      data: { errorName: 'LocationNotFoundError' },
    };

    expect(await openCodeSavedSession(error, session)).toBe('other-folder');
  });

  it('belongs to another folder, and is not missing, when it is not found but a folder is named', async () => {
    const error = {
      code: -32602,
      message: `Invalid params: session not found: ${session}`,
      data: { sessionId: session, directory: '/home/me/old-name' },
    };

    expect(await openCodeSavedSession(error, session)).toBe('other-folder');
  });

  it.each([
    [
      'another session is not found',
      { code: -32602, message: `Invalid params: session not found: ${otherSession}`, data: { sessionId: otherSession } },
    ],
    [
      'another session belongs to another folder',
      { code: -32602, message: 'Invalid params', data: { sessionId: otherSession, directory: '/home/me/old-name' } },
    ],
    ['no session is named', { code: -32602, message: `Invalid params: session not found: ${session}` }],
    [
      'the session is named but something else is wrong',
      { code: -32602, message: 'Invalid params: model not found', data: { sessionId: session } },
    ],
    [
      'it is not found and the folder is named in an unknown way',
      { code: -32602, message: `Invalid params: session not found: ${session}`, data: { sessionId: session, directory: 7 } },
    ],
    ['another field is wrong', { code: -32602, message: 'Invalid params', data: { field: 'cwd' } }],
    [
      'the words for missing come with an internal error',
      { code: -32603, message: `session not found: ${session}`, data: { sessionId: session } },
    ],
    ['the folder comes with an internal error', { code: -32603, message: 'Internal error', data: { directory: '/home/me' } }],
    [
      'its store fails',
      { code: -32603, message: 'Internal error: Internal service failure', data: { errorName: 'ClientError' } },
    ],
    ['the connection is lost', new Error('connection closed')],
    ['the details are only text', { code: -32602, message: 'session not found', data: session }],
    ['there are no details', { code: -32602, message: 'session not found', data: null }],
    ['only text was thrown', 'session not found'],
    ['nothing was thrown', undefined],
  ])('is unclear when %s', async (_, error) => {
    const lookup = vi.fn(async (): Promise<SessionLookup> => ({ status: 404, body: notFound(session) }));

    expect(await openCodeSavedSession(error, session, lookup)).toBe('unclear');
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('what OpenCode 1 says about the saved session when it is asked for it', () => {
  it('is missing when this session is not found', async () => {
    const lookup = async () => ({ status: 404, body: notFound(session) });

    expect(await openCodeSavedSession(generalFailure, session, lookup)).toBe('missing');
  });

  it.each<[string, SessionLookup | undefined]>([
    ['nothing comes back', undefined],
    ['a page comes back instead of data', { status: 200, body: '<!doctype html><title>OpenCode</title>' }],
    ['a page comes back as not found', { status: 404, body: '<!doctype html><title>Not found</title>' }],
    [
      'its store fails',
      { status: 500, body: { name: 'UnknownError', data: { message: 'Unexpected server error. Check server logs for details.' } } },
    ],
    ['the words for missing come with a failure', { status: 500, body: notFound(session) }],
    ['the session is there', { status: 200, body: { id: session } }],
    ['another session is not found', { status: 404, body: notFound(otherSession) }],
    ['a session is not found whose id only begins like this one', { status: 404, body: notFound(`${session}0`) }],
    ['something else is not found', { status: 404, body: { name: 'NotFoundError', data: { message: `Project not found: ${session}` } } }],
    ['not found has another name', { status: 404, body: { name: 'RouteError', data: { message: `Session not found: ${session}` } } }],
    ['not found has no message', { status: 404, body: { name: 'NotFoundError' } }],
    ['not found has nothing to it', { status: 404, body: undefined }],
  ])('is unclear when %s', async (_, found) => {
    expect(await openCodeSavedSession(generalFailure, session, async () => found)).toBe('unclear');
  });

  it('is unclear when asking fails', async () => {
    const fails = () => Promise.reject(new Error('connection refused'));
    const failsAtOnce = () => {
      throw new Error('no address');
    };

    expect(await openCodeSavedSession(generalFailure, session, fails)).toBe('unclear');
    expect(await openCodeSavedSession(generalFailure, session, failsAtOnce)).toBe('unclear');
  });

  it('is unclear when there is no way to ask', async () => {
    expect(await openCodeSavedSession(generalFailure, session)).toBe('unclear');
  });
});
