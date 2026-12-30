import { describe, expect, it } from 'vitest';
import { rankTools, type RankedTool } from './tool-ranking.js';

const tool = (name: string, description = ''): RankedTool => ({ name, description });
const names = (query: string, tools: ReadonlyArray<RankedTool>): string[] =>
  rankTools(query, tools).map((t) => t.name);

describe('which tools match', () => {
  it('finds a word in the name or in the description', () => {
    const tools = [tool('send_message'), tool('Notify', 'Send a note.'), tool('Read', 'Read a file.')];
    expect(names('send', tools)).toEqual(['send_message', 'Notify']);
  });

  it('splits a name at everything that is not a letter or a digit', () => {
    const tools = [tool('mcp__gmail__send_message')];
    for (const word of ['mcp', 'gmail', 'send', 'message']) {
      expect(names(word, tools)).toEqual(['mcp__gmail__send_message']);
    }
  });

  it('matches whole words only', () => {
    expect(names('mail', [tool('email'), tool('mailbox'), tool('x', 'gmail, mail2')])).toEqual([]);
    expect(names('mail', [tool('x', 'mailbox, email, then mail.')])).toEqual(['x']);
  });

  it('keeps letters and digits together in one word', () => {
    const tools = [tool('base64_encode'), tool('base')];
    expect(names('base64', tools)).toEqual(['base64_encode']);
    expect(names('base', tools)).toEqual(['base']);
  });

  it('ignores words shorter than three characters', () => {
    expect(names('go to it', [tool('go_to_it', 'go to it')])).toEqual([]);
    expect(names('go get it', [tool('go_it'), tool('get')])).toEqual(['get']);
  });

  it('ignores case on both sides', () => {
    expect(names('SEND', [tool('send')])).toEqual(['send']);
    expect(names('send', [tool('SEND'), tool('x', 'Send')])).toEqual(['SEND', 'x']);
  });

  it.each([
    ['Polish', 'WYŚLIJ', 'Żeby coś wysłać, wyślij wiadomość.'],
    ['Russian', 'письмо', 'Отправить ПИСЬМО другу'],
    ['Greek', 'ΟΔΟΣ', 'Μία οδος.'],
    ['Hindi', 'संदेश', 'एक संदेश भेजें'],
    ['Arabic digits', '١٢٣', 'رقم ١٢٣ هنا'],
    ['letters outside the basic plane', '𐐨𐐩𐐪', 'x 𐐀𐐁𐐂 x'],
  ])('understands words in %s', (_language, query, description) => {
    expect(names(query, [tool('other', 'Something else.'), tool('x', description)])).toEqual(['x']);
  });

  it('counts characters, not code units, towards the three', () => {
    expect(names('𐐨𐐩', [tool('x', '𐐨𐐩')])).toEqual([]);
  });

  it('separates a word from an emoji next to it', () => {
    expect(names('send', [tool('x', '✉\uFE0Fsend'), tool('y', '1\uFE0F\u20E3send')])).toEqual(['x', 'y']);
  });

  it.each(['', '   ', '__ - !', 'a an to'])('matches nothing for the query %j', (query) => {
    expect(names(query, [tool('a an to', 'a an to'), tool('')])).toEqual([]);
  });

  it('is not confused by words that are also object properties', () => {
    expect(names('constructor', [tool('x', 'toString')])).toEqual([]);
    expect(names('constructor', [tool('x', 'The constructor.')])).toEqual(['x']);
  });
});

describe('the order of the tools', () => {
  it('puts the exact name before a tool with more of the query in its description', () => {
    const tools = [tool('email_send', 'Send an email.'), tool('send_email', 'Deliver it.')];
    expect(names('send_email', tools)).toEqual(['send_email', 'email_send']);
    expect(names('send email', tools)).toEqual(['email_send', 'send_email']);
  });

  it('puts the exact name first when it was given later and everything else is a tie', () => {
    const tools = [tool('session_recall', 'Recall a session.'), tool('recall', 'Recall a message.')];
    expect(names('to recall', tools)).toEqual(['session_recall', 'recall']);
    expect(names('recall', tools)).toEqual(['recall', 'session_recall']);
  });

  it('then prefers more different words of the query, wherever they are', () => {
    const tools = [tool('send_email'), tool('x', 'Send an email with an attachment.')];
    expect(names('send email attachment', tools)).toEqual(['x', 'send_email']);
  });

  it('counts a word found in both name and description as one word', () => {
    const tools = [tool('send', 'Send.'), tool('x', 'Send an email.')];
    expect(names('send email', tools)).toEqual(['x', 'send']);
  });

  it('then prefers more of them in the name', () => {
    const tools = [tool('send_a', 'Send an email.'), tool('send_email')];
    expect(names('send email', tools)).toEqual(['send_email', 'send_a']);
  });

  it('then prefers more of them in the description', () => {
    const tools = [tool('send_a', 'An email.'), tool('send_b', 'Send an email.')];
    expect(names('send email', tools)).toEqual(['send_b', 'send_a']);
  });

  it('then keeps the given order', () => {
    const tools = ['send_c', 'send_a', 'send_b'].map((name) => tool(name));
    expect(names('send', tools)).toEqual(['send_c', 'send_a', 'send_b']);
    expect(names('send', tools.toReversed())).toEqual(['send_b', 'send_a', 'send_c']);
  });

  it('counts a word repeated in the query, the name or the description once', () => {
    const tools = [tool('a', 'Send send send.'), tool('b', 'Send an email.'), tool('c', 'Send.')];
    expect(names('send SEND send email', tools)).toEqual(['b', 'a', 'c']);
  });
});

describe('what is handed back', () => {
  it('returns the given objects and leaves the list as it was', () => {
    const first = { name: 'x', description: 'Send.', id: 1 };
    const second = { name: 'send', description: '', id: 2 };
    const tools = Object.freeze([first, second]);
    const ranked = rankTools('send', tools);
    expect(ranked[0]).toBe(second);
    expect(ranked[1]).toBe(first);
    expect(tools).toEqual([first, second]);
  });
});

describe('speed', () => {
  // Limits are far above the usual time, so that only a real slowdown fails on a busy machine.
  const elapsed = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };

  it('searches hundreds of tools with long descriptions quickly', () => {
    const text = 'Sends a message to a person — with an attachment, if there is one. '.repeat(60);
    const tools = Array.from({ length: 400 }, (_, i) => tool(`mcp__server${i}__send_message`, text));
    expect(elapsed(() => rankTools('send an email with an attachment to a person', tools))).toBeLessThan(200);
  });

  it.each([
    ['one endless word', 'a'.repeat(1_000_000)],
    ['words too short to count', 'ab '.repeat(333_000)],
    ['only separators', '_'.repeat(1_000_000)],
    ['near misses', 'aaab '.repeat(200_000)],
  ])('stays quick on a very long text of %s', (_kind, text) => {
    const long = 'a'.repeat(50_000);
    const query = `aaa ${long} ${long}b b${long} ${long}b${long}`;
    expect(elapsed(() => rankTools(query, [tool(text, text)]))).toBeLessThan(1_000);
  });
});
