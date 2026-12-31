import { sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sessionFileName } from './session-file-name.js';

describe('the name of the file a session is kept in', () => {
  it.each(['019a0000-0000-4000-8000-000000000001', 'nonsense', 'a.jsonl', '.', '..', 'a..b'])(
    'is the id with its ending: %j',
    (id) => {
      expect(sessionFileName(id, '.jsonl')).toBe(`${id}.jsonl`);
    },
  );

  it.each(['', '../a', '/a', 'a/b', 'a/', './a', `..${sep}a`, `a${sep}b`])('does not exist for %j', (id) => {
    expect(sessionFileName(id, '.jsonl')).toBeUndefined();
  });

  it.runIf(process.platform === 'win32').each(['a\\b', 'C:\\a', 'C:a'])('does not exist on Windows for %j', (id) => {
    expect(sessionFileName(id, '.jsonl')).toBeUndefined();
  });
});
