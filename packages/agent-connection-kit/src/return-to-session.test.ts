import { EventEmitter, getEventListeners, once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fieldOf,
  newSessionNote,
  newSessionNotice,
  returnToSession,
  sessionAnswer,
  sessionQuestion,
  SessionUnclearError,
  type NewSessionBecause,
} from './return-to-session.js';
import { SESSION_QUESTION_ID, type QuestionOutcome } from '@moxxy/sdk';

const busy = () => new SessionUnclearError('Codex', new Error('the disk was busy'));
const sentencesIn = (text: string) => text.split(/[.!?](?:\s|$)/).filter((part) => part.trim() !== '');
const wordsIn = (text: string) => text.split(/\s+/);

/** An attempt that, once started, runs until the test says how it ends. */
function openAttempt() {
  const agent = new EventEmitter();
  return {
    start: async () => {
      await once(agent, 'opened');
      return 'session';
    },
    succeed: () => agent.emit('opened'),
    fail: (error: unknown) => agent.emit('error', error),
  };
}

// `Promise.allSettled` listens from the start, so a refusal is never unhandled while a test moves the clock.
describe('going back to the saved session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('gives the session at once when the first attempt works', async () => {
    const start = vi.fn(async () => 'session');
    const { signal } = new AbortController();

    await expect(returnToSession({ signal, start })).resolves.toBe('session');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('tries again after half a second, two seconds and five seconds', async () => {
    const start = vi.fn(async (): Promise<string> => {
      throw busy();
    });
    const outcome = Promise.allSettled([returnToSession({ signal: new AbortController().signal, start })]);

    await vi.advanceTimersByTimeAsync(499);
    expect(start).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(start).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4999);
    expect(start).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(4);
    await outcome;
  });

  it('takes the first attempt that works and stops there', async () => {
    const start = vi.fn(async () => 'session').mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
    const outcome = Promise.allSettled([returnToSession({ signal: new AbortController().signal, start })]);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toEqual([{ status: 'fulfilled', value: 'session' }]);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it('hands over the last failure when no attempt worked', async () => {
    const failures = [busy(), busy(), busy(), busy()];
    const thrown = [...failures];
    const start = vi.fn(async (): Promise<string> => {
      throw thrown.shift();
    });
    const outcome = Promise.allSettled([returnToSession({ signal: new AbortController().signal, start })]);

    await vi.advanceTimersByTimeAsync(60_000);

    const [result] = await outcome;
    expect(result.status === 'rejected' && result.reason).toBe(failures[3]);
    expect(start).toHaveBeenCalledTimes(4);
  });

  it('passes any other failure on at once', async () => {
    const other = new Error('not signed in');
    const start = vi.fn(async (): Promise<string> => {
      throw other;
    });

    await expect(returnToSession({ signal: new AbortController().signal, start })).rejects.toBe(other);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('passes any other failure on at once in a later attempt too', async () => {
    const other = new Error('not signed in');
    const start = vi.fn(async () => 'session').mockRejectedValueOnce(busy()).mockRejectedValueOnce(other);
    const outcome = Promise.allSettled([returnToSession({ signal: new AbortController().signal, start })]);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toEqual([{ status: 'rejected', reason: other }]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('treats an attempt that fails before it returns a promise like any other', async () => {
    const other = new Error('no such program');
    const start = (): Promise<string> => {
      throw other;
    };

    await expect(returnToSession({ signal: new AbortController().signal, start })).rejects.toBe(other);
  });

  it('waits as long as an attempt takes', async () => {
    const hour = 3_600_000;
    const start = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve('session'), hour)));
    const outcome = Promise.allSettled([returnToSession({ signal: new AbortController().signal, start })]);

    await vi.advanceTimersByTimeAsync(hour);

    expect(await outcome).toEqual([{ status: 'fulfilled', value: 'session' }]);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts nothing when it was stopped before', async () => {
    const reason = new Error('stopped');
    const start = vi.fn(async () => 'session');

    await expect(returnToSession({ signal: AbortSignal.abort(reason), start })).rejects.toBe(reason);
    expect(start).not.toHaveBeenCalled();
  });

  it('ends at once when it is stopped during a pause', async () => {
    const reason = new Error('stopped');
    const stop = new AbortController();
    const start = vi.fn(async () => 'session').mockRejectedValueOnce(busy());
    const outcome = Promise.allSettled([returnToSession({ signal: stop.signal, start })]);
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(1);

    stop.abort(reason);

    expect(await outcome).toEqual([{ status: 'rejected', reason }]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('leaves no listener on the signal behind', async () => {
    const { signal } = new AbortController();
    const start = vi.fn(async () => 'session').mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy());
    const outcome = Promise.allSettled([returnToSession({ signal, start })]);

    await vi.advanceTimersByTimeAsync(60_000);
    await outcome;

    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it.each([
    ['the session is unclear', busy()],
    ['of anything else', new Error('the program was ended')],
  ])('waits for the running attempt when stopped, and says it was stopped if it fails because %s', async (_, failure) => {
    const reason = new Error('stopped');
    const stop = new AbortController();
    const attempt = openAttempt();
    const start = vi.fn(attempt.start);
    let over = false;
    const outcome = Promise.allSettled([returnToSession({ signal: stop.signal, start })]).finally(() => {
      over = true;
    });

    stop.abort(reason);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(over).toBe(false);

    attempt.fail(failure);
    expect(await outcome).toEqual([{ status: 'rejected', reason }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('still hands over a session that arrives after it was stopped, so that it can be closed', async () => {
    const stop = new AbortController();
    const attempt = openAttempt();
    const outcome = Promise.allSettled([returnToSession({ signal: stop.signal, start: attempt.start })]);

    stop.abort(new Error('stopped'));
    attempt.succeed();

    expect(await outcome).toEqual([{ status: 'fulfilled', value: 'session' }]);
  });
});

describe('what the person reads when the session cannot be opened', () => {
  it('says what is wrong, in which agent, that the session was kept and what the next message does', () => {
    const cause = { code: -32603, message: 'Odmowa dostępu. (os error 5)' };
    const error = new SessionUnclearError('Codex', cause);

    expect(error.message).toBe(
      'Codex could not open its saved session for this conversation: “Odmowa dostępu. (os error 5)”. ' +
        'The session was kept and nothing was started in its place. ' +
        'Codex will try to open the same session again when you write your next message.',
    );
    expect(error).toMatchObject({ agent: 'Codex', detail: 'Odmowa dostępu. (os error 5)', name: 'SessionUnclearError' });
    expect(error.cause).toBe(cause);
    expect(error).toBeInstanceOf(Error);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty message', new Error('')],
    ['a blank message', { message: ' \n ' }],
    ['a message that is not text', { message: { text: 'no' } }],
    ['a number', 42],
    ['a message that cannot be read', Object.defineProperty({}, 'message', { get: () => { throw new Error('no'); } })],
  ])('stays readable when the cause is %s', (_, cause) => {
    const error = new SessionUnclearError('OpenCode', cause);

    expect(error.detail).toBe('no reason was given');
    expect(error.message).toContain('for this conversation: no reason was given. The session was kept');
    expect(sentencesIn(error.message)).toHaveLength(3);
  });

  it('takes the words of a cause that is only text', () => {
    expect(new SessionUnclearError('Codex', 'connection closed').detail).toBe('connection closed');
  });

  it('puts words that run over several lines on one', () => {
    expect(new SessionUnclearError('Codex', new Error('first\n\tsecond  third\n')).detail).toBe('first second third');
  });

  it('keeps the end of a long message, in whole words', () => {
    const path = '/home/me/.codex/sessions/2026/12/30/rollout-2026-12-30T04-50-03-01a2c511.jsonl';
    const long = `failed to read thread: ${`failed to read session metadata ${path}: `.repeat(6)}rollout at ${path} is empty`;
    const { detail, cause } = new SessionUnclearError('Codex', new Error(long));

    expect(detail.length).toBeLessThanOrEqual(302);
    expect(detail.length).toBeGreaterThan(200);
    expect(detail.startsWith('… ')).toBe(true);
    expect(detail.endsWith(`rollout at ${path} is empty`)).toBe(true);
    expect(long.split(' ')).toEqual(expect.arrayContaining(detail.slice(2).split(' ')));
    expect(fieldOf(cause, 'message')).toBe(long);
  });

  it('keeps a word that begins exactly where the end begins', () => {
    const end = `${'a'.repeat(149)} ${'b'.repeat(150)}`;
    expect(new SessionUnclearError('Codex', `before ${end}`).detail).toBe(`… ${end}`);
  });

  it('shows the end of a single endless word', () => {
    const { detail } = new SessionUnclearError('Codex', `${'x'.repeat(5000)}end`);

    expect(detail.length).toBeLessThanOrEqual(302);
    expect(detail.endsWith('xend')).toBe(true);
  });

  it('does not cut a character in half', () => {
    const { detail } = new SessionUnclearError('Codex', `${'😀'.repeat(400)}x`);

    expect(detail).toMatch(/^… (?:😀)+x$/u);
  });

  it.each([
    ['an emoji that just fits', '😀', 150, ''],
    ['an emoji at the cut', '😀', 149, 'x'],
    ['a flag at the cut', '🇵🇱', 74, 'x'],
    ['a family of three at the cut', '👨‍👩‍👧', 37, 'x'],
    ['a letter with a separate accent at the cut', 'e\u0301', 149, 'x'],
  ])('shows as much of an endless word as there is room for, in whole characters: %s', (_, character, shown, end) => {
    const { detail } = new SessionUnclearError('Codex', `${character.repeat(400)}${end}`);

    expect(detail).toBe(`… ${character.repeat(shown)}${end}`);
  });
});

describe('what the agent is told in its new session', () => {
  const record = '# Conversation so far\n\nPerson: hello';
  const reasons: NewSessionBecause[] = ['missing', 'unusable', 'other-folder', 'chosen', 'joining'];

  it.each(reasons)('puts at most three sentences in front of the record (%s)', (because) => {
    const note = newSessionNote(because, record) ?? '';
    const [said = '', ...rest] = note.split('\n\n');

    expect(rest.join('\n\n')).toBe(record);
    expect(sentencesIn(said).length).toBeLessThanOrEqual(3);
  });

  it.each(reasons)('says nothing without a record (%s)', (because) => {
    expect(newSessionNote(because, undefined)).toBeUndefined();
    expect(newSessionNote(because, ' \n')).toBeUndefined();
  });

  it.each(['missing', 'unusable', 'other-folder', 'chosen'] as const)(
    'says that the earlier session is not in use any more and to carry on quietly (%s)',
    (because) => {
      expect(newSessionNote(because, record)).toBe(
        'Your earlier session for this conversation is not in use any more, so this one is new. ' +
          'The record below is what you have of the conversation. ' +
          `Carry on from there; you need not mention the change.\n\n${record}`,
      );
    },
  );

  it('claims neither another agent nor earlier answers when the agent has no earlier session', () => {
    const note = newSessionNote('joining', record);

    expect(note).toBe(
      'This conversation already has a beginning, but you have no earlier session for it. ' +
        `The record below is what you have of the conversation. Carry on from there.\n\n${record}`,
    );
  });
});

describe('what the person is told about the new session', () => {
  it.each([
    ['missing', 'Codex goes on in a new session because its earlier one no longer exists, and it was given the conversation so far.'],
    ['unusable', 'Codex goes on in a new session because its earlier one can no longer be used, and it was given the conversation so far.'],
    ['other-folder', 'Codex goes on in a new session because its earlier one belongs to another folder, and it was given the conversation so far.'],
    ['chosen', 'Codex goes on in a new session, and it was given the conversation so far.'],
  ] as const)('gives one plain sentence (%s)', (because, sentence) => {
    const notice = newSessionNotice('Codex', because) ?? '';

    expect(notice).toBe(sentence);
    expect(sentencesIn(notice)).toHaveLength(1);
    expect(wordsIn(notice).length).toBeLessThanOrEqual(25);
  });

  it('says nothing when the agent is new to the conversation', () => {
    expect(newSessionNotice('Codex', 'joining')).toBeUndefined();
  });
});

describe('the question what to do', () => {
  it('offers to try again or to start a new session, in this order', () => {
    const question = sessionQuestion(new SessionUnclearError('Codex', new Error('Permission denied (os error 13)')));

    expect(question).toEqual({
      id: SESSION_QUESTION_ID,
      header: 'Session',
      question:
        'Codex cannot open its session for this conversation right now: “Permission denied (os error 13)”. ' +
        'What would you like to do?',
      options: [
        { id: 'try-again', label: 'Try again', description: 'Codex tries once more to open the same session, with everything in it.' },
        {
          id: 'new-session',
          label: 'Start a new session with this conversation',
          description: 'Codex reads the record of this conversation, but anything it found out along the way and did not mention is lost.',
        },
      ],
      multiSelect: false,
      allowOther: false,
    });
    expect(question.header?.length).toBeLessThanOrEqual(12);
  });

  it('keeps the reason that stands behind a long file path', () => {
    const file = String.raw`C:\Users\a-person-with-a-long-name\.codex\sessions\2026\12\30\rollout-2026-12-30T10-00-00-01a00000-0000-7000-8000-000000000000.jsonl`;
    const { question } = sessionQuestion(new SessionUnclearError('Codex', `failed to read session metadata ${file}: rollout at ${file} is empty`));

    expect(question).toContain(`rollout at ${file} is empty”.`);
  });

  it('quotes only the end of long words', () => {
    const { question } = sessionQuestion(new SessionUnclearError('Codex', `${'word '.repeat(100)}Permission denied`));

    expect(question).toContain('word Permission denied”.');
    expect(question.length).toBeLessThan(340);
  });

  it('does not quote an agent that gave no reason', () => {
    const { question } = sessionQuestion(new SessionUnclearError('Codex', undefined));

    expect(question).toContain('right now: no reason was given. What');
  });
});

describe('the answer to the question', () => {
  const answered = (selected: string[], other?: string): QuestionOutcome => ({
    kind: 'answered',
    answers: { [SESSION_QUESTION_ID]: other === undefined ? { selected } : { selected, other } },
  });

  it.each(['try-again', 'new-session'] as const)('is what the person chose (%s)', (choice) => {
    expect(sessionAnswer(answered([choice]))).toBe(choice);
    expect(sessionAnswer(answered([choice], ''))).toBe(choice);
  });

  it('matches the choices of the question', () => {
    const { options } = sessionQuestion(busy());

    expect(options.map(({ id }) => sessionAnswer(answered([id])))).toEqual(['try-again', 'new-session']);
  });

  it.each<[string, QuestionOutcome]>([
    ['closed or stopped', { kind: 'dismissed', reason: 'cancelled' }],
    ['closed with a remark', { kind: 'dismissed', reason: 'cancelled', note: 'new-session' }],
    ['nobody there to answer', { kind: 'unanswerable' }],
    ['no choice', answered([])],
    ['both choices', answered(['try-again', 'new-session'])],
    ['a choice that was not offered', answered(['something else'])],
    ['own words', answered([], 'new-session')],
    ['a choice and own words', answered(['new-session'], 'or rather not')],
    ['the answer to another question', { kind: 'answered', answers: { other: { selected: ['new-session'] } } }],
  ])('is none when it is not clear: %s', (_, outcome) => {
    expect(sessionAnswer(outcome)).toBe('none');
  });
});

describe('reading one field of something unknown', () => {
  it('gives the field of an object', () => {
    expect(fieldOf({ code: -32600 }, 'code')).toBe(-32600);
  });

  it.each([undefined, null, 'text', 7, {}])('gives nothing for %s', (value) => {
    expect(fieldOf(value, 'code')).toBeUndefined();
  });

  it('gives nothing when reading fails', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(fieldOf(proxy, 'code')).toBeUndefined();
  });
});
