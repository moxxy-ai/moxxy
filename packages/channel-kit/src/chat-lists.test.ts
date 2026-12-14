import { describe, expect, it } from 'vitest';
import { listForChat, splitPlainText } from './chat-lists.js';

const TOOLS = { noun: 'tools', command: '/tools', empty: '(no tools registered)' } as const;

const manyTools = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `tool_${String(i).padStart(3, '0')}`,
    description: `Does thing number ${i}. ${'A long explanation of what it does. '.repeat(4)}`,
  }));

describe('listForChat: /tools and /skills in a chat bot', () => {
  it('lists only the names, sorted, with the count and how to see descriptions', () => {
    const text = listForChat(
      [
        { name: 'web_fetch', description: 'Fetch a page' },
        { name: 'Bash', description: 'Run a shell command' },
      ],
      '',
      TOOLS,
    );

    expect(text).toBe('2 tools. Send /tools <word> to see the ones that match, with what they do.\n\nBash\nweb_fetch');
  });

  it('keeps hundreds of tools short enough to read (names only, no descriptions)', () => {
    const tools = manyTools(486);
    const text = listForChat(tools, '', TOOLS);

    expect(text).not.toContain('A long explanation');
    expect(text.length).toBeLessThan(tools.length * 20);
  });

  it('with a word, shows the tools whose name or description has it, with descriptions', () => {
    const text = listForChat(
      [
        { name: 'gmail_send', description: 'Send an email' },
        { name: 'web_fetch', description: 'Fetch a page' },
        { name: 'draft', description: 'Write a Gmail draft' },
      ],
      'GMAIL',
      TOOLS,
    );

    expect(text).toBe('2 tools match "GMAIL":\n\ndraft — Write a Gmail draft\ngmail_send — Send an email');
  });

  it('says so when nothing matches the word', () => {
    const text = listForChat([{ name: 'web_fetch', description: 'Fetch a page' }], 'gmail', TOOLS);
    expect(text).toBe('No tools match "gmail". Send /tools for the whole list.');
  });

  it('says there are none when the list is empty', () => {
    expect(listForChat([], '', TOOLS)).toBe('(no tools registered)');
  });

  it('uses the singular for one entry', () => {
    const skills = { noun: 'skills', command: '/skills', empty: '(no skills discovered)' };
    expect(listForChat([{ name: 'pdf', description: 'Read PDFs' }], '', skills)).toMatch(/^1 skill\. /);
    expect(listForChat([{ name: 'pdf', description: 'Read PDFs' }], 'pdf', skills)).toMatch(/^1 skill matches "pdf":/);
  });
});

describe('splitPlainText: a reply cut to a chat message limit', () => {
  it('leaves a short text whole and sends nothing for an empty one', () => {
    expect(splitPlainText('hello', 10)).toEqual(['hello']);
    expect(splitPlainText('', 10)).toEqual([]);
  });

  it('cuts at line ends, every part within the limit, losing no line', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`);
    const parts = splitPlainText(lines.join('\n'), 100);

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(100);
    expect(parts.join('\n')).toBe(lines.join('\n'));
  });

  it('cuts a line longer than the limit, without splitting an emoji in half', () => {
    const text = `${'a'.repeat(9)}😀${'b'.repeat(5)}`;
    const parts = splitPlainText(text, 10);

    for (const part of parts) expect(part.length).toBeLessThanOrEqual(10);
    expect(parts.join('')).toBe(text);
    expect(parts[0]).toBe('a'.repeat(9));
  });
});
