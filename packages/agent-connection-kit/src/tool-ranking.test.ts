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

  it.each([
    ['用telegram发送消息', 'telegram_send_message'],
    ['从vault读取密钥', 'vault_get'],
    ['新しいwebhookを作成', 'webhook_create'],
    ['wyślij do telegramów', 'telegram_send_message'],
  ])('finds the Latin word inside %s', (query, wanted) => {
    expect(names(query, [tool('telegram_send_message'), tool('vault_get'), tool('webhook_create')])).toEqual([wanted]);
  });

  it('finds a Latin word that stands inside other letters in the description', () => {
    expect(names('telegram', [tool('x', '发送telegram消息'), tool('y', '发送telegrams消息')])).toEqual(['x']);
  });

  it('takes a word of other letters only as a whole', () => {
    expect(names('消息箱', [tool('x', '发送消息箱'), tool('y', '消息箱')])).toEqual(['y']);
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

  it('then prefers more different words of the query in the name, whatever the descriptions hold', () => {
    const tools = [tool('x', 'Send an email with an attachment.'), tool('send_a'), tool('send_email')];
    expect(names('send email attachment', tools)).toEqual(['send_email', 'send_a', 'x']);
  });

  it('then prefers more of them in name and description together', () => {
    const tools = [tool('send_a'), tool('send_b', 'Send an email.')];
    expect(names('send email', tools)).toEqual(['send_b', 'send_a']);
  });

  it('counts a word found in both name and description as one word', () => {
    const tools = [tool('send_a', 'Send.'), tool('send_b', 'An email.')];
    expect(names('send email', tools)).toEqual(['send_b', 'send_a']);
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

describe('a request in whole sentences', () => {
  // Words such as "page", "read" and "wait" stand in many long descriptions; what a tool is for stands in its name.
  const TOOLS = [
    tool('discord_call', 'Call the person on Discord voice and say the reason out loud first. Use it for news worth their voice; for anything else write.'),
    tool('browser_batch', 'Do several things to a page and read it once at the end. A read of a large page costs thousands of tokens. Use it when you know the next few steps: fill these fields, press Enter, read the result.'),
    tool('browser_find', 'Look something up on the current page and get back only the rows that match, such as "Save button". Far cheaper than reading the page, and it searches all of it, what a read left out too.'),
    tool('browser_point', 'Act at a place in your latest picture of the page: click, press or drag there, with a button held or not. The text of the page is not needed, and it works until the page has changed.'),
    tool('browser_click', 'Click an element by its uid. It is scrolled into view, and the click is refused if something covers it.'),
    tool('browser_wait', 'Wait until the page shows a text, for an answer that takes a while.'),
    tool('session_recall', 'Search what we did in this session: this kind of record is made for work you cannot see any more. Use it to read what was decided from the start.'),
    tool('load_skill', 'Fetch the full body of a skill by name.'),
    tool('synthesize_skill', 'Draft and persist a new Markdown skill for the given intent.'),
    tool('memory_save', 'Persist a memory to long-term storage.'),
    tool('set_voice', 'Choose which text-to-speech backend read-aloud uses.'),
    tool('workflow_run', 'Run a saved workflow now by name and return the final output.'),
  ];

  it.each([
    ['change the voice that reads the answers out loud', 'set_voice'],
    ['load the skill for this kind of work and read it', 'load_skill'],
    ['click a button on the page', 'browser_click'],
    ['wait until the page has loaded and the text is there', 'browser_wait'],
    ['save this to memory so you know it next time', 'memory_save'],
    ['run the workflow with this input and wait for the result', 'workflow_run'],
  ])('%s: %s comes first', (query, wanted) => {
    expect(names(query, TOOLS)[0]).toBe(wanted);
  });

  it('keeps a tool found by its description in the list, after those found by their name', () => {
    expect(names('make a new skill from what we did', TOOLS)).toEqual(['synthesize_skill', 'load_skill', 'session_recall', 'browser_find']);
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
    expect(elapsed(() => rankTools('send an email with an attachment to a person', tools))).toBeLessThan(1_000);
  });

  it.each([
    ['one endless word', 'a'.repeat(1_000_000)],
    ['one endless word of mixed letters', 'aé'.repeat(500_000)],
    ['words too short to count', 'ab '.repeat(333_000)],
    ['only separators', '_'.repeat(1_000_000)],
    ['near misses', 'aaab '.repeat(200_000)],
  ])('stays quick on a very long text of %s', (_kind, text) => {
    const long = 'a'.repeat(50_000);
    const query = `aaa ${long} ${long}b b${long} ${long}b${long}`;
    expect(elapsed(() => rankTools(query, [tool(text, text)]))).toBeLessThan(1_000);
  });
});
