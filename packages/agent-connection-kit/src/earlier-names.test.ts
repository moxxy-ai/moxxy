import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { earlierConversationNote, LOST_SESSION_NOTE, resumeAgentSession } from './earlier-names.js';
import { newSessionNote, SessionUnclearError } from './return-to-session.js';

const busy = new Error('the disk was busy');
const deleted = new Error('the session was deleted');
const isDeleted = (error: unknown) => error === deleted;

describe('an older add-on that goes back to a saved session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('gets the session when it loads', async () => {
    const load = vi.fn(async () => 'session');

    expect(await resumeAgentSession({ label: 'Codex', load, gone: isDeleted })).toEqual({ kind: 'loaded', session: 'session' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['at once', isDeleted],
    ['after a while', async (error: unknown) => isDeleted(error)],
  ])('learns that the session is gone when it can tell so %s', async (_, gone) => {
    const load = vi.fn(() => Promise.reject(deleted));

    expect(await resumeAgentSession({ label: 'Codex', load, gone })).toEqual({ kind: 'gone' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('gets the session from a second attempt half a second later', async () => {
    const load = vi.fn(async () => 'session').mockRejectedValueOnce(busy);
    const outcome = resumeAgentSession({ label: 'Codex', load, gone: isDeleted });

    await vi.advanceTimersByTimeAsync(499);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(load).toHaveBeenCalledTimes(2);
    expect(await outcome).toEqual({ kind: 'loaded', session: 'session' });
  });

  it('waits as long as it asks for before the second attempt', async () => {
    const load = vi.fn(async () => 'session').mockRejectedValueOnce(busy);
    const outcome = resumeAgentSession({ label: 'Codex', load, gone: isDeleted, retryAfterMs: 3000 });

    await vi.advanceTimersByTimeAsync(2999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toEqual({ kind: 'loaded', session: 'session' });
  });

  it('learns from the second attempt that the session is gone', async () => {
    const load = vi.fn(() => Promise.reject(deleted)).mockRejectedValueOnce(busy);
    const outcome = resumeAgentSession({ label: 'Codex', load, gone: isDeleted });

    await vi.advanceTimersByTimeAsync(500);

    expect(await outcome).toEqual({ kind: 'gone' });
  });

  it.each([
    ['says no', () => false],
    ['fails', () => Promise.reject(new Error('no connection'))],
    [
      'fails at once',
      () => {
        throw new Error('no connection');
      },
    ],
  ])('is told that the session was kept when both attempts fail and the check %s', async (_, gone) => {
    const last = new Error('the disk is still busy');
    const load = vi.fn(() => Promise.reject(last)).mockRejectedValueOnce(busy);
    const failure = resumeAgentSession({ label: 'Codex', load, gone }).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(60_000);

    const error = await failure;
    expect(error).toBeInstanceOf(SessionUnclearError);
    expect(error).toMatchObject({ agent: 'Codex', detail: 'the disk is still busy', cause: last });
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('an older add-on that tells the agent about the earlier conversation', () => {
  const record = '# Conversation so far\n\nPerson: hello';

  it('gives the record after a lost session', () => {
    expect(earlierConversationNote('lost', record)).toBe(newSessionNote('missing', record));
  });

  it('gives the record to an agent without an earlier session', () => {
    expect(earlierConversationNote('new', record)).toBe(newSessionNote('joining', record));
  });

  it('has the agent tell the person when there is no record of a lost session', () => {
    expect(earlierConversationNote('lost', undefined)).toBe(LOST_SESSION_NOTE);
    expect(LOST_SESSION_NOTE).toBe(
      'Your earlier session for this conversation is gone, and you start without that history. ' +
        'Tell the person so in one sentence before anything else.',
    );
  });

  it('says nothing to an agent without an earlier session when there is no record', () => {
    expect(earlierConversationNote('new', undefined)).toBeUndefined();
  });
});
