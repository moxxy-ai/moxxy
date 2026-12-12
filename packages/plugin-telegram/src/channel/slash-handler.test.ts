import { describe, expect, it } from 'vitest';
import type { Bot, Context } from 'grammy';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { asSkillId, defineTool, z } from '@moxxy/sdk';
import { publishBotCommands, runSlash, type SlashCallbacks } from './slash-handler.js';

const session = () => new Session({ cwd: '/tmp', logger: silentLogger, permissionResolver: autoAllowResolver });

/** Telegram rejects a message longer than this, and the person then gets nothing. */
const TELEGRAM_LIMIT = 4096;

async function send(text: string, over: Partial<SlashCallbacks> = {}, s: Session = session()) {
  const replies: string[] = [];
  const ctx = {
    reply: async (t: string) => {
      if (t.length > TELEGRAM_LIMIT) throw new Error('Bad Request: message is too long');
      replies.push(t);
    },
  } as unknown as Context;
  await runSlash(ctx, text, { session: s, voiceReplies: false }, {
    toggleYolo: async () => true,
    setVoiceReplies: async () => undefined,
    model: { run: async () => '', choices: async () => ({ current: null, options: [] }) },
    performSessionAction: async () => undefined,
    ...over,
  });
  return replies;
}

describe('/auto-approve on Telegram', () => {
  it.each(['/auto-approve', '/auto_approve', '/yolo'])('%s switches the shared auto-approve', async (command) => {
    let toggled = 0;
    const replies = await send(command, {
      toggleYolo: async () => {
        toggled += 1;
        return true;
      },
    });

    expect(toggled).toBe(1);
    expect(replies[0]).toMatch(/auto-approve ON/);
  });

  it('says tool prompts resume when it is switched off', async () => {
    const replies = await send('/auto-approve', { toggleYolo: async () => false });
    expect(replies[0]).toMatch(/auto-approve OFF/);
  });
});

describe('/call on Telegram', () => {
  it('explains that Telegram bots cannot call, and offers a voice message instead', async () => {
    const [reply] = await send('/call');
    expect(reply).toMatch(/Telegram does not let bots/);
    expect(reply).toMatch(/voice message/);
  });
});

describe('the command menu Telegram shows', () => {
  it('lists /auto_approve (Telegram command names take no hyphen) and /call, not the /yolo alias', async () => {
    let published: Array<{ command: string }> = [];
    const bot = {
      api: {
        setMyCommands: async (commands: Array<{ command: string }>) => {
          published = commands;
          return true;
        },
      },
    } as unknown as Bot;

    await publishBotCommands(bot, session());

    const names = published.map((c) => c.command);
    expect(names).toEqual(expect.arrayContaining(['auto_approve', 'call', 'model', 'voice']));
    expect(names).not.toContain('yolo');
    expect(names.every((n) => /^[a-z0-9_]{1,32}$/.test(n))).toBe(true);
  });
});

const LONG = 'A long explanation of what this does. '.repeat(4);

function sessionWithTools(count: number): Session {
  const s = session();
  for (let i = 0; i < count; i += 1) {
    s.tools.register(
      defineTool({
        name: `tool_${String(i).padStart(3, '0')}`,
        description: `Does thing ${i}. ${LONG}`,
        inputSchema: z.object({}),
        handler: () => 'ok',
      }),
    );
  }
  s.tools.register(
    defineTool({ name: 'gmail_send', description: 'Send an email', inputSchema: z.object({}), handler: () => 'ok' }),
  );
  return s;
}

describe('/tools on Telegram', () => {
  it('answers with every tool name even when there are hundreds, each message within Telegram\'s limit', async () => {
    const s = sessionWithTools(486);
    const replies = await send('/tools', {}, s);

    expect(replies.length).toBeGreaterThan(0);
    const all = replies.join('\n');
    for (const tool of s.tools.list()) expect(all).toContain(tool.name);
    expect(all).toMatch(/^487 tools\. Send \/tools <word>/);
  });

  it('with a word, shows the matching tools with what they do', async () => {
    const replies = await send('/tools gmail', {}, sessionWithTools(3));
    expect(replies).toEqual(['1 tool matches "gmail":\n\ngmail_send — Send an email']);
  });
});

describe('/skills on Telegram', () => {
  it('answers with every skill name, each message within Telegram\'s limit', async () => {
    const s = session();
    for (let i = 0; i < 120; i += 1) {
      s.skills.register({
        id: asSkillId(`user/skill-${i}`),
        path: `/skills/skill-${i}.md`,
        scope: 'user',
        frontmatter: { name: `skill-${i}`, description: `Skill ${i}. ${LONG}` },
        body: '',
      });
    }
    const replies = await send('/skills', {}, s);

    const all = replies.join('\n');
    expect(all).toMatch(/^120 skills\. Send \/skills <word>/);
    for (let i = 0; i < 120; i += 1) expect(all).toContain(`skill-${i}`);
  });
});

describe('a command with a long answer on Telegram', () => {
  it('arrives in parts within Telegram\'s limit instead of not at all', async () => {
    const s = session();
    const lines = Array.from({ length: 400 }, (_, i) => `workflow ${i} — ${LONG}`);
    s.commands.register({
      name: 'workflows',
      description: 'List workflows',
      handler: async () => ({ kind: 'text' as const, text: lines.join('\n') }),
    });
    const replies = await send('/workflows', {}, s);

    expect(replies.length).toBeGreaterThan(1);
    expect(replies.join('\n')).toBe(lines.join('\n'));
  });
});
