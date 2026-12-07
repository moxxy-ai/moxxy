import { describe, expect, it } from 'vitest';
import { hashQueryAt, hashOptions, insertHash } from './useHashPicker';

describe('hashQueryAt', () => {
  it('finds a # word at the caret', () => {
    const q = hashQueryAt('hello #wor', 9);
    expect(q).toEqual({ start: 6, end: 10, query: 'wor' });
  });

  it('returns null when the caret is not in a # word', () => {
    expect(hashQueryAt('hello world', 5)).toBeNull();
  });

  it('handles # at the start of the text', () => {
    const q = hashQueryAt('#foo', 2);
    expect(q).toEqual({ start: 0, end: 4, query: 'foo' });
  });
});

describe('hashOptions', () => {
  const sessions = [
    { id: 's1', name: 'Research', createdAt: 1, eventCount: 0 },
    { id: 's2', name: 'Coding', createdAt: 2, eventCount: 0 },
    { id: 's3', name: 'research notes', createdAt: 3, eventCount: 0 },
  ];

  it('excludes the current session', () => {
    const opts = hashOptions(sessions, 's1', '');
    expect(opts.map((o) => o.id)).toEqual(['s2', 's3']);
  });

  it('filters by query (case-insensitive)', () => {
    // currentId is s2, so Research (s1) and research notes (s3) both answer 'res'.
    const opts = hashOptions(sessions, 's2', 'res');
    expect(opts.map((o) => o.name)).toContain('Research');
    expect(opts.map((o) => o.name)).toContain('research notes');
  });

  it('returns empty when no sessions match', () => {
    const opts = hashOptions(sessions, 's1', 'xyz');
    expect(opts).toEqual([]);
  });
});

describe('insertHash', () => {
  it('replaces the # word with #token and a space', () => {
    const result = insertHash('hello #wor', { start: 6, end: 10, query: 'wor' }, 'Research');
    expect(result.text).toBe('hello #Research ');
  });

  it('does not add a space if one already follows', () => {
    const result = insertHash('hello #wor ', { start: 6, end: 10, query: 'wor' }, 'Research');
    expect(result.text).toBe('hello #Research ');
  });
});