import { describe, expect, it } from 'vitest';
import { codexSavedSession } from './codex-saved-session.js';

const thread = '019a0000-0000-7000-8000-000000000001';
const otherThread = '5c7e41d9-3b06-7f82-a94d-e1683f0b27ca';
const file = `/home/me/.codex/sessions/2026/12/30/rollout-2026-12-30T04-50-03-${thread}.jsonl`;
const windowsFile = `C:\\home\\me\\.codex\\sessions\\2026\\12\\30\\rollout-2026-12-30T04-59-51-${thread}.jsonl`;
const metadata = 'failed to read thread: thread-store internal error: failed to read session metadata';

describe('what an answer of Codex says about the saved session', () => {
  it('is missing when Codex finds no record of this thread', () => {
    const error = { code: -32600, message: `no rollout found for thread id ${thread}` };

    expect(codexSavedSession(error, thread)).toBe('missing');
    expect(codexSavedSession(Object.assign(new Error(error.message), { code: error.code }), thread)).toBe('missing');
  });

  it('is unusable when Codex does not accept the id', () => {
    const message =
      'invalid session id: invalid character: expected an optional prefix of `urn:uuid:` followed by [0-9a-fA-F-], found `n` at 1';

    expect(codexSavedSession({ code: -32600, message }, 'nonsense')).toBe('unusable');
  });

  it.each([
    ['another thread is missing', { code: -32600, message: `no rollout found for thread id ${otherThread}` }],
    ['a thread is missing whose id only begins like this one', { code: -32600, message: `no rollout found for thread id ${thread}0` }],
    ['no thread is named', { code: -32600, message: 'no rollout found' }],
    ['the thread is archived', { code: -32600, message: `session ${thread} is archived` }],
    ['more is said than that it is missing', { code: -32600, message: `no rollout found for thread id ${thread} because it is archived` }],
    ['another Codex has it open', { code: -32600, message: `thread ${thread} already has an active writer` }],
    ['the thread id cannot be located', { code: -32600, message: `failed to locate thread id ${thread}` }],
    ['its file is empty', { code: -32603, message: `${metadata} ${file}: rollout at ${file} is empty` }],
    ['its file is denied', { code: -32603, message: `${metadata} ${file}: Permission denied (os error 13)` }],
    ['its file is denied, on a Polish computer', { code: -32603, message: `${metadata} ${windowsFile}: Odmowa dostępu. (os error 5)` }],
    [
      'its file is in use, on a Polish computer',
      {
        code: -32603,
        message: `${metadata} ${windowsFile}: Proces nie może uzyskać dostępu do pliku, ponieważ jest on używany przez inny proces. (os error 32)`,
      },
    ],
    ['the words for missing come with an internal error', { code: -32603, message: `no rollout found for thread id ${thread}` }],
    ['the words for a wrong id come with an internal error', { code: -32603, message: 'invalid session id: too short' }],
    ['the code is text', { code: '-32600', message: `no rollout found for thread id ${thread}` }],
    ['there is no code', new Error(`no rollout found for thread id ${thread}`)],
    ['the connection is lost', new Error('connection closed')],
    ['the answer is unknown', { code: -32600, message: 'something new' }],
    ['the message is not text', { code: -32600, message: { text: 'invalid session id' } }],
    ['there is no message', { code: -32600 }],
    ['only text was thrown', `no rollout found for thread id ${thread}`],
    ['nothing was thrown', undefined],
    ['null was thrown', null],
  ])('is unclear when %s', (_, error) => {
    expect(codexSavedSession(error, thread)).toBe('unclear');
  });
});
