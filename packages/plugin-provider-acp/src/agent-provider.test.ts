/**
 * The OpenCode agent connection, end to end: a real Moxxy session and loop
 * drive `agentStep`, and OpenCode itself is the stand-in at the `opencode acp`
 * boundary (fake-opencode.testkit.ts). Nothing between them is replaced.
 */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v3';
import { AGENT_CONNECTION_PLUGIN_ID, AUTO_APPROVE_PLUGIN_ID, AUTO_APPROVE_SUBTYPE, QUESTION_ASKED, SAY_FIRST_NOTE, SELF_REFERENCE_NOTE, agentSessionFromEvents, agentSessionReplacedNotice, autoApproveFromEvents, createDeferredPermissionResolver, definePlugin, defineTool, type MoxxyEvent, type PermissionResolver, type QuestionItem, type Skill, type ToolDef } from '@moxxy/sdk';
import { buildSynthesizeSkillPlugin, collectTurn, newTurnId, type Session } from '@moxxy/core';
import { FakeProvider, addFakeProvider, createFakeSession, hurryPauses, textReply } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { planModePlugin } from '@moxxy/mode-plan';
import { goalModePlugin } from '@moxxy/mode-goal';
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { AcpAgentProvider } from './agent-provider.js';
import { toolsLentTo, type AcpAgentSession } from './acp-session.js';
import { OPENCODE_AGENT } from './agents.js';
import { readOpenCodeSkillNames } from './opencode-skills.js';
import { FakeOpenCode, OPENCODE_DEFAULT_RULES, type FakeBackgroundTask, type FakeOpenCodeDefaults, type OpenCodeScene } from './fake-opencode.testkit.js';

const sessions: Session[] = [];
const pools: AgentSessionPool<AcpAgentSession>[] = [];
let normalPauses = (): void => undefined;
afterEach(async () => {
  normalPauses();
  await Promise.all(pools.splice(0).map((pool) => pool.closeAll()));
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});

function connect(scene: OpenCodeScene, defaults: FakeOpenCodeDefaults = {}, model = 'opencode/big-pickle', agent = OPENCODE_AGENT) {
  const opencode = new FakeOpenCode(scene, defaults);
  const pool = new AgentSessionPool<AcpAgentSession>({ limit: 4 });
  pools.push(pool);
  const provider = new AcpAgentProvider({
    agent,
    startAgent: opencode.start,
    readRules: opencode.readRules,
    readMcpServers: opencode.readMcpServers,
    readSkillNames: readOpenCodeSkillNames({ home: defaults.home ?? '/home/nobody' }),
    sessions: pool,
    model,
  });
  const session = createFakeSession({ provider, cwd: '/work/app' });
  sessions.push(session);
  session.pluginHost.registerStatic(defaultModePlugin);
  return { opencode, session, provider, pool };
}

const texts = (sent: Record<string, unknown> | undefined) => ((sent as { prompt: Array<{ text: string }> } | undefined)?.prompt ?? []).map((block) => block.text);
const said = (events: ReadonlyArray<MoxxyEvent>) =>
  events.flatMap((e) => (e.type === 'assistant_message' && e.source === 'model' ? [e.content] : []));
const replacedNotices = (events: ReadonlyArray<MoxxyEvent>) => events.flatMap((event) => agentSessionReplacedNotice(event) ?? []);
/** The person picks this option of every question. */
function chooseWhenAsked(session: Session, label: string): void {
  session.questions.attachSurface();
  session.log.subscribe((event) => {
    if (event.type !== 'plugin_event' || event.subtype !== QUESTION_ASKED) return;
    const { questionId, questions } = event.payload as { questionId: string; questions: QuestionItem[] };
    const chosen = questions.map(({ id, options }) => [id, { selected: options.filter((option) => option.label === label).map((option) => option.id) }]);
    void session.questions.answer(questionId, Object.fromEntries(chosen));
  });
}
const shownCalls = (events: ReadonlyArray<MoxxyEvent>) =>
  events.flatMap((e) => (e.type === 'tool_call_requested' ? [{ name: e.name, input: e.input }] : []));
const allowAll: PermissionResolver = { name: 'allow-all', check: async () => ({ mode: 'allow' }) };
const personSays = (reason: string): PermissionResolver => ({ name: 'person', check: async () => ({ mode: 'deny', reason }) });

describe('a turn on the OpenCode agent connection', () => {
  it('starts OpenCode in the conversation folder with only Moxxy MCP server added, and shows what OpenCode did', async () => {
    const { opencode, session } = connect(async (turn) => {
      await turn.tool('bash', 'execute', { command: 'echo spike-ok', cwd: '/work/app', description: 'Print a word' }, 'spike-ok\n', { title: 'echo spike-ok' });
      turn.usage({ inputTokens: 200, outputTokens: 30, thoughtTokens: 10, cachedReadTokens: 1000, totalTokens: 1240 });
      turn.say(`You said: ${turn.text}`);
    });

    const events = await collectTurn(session, 'Run echo spike-ok');

    const server = opencode.last;
    expect(server.cwd).toBe('/work/app');
    expect(server.sent('initialize')[0]).toEqual({
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'moxxy', title: 'Moxxy', version: expect.any(String) },
    });
    const [created] = server.sent('session/new');
    expect(created).toEqual({
      cwd: '/work/app',
      mcpServers: [
        {
          type: 'http',
          name: 'moxxy',
          url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/),
          headers: [{ name: 'Authorization', value: expect.stringMatching(/^Bearer /) }],
        },
      ],
    });
    // OpenCode runs as the person set it up: Moxxy changes no setting it does not need to.
    expect(server.sent('session/set_config_option')).toEqual([]);
    expect(server.sent('session/prompt')[0]).toEqual({ sessionId: 'ses_1', prompt: [{ type: 'text', text: 'Run echo spike-ok' }] });
    expect(shownCalls(events)).toEqual([{ name: 'Bash', input: { command: 'echo spike-ok', description: 'Print a word' } }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_call_requested', name: 'Bash', executedBy: 'provider' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: true, output: 'spike-ok\n' }));
    expect(said(events)).toEqual(['You said: Run echo spike-ok']);
    expect(events).toContainEqual(expect.objectContaining({ type: 'provider_response', inputTokens: 200, outputTokens: 40, cacheReadTokens: 1000 }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'agent_session', payload: { provider: 'opencode', sessionId: 'ses_1' } }));
  });

  it('shows OpenCode file, search and web tools under Moxxy names, and its message before each tool as its own', async () => {
    const { session } = connect(async (turn) => {
      turn.think('Look first.');
      turn.say('Reading.');
      await turn.tool('read', 'read', { filePath: '/work/app/math.js', limit: 20 }, 'export const add = (a, b) => a - b;', { title: 'math.js' });
      await turn.tool('glob', 'search', { pattern: '**/*.js' }, '/work/app/math.js', { title: '**/*.js' });
      await turn.tool('grep', 'search', { pattern: 'add\\(', path: '/work/app', include: '*.js' }, 'Found 1 match', { title: 'add\\(' });
      await turn.tool('edit', 'edit', { filePath: '/work/app/math.js', oldString: 'a - b', newString: 'a + b' }, 'Edit applied successfully.', { title: 'math.js' });
      await turn.tool('write', 'edit', { filePath: '/work/app/README.md', content: '# app' }, 'Wrote file successfully.', { title: 'README.md' });
      await turn.tool('webfetch', 'fetch', { url: 'https://example.com', format: 'markdown' }, '# Example', { title: 'https://example.com' });
      await turn.tool('todowrite', 'other', { todos: [{ content: 'fix add', status: 'completed' }] }, '[]', { title: '1 todos' });
      turn.say('Fixed add.');
    });

    const events = await collectTurn(session, 'fix add');

    expect(shownCalls(events)).toEqual([
      { name: 'Read', input: { file_path: '/work/app/math.js', limit: 20 } },
      { name: 'Glob', input: { pattern: '**/*.js' } },
      { name: 'Grep', input: { pattern: 'add\\(', path: '/work/app', glob: '*.js' } },
      { name: 'Edit', input: { file_path: '/work/app/math.js', old_string: 'a - b', new_string: 'a + b' } },
      { name: 'Write', input: { file_path: '/work/app/README.md', content: '# app' } },
      { name: 'web_fetch', input: { url: 'https://example.com', format: 'markdown' } },
      { name: 'TodoWrite', input: { todos: [{ content: 'fix add', status: 'completed' }] } },
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'reasoning_message', content: 'Look first.' }));
    const messages = events.filter((e) => e.type === 'assistant_message' && e.source === 'model');
    expect(messages).toEqual([
      expect.objectContaining({ content: 'Reading.', stopReason: 'tool_use' }),
      expect.objectContaining({ content: 'Fixed add.', stopReason: 'end_turn' }),
    ]);
  });

  it('reports a tool OpenCode saw fail as failed', async () => {
    const { session } = connect(async (turn) => {
      await turn.tool('bash', 'execute', { command: 'false' }, '', { fails: 'exit code 1' });
      turn.say('It failed.');
    });

    const events = await collectTurn(session, 'run false');

    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: false, error: expect.objectContaining({ message: 'exit code 1' }) }));
  });

  it('runs the model and effort the person picked, and changes them only when they differ', async () => {
    const { opencode, session } = connect(async (turn) => turn.say(`${turn.session.model} ${turn.session.effort ?? '-'}`), {}, 'opencode/space-bunny-free');
    session.reasoning = { effort: 'medium' };

    const first = await collectTurn(session, 'which model?');
    const second = await collectTurn(session, 'again');

    expect(opencode.last.sent('session/set_config_option')).toEqual([
      { sessionId: 'ses_1', configId: 'model', value: 'opencode/space-bunny-free' },
      { sessionId: 'ses_1', configId: 'effort', value: 'medium' },
    ]);
    expect([...said(first), ...said(second)]).toEqual(['opencode/space-bunny-free medium', 'opencode/space-bunny-free medium']);
  });

  it('leaves the effort alone when the model offers no such level', async () => {
    const { opencode, session } = connect(async (turn) => turn.say('ok'));
    session.reasoning = { effort: 'medium' };

    await collectTurn(session, 'hi');

    expect(opencode.last.sent('session/set_config_option')).toEqual([]);
  });

  it('says so when OpenCode has no such model', async () => {
    const { session } = connect(async (turn) => turn.say('ok'), {}, 'openai/gpt-0');

    const events = await collectTurn(session, 'hi');

    expect(events).toContainEqual(expect.objectContaining({ type: 'error', kind: 'fatal', message: expect.stringContaining('openai/gpt-0') }));
  });

  it('hands OpenCode the person images with the message', async () => {
    const { opencode, session } = connect(async (turn) => turn.say(`${turn.prompt.length} parts`));

    await collectTurn(session, 'what is this?', {
      attachments: [{ kind: 'image', mediaType: 'image/png', content: 'iVBORw0KGgo=', name: 'shot.png' }],
    });

    const prompt = opencode.last.sent('session/prompt')[0]?.prompt;
    expect(prompt).toEqual(expect.arrayContaining([{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }]));
  });

  it('keeps the same OpenCode session for the next message of the conversation', async () => {
    const { opencode, session } = connect(async (turn) => turn.say(turn.text === 'first' ? 'one' : 'two'));

    await collectTurn(session, 'first');
    const second = await collectTurn(session, 'second');

    expect(opencode.servers).toHaveLength(1);
    expect(opencode.last.sent('session/new')).toHaveLength(1);
    expect(opencode.last.sent('session/prompt')).toHaveLength(2);
    expect(said(second)).toEqual(['two']);
  });

  it('loads the session in a new OpenCode when the old one was closed, without showing the history OpenCode replays', async () => {
    const { opencode, session, pool } = connect(async (turn) => turn.say(turn.text === 'remember MARMOT-55' ? 'noted' : 'MARMOT-55'));
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));

    const next = await collectTurn(session, 'which word?');

    expect(opencode.servers).toHaveLength(2);
    expect(opencode.servers[0]?.closed).toBe(true);
    expect(opencode.last.sent('session/load')[0]).toMatchObject({ sessionId: 'ses_1', cwd: '/work/app', mcpServers: [expect.objectContaining({ name: 'moxxy' })] });
    expect(opencode.last.sent('session/new')).toHaveLength(0);
    expect(said(next)).toEqual(['MARMOT-55']);
  });

  it('hears, when the person comes back to it, what the conversation did on another connection meanwhile', async () => {
    const { opencode, session, provider } = connect(async (turn) => turn.say('ok'));
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('Renamed it to orders.')] }));

    await collectTurn(session, 'use port 5433');
    session.providers.setActive('stand-in');
    await collectTurn(session, 'rename the table to orders');
    session.providers.setActive(provider.name);
    await collectTurn(session, 'what did you rename?');
    await collectTurn(session, 'thanks');

    expect(opencode.last.sent('session/new')).toHaveLength(1);
    const [, back, after] = opencode.last.sent('session/prompt');
    const [note, prompt] = (back?.prompt ?? []) as Array<{ text: string }>;
    expect(note?.text).toMatch(/another connection/);
    expect(note?.text).toContain('### Turn 2\nPerson: rename the table to orders\nAgent: Renamed it to orders.');
    expect(note?.text).not.toContain('use port 5433');
    expect(prompt?.text).toBe('what did you rename?');
    expect(after?.prompt).toEqual([{ type: 'text', text: 'thanks' }]);
  });

  it('hears two messages sent at once in order and once, also when OpenCode ended in the meantime', async () => {
    const { opencode, session, pool } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'use port 5433');
    opencode.last.crash();
    await expect.poll(() => pool.running(String(session.id))?.isAlive).toBe(false);

    await Promise.all(['add an index', 'rename the table'].map((prompt) => collectTurn(session, prompt)));

    expect(opencode.servers.map((server) => server.sent('session/prompt').map(texts))).toEqual([[['use port 5433']], [['add an index'], ['rename the table']]]);
  });

  it('starts a new session with the conversation so far when OpenCode no longer has the old one', async () => {
    const { opencode, session, pool } = connect(async (turn) => turn.say('port 5433 it is'), { api: true });
    await collectTurn(session, 'use port 5433');
    await pool.close(String(session.id));
    opencode.saved.clear();

    const events = await collectTurn(session, 'which port?');
    const later = await collectTurn(session, 'thanks');

    expect(replacedNotices(events)).toEqual([expect.stringMatching(/^OpenCode goes on in a new session because its earlier one no longer exists/)]);
    expect(replacedNotices(later)).toEqual([]);
    expect(opencode.last.sent('session/new')).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'agent_session', payload: { provider: 'opencode', sessionId: 'ses_2' } }));
    const [first, second] = opencode.last.sent('session/prompt');
    const [note, prompt] = (first?.prompt ?? []) as Array<{ text: string }>;
    expect(note?.text).toMatch(/^Your earlier session for this conversation is not in use any more/);
    expect(note?.text).toContain('### Turn 1\nPerson: use port 5433\nAgent: port 5433 it is');
    expect(prompt?.text).toBe('which port?');
    expect(second?.prompt).toEqual([{ type: 'text', text: 'thanks' }]);
  });

  describe('a message OpenCode did not take', () => {
    const failure = { error: { code: -32603, message: 'the model could not be reached' } } as const;

    it('leaves the conversation so far for the next one', async () => {
      const { opencode, session, provider } = connect(async (turn) => (turn.text.endsWith('which port?') ? failure : turn.say('ok')));
      addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('port 5433 it is')] }));
      session.providers.setActive('stand-in');
      await collectTurn(session, 'use port 5433');
      session.providers.setActive(provider.name);

      await collectTurn(session, 'which port?');
      await collectTurn(session, 'and now?');
      await collectTurn(session, 'thanks');

      const [, taken, after] = opencode.last.sent('session/prompt').map(texts);
      expect(taken?.[0]).toContain('### Turn 1\nPerson: use port 5433\nAgent: port 5433 it is');
      expect(taken?.at(-1)).toBe('and now?');
      expect(taken).toHaveLength(2);
      expect(after).toEqual(['thanks']);
    });

    it('leaves what another connection did for the next one', async () => {
      const { opencode, session, provider } = connect(async (turn) => (turn.text.endsWith('add an index') ? failure : turn.say('ok')));
      addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('Renamed it to orders.')] }));
      await collectTurn(session, 'use port 5433');
      session.providers.setActive('stand-in');
      await collectTurn(session, 'rename the table to orders');
      session.providers.setActive(provider.name);

      await collectTurn(session, 'add an index');
      await collectTurn(session, 'what was renamed?');

      const [, , back] = opencode.last.sent('session/prompt').map(texts);
      expect(back?.[0]).toContain('### Turn 2\nPerson: rename the table to orders');
    });

    it('leaves the reason of a refusal for the next one', async () => {
      const { opencode, session } = connect(async (turn) => {
        if (turn.text === 'push it') await turn.tool('bash', 'execute', { command: 'git push --force' }, '', { ask: true });
        else if (turn.text.endsWith('go on') || !turn.text.endsWith('?')) return failure;
        else turn.say('ok');
      });
      session.setPermissionResolver(personSays('no force pushes'));
      await collectTurn(session, 'push it');

      await collectTurn(session, 'go on');
      await collectTurn(session, 'and now?');

      expect(texts(opencode.last.sent('session/prompt').at(-1))).toEqual([expect.stringContaining('Person: go on\n'), expect.stringContaining('no force pushes'), 'and now?']);
    });

    it("leaves Moxxy's rules for the next one, on an agent that gets them with its first message", async () => {
      const { opencode, session } = connect(async (turn) => (turn.text.endsWith('fix the test') ? failure : turn.say('ok')), {}, undefined, { ...OPENCODE_AGENT, rulesWithFirstMessage: true });

      await collectTurn(session, 'fix the test');
      await collectTurn(session, 'try again');
      await collectTurn(session, 'thanks');

      const [, taken, after] = opencode.last.sent('session/prompt').map(texts);
      expect(taken?.[0]).toContain(SAY_FIRST_NOTE);
      expect(taken?.at(-1)).toBe('try again');
      expect(after).toEqual(['thanks']);
    });

    it.each([
      ['is told again when it was stopped before OpenCode did anything', false, [expect.stringContaining('Person: use port 5433\n'), 'which port?']],
      ['is not told again once OpenCode was at work on it', true, ['which port?']],
    ])('%s', async (_what, atWork, next) => {
      const controller = new AbortController();
      const { opencode, session } = connect(async (turn) => {
        if (turn.text !== 'use port 5433') return turn.say('ok');
        if (atWork) turn.think('A port.');
        controller.abort();
        await new Promise(() => undefined);
      });
      await collectTurn(session, 'use port 5433', { signal: controller.signal });

      await collectTurn(session, 'which port?');

      expect(texts(opencode.last.sent('session/prompt')[1])).toEqual(next);
    });

    it('leaves the conversation for a new OpenCode when the first one was stopped before its first word', async () => {
      const controller = new AbortController();
      const { opencode, session, pool } = connect(async (turn) => {
        if (turn.text === 'use port 5433') {
          controller.abort();
          await new Promise(() => undefined);
        }
        turn.say('ok');
      });
      await collectTurn(session, 'use port 5433', { signal: controller.signal });
      await pool.close(String(session.id));

      await collectTurn(session, 'which port?');

      expect(opencode.last.sent('session/load')).toHaveLength(1);
      expect(texts(opencode.last.sent('session/prompt')[0])[0]).toContain('Person: use port 5433');
    });
  });

  describe("an agent that keeps an MCP server's instructions out of its prompt", () => {
    const FILES_INSTRUCTIONS_AWAY = { ...OPENCODE_AGENT, rulesWithFirstMessage: true };
    type Sent = { prompt: Array<{ text: string }> };

    it("gets Moxxy's two rules once, beside the first message of its session, which stays as the person wrote it", async () => {
      const { opencode, session } = connect(async (turn) => turn.say('ok'), {}, undefined, FILES_INSTRUCTIONS_AWAY);

      await collectTurn(session, 'fix the test');
      await collectTurn(session, 'thanks');

      const [first, second] = opencode.last.sent('session/prompt') as Sent[];
      const [rules, message, ...rest] = first?.prompt ?? [];
      expect(rules?.text).toContain(SELF_REFERENCE_NOTE);
      expect(rules?.text).toContain(SAY_FIRST_NOTE);
      expect(message?.text).toBe('fix the test');
      expect(rest).toEqual([]);
      expect(second?.prompt).toEqual([{ type: 'text', text: 'thanks' }]);
    });

    it('is not told again when its session is loaded, and is when a new one replaces a lost one', async () => {
      const { opencode, session, pool } = connect(async (turn) => turn.say('ok'), { api: true }, undefined, FILES_INSTRUCTIONS_AWAY);
      await collectTurn(session, 'use port 5433');

      await pool.close(String(session.id));
      await collectTurn(session, 'which port?');
      const [loaded] = opencode.last.sent('session/prompt') as Sent[];
      await pool.close(String(session.id));
      opencode.saved.clear();
      await collectTurn(session, 'and now?');
      const [replaced] = opencode.last.sent('session/prompt') as Sent[];

      expect(loaded?.prompt).toEqual([{ type: 'text', text: 'which port?' }]);
      expect(replaced?.prompt).toHaveLength(3);
      expect(replaced?.prompt[0]?.text).toContain(SAY_FIRST_NOTE);
      expect(replaced?.prompt[1]?.text).toMatch(/^Your earlier session for this conversation is not in use any more/);
      expect(replaced?.prompt[2]?.text).toBe('and now?');
    });
  });

  it('lends OpenCode recall, which searches the whole conversation, beside the tools it lacks', () => {
    const tools = ['Read', 'recall', 'session_recall', 'ask_user'].map((name) => ({ name }) as ToolDef);

    expect(toolsLentTo(OPENCODE_AGENT, tools).map((tool) => tool.name)).toEqual(['recall', 'ask_user']);
  });

  it('starts OpenCode again when it fails to load the session once, instead of starting another session', async () => {
    normalPauses = hurryPauses();
    const { opencode, session, pool } = connect(async (turn) => turn.say(turn.text === 'remember MARMOT-55' ? 'noted' : 'MARMOT-55'), { api: true });
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));
    opencode.loadFailures = 1;

    const next = await collectTurn(session, 'which word?');

    expect(opencode.servers.slice(1).map((server) => server.sent('session/load').length)).toEqual([1, 1]);
    expect(opencode.last.sent('session/new')).toHaveLength(0);
    expect(said(next)).toEqual(['MARMOT-55']);
    expect(replacedNotices(next)).toEqual([]);
  });

  it('starts no other session when OpenCode keeps failing to load it and nobody can decide, and says what happened', async () => {
    normalPauses = hurryPauses();
    const { opencode, session, pool } = connect(async (turn) => turn.say('ok'), { api: true });
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));
    opencode.loadFailures = 4;

    const events = await collectTurn(session, 'which word?');
    const later = await collectTurn(session, 'and now?');

    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: expect.stringMatching(/^OpenCode could not open its saved session .*OpenCode service failure.*The session was kept/) }));
    expect(said(later)).toEqual(['ok']);
  });

  it('goes on in a new session with the conversation once the person chooses it', async () => {
    normalPauses = hurryPauses();
    const { opencode, session, pool } = connect(async (turn) => turn.say('ok'), { api: true });
    chooseWhenAsked(session, 'Start a new session with this conversation');
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));
    opencode.loadFailures = Infinity;

    const events = await collectTurn(session, 'which word?');

    expect(said(events)).toEqual(['ok']);
    expect(replacedNotices(events)).toEqual(['OpenCode goes on in a new session, and it was given the conversation so far.']);
    const [first] = opencode.last.sent('session/prompt') as Array<{ prompt: Array<{ text: string }> }>;
    expect(first?.prompt[0]?.text).toContain('Person: remember MARMOT-55');
    expect(agentSessionFromEvents(session.log.ofType('plugin_event'), 'opencode')).toBe('ses_2');
  });

  it('never replaces the session of an agent that cannot say what became of it', async () => {
    normalPauses = hurryPauses();
    const { savedSession: _cannotSay, ...silent } = OPENCODE_AGENT;
    const { opencode, session, pool } = connect(async (turn) => turn.say('ok'), { api: true }, undefined, silent);
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));
    opencode.saved.clear();

    const events = await collectTurn(session, 'which word?');

    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: expect.stringContaining('The session was kept') }));
  });
});

describe('the context window OpenCode reports', () => {
  it('replaces the 200k starting window of the turn model with the size OpenCode gives', async () => {
    const { session } = connect(async (turn) => {
      turn.server.update(turn.session, { sessionUpdate: 'usage_update', used: 12_000, size: 256_000 });
      turn.say('Hi.');
    });
    const windowOf = () =>
      session.getInfo().providers.find((p) => p.name === 'opencode')?.models.find((m) => m.id === 'opencode/big-pickle')?.contextWindow;
    expect(windowOf()).toBe(200_000);

    await collectTurn(session, 'hi');

    expect(windowOf()).toBe(256_000);
  });

  it('shows how full OpenCode says its context is, not the usage its turn added up', async () => {
    const { session } = connect(async (turn) => {
      turn.server.update(turn.session, { sessionUpdate: 'usage_update', used: 12_000, size: 256_000 });
      turn.say('Hi.');
      turn.usage({ inputTokens: 40_000, outputTokens: 300, totalTokens: 40_300 });
    });

    const events = await collectTurn(session, 'hi');

    expect(events.find((e) => e.type === 'provider_response')).toMatchObject({ contextTokens: 12_000 });
  });
});

describe('approvals: OpenCode asks, Moxxy answers', () => {
  it('asks the person when OpenCode asks, and tells OpenCode the answer', async () => {
    let allowed: boolean | undefined;
    const { opencode, session } = connect(async (turn) => {
      ({ allowed } = await turn.tool('read', 'read', { filePath: '/elsewhere/notes.md' }, '# Notes', { title: '/elsewhere/notes.md', ask: true }));
      if (allowed) turn.say('Read it.');
    });
    session.setPermissionResolver(allowAll);

    const events = await collectTurn(session, 'read /elsewhere/notes.md');

    expect(allowed).toBe(true);
    expect(opencode.last.permissionAnswers).toEqual([{ outcome: { outcome: 'selected', optionId: 'once' } }]);
    const call = events.find((e) => e.type === 'tool_call_requested' && e.name === 'Read');
    if (call?.type !== 'tool_call_requested') throw new Error('expected the read to be shown');
    const order = events.filter((e) => 'callId' in e && e.callId === call.callId).map((e) => e.type);
    expect(order).toEqual(['tool_call_requested', 'tool_call_approved', 'tool_result']);
  });

  // OpenCode 2 saves an "always" for the whole project, for every later chat, also outside Moxxy (checked with 2.6.7).
  it('remembers an allow for the session itself, so OpenCode saves nothing that outlives the conversation', async () => {
    const { opencode, session } = connect(async (turn) => {
      await turn.tool('bash', 'execute', { command: 'npm test' }, 'ok', { ask: true });
      await turn.tool('bash', 'execute', { command: 'npm test' }, 'ok', { ask: true });
      turn.say('Done.');
    });
    let asked = 0;
    session.setPermissionResolver(createDeferredPermissionResolver({ prompt: async () => ((asked += 1), { mode: 'allow_session' }) }));

    await collectTurn(session, 'test it');

    const once = { outcome: { outcome: 'selected', optionId: 'once' } };
    expect(opencode.last.permissionAnswers).toEqual([once, once]);
    expect(asked).toBe(1);
  });

  it('refuses when the person declines, and gives OpenCode their reason in the same turn, since its answer carries none', async () => {
    const { opencode, session } = connect(async (turn) => {
      if (turn.text === 'build it') {
        await turn.tool('write', 'edit', { filePath: '/work/app/app.js', content: '' }, '', { ask: true });
        // OpenCode ends its turn after a refusal.
        return;
      }
      turn.say(`Understood: ${turn.text}`);
    });
    session.setPermissionResolver(personSays('not now, build it in goal mode'));

    const events = await collectTurn(session, 'build it');

    expect(opencode.last.permissionAnswers).toEqual([{ outcome: { outcome: 'selected', optionId: 'reject' } }]);
    const prompts = opencode.last.sent('session/prompt');
    expect(prompts).toHaveLength(2);
    expect(prompts[1]?.prompt).toEqual([{ type: 'text', text: expect.stringContaining('not now, build it in goal mode') }]);
    expect(said(events)[0]).toContain('Write');
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_call_denied', reason: 'not now, build it in goal mode' }));
  });

  // Checked with 2.6.7: `session/prompt` answers `cancelled`, though the person stopped nothing.
  it('gives OpenCode 2 their reason in the same turn too, which ends a refused turn as cancelled', async () => {
    const { opencode, session } = connect(async (turn) => {
      if (turn.text !== 'build it') return turn.say(`Understood: ${turn.text}`);
      await turn.tool('write', 'edit', { filePath: '/work/app/app.js', content: '' }, '', { ask: true });
      return { stopReason: 'cancelled' };
    });
    session.setPermissionResolver(personSays('not now'));

    const events = await collectTurn(session, 'build it');

    expect(opencode.last.sent('session/prompt')).toHaveLength(2);
    expect(said(events)).toEqual([expect.stringContaining('not now')]);
  });

  it('stops sending the reason after a few refusals in one turn, and keeps it for the next message', async () => {
    const { opencode, session } = connect(async (turn) => {
      if (turn.text.endsWith('and now?')) return turn.say('ok');
      await turn.tool('bash', 'execute', { command: 'git push --force' }, '', { ask: true });
    });
    session.setPermissionResolver(personSays('no force pushes'));

    await collectTurn(session, 'push it');
    const sentInTurn = opencode.last.sent('session/prompt').length;
    await collectTurn(session, 'and now?');

    expect(sentInTurn).toBe(4);
    const next = opencode.last.sent('session/prompt').at(-1)?.prompt;
    expect(next).toEqual([{ type: 'text', text: expect.stringContaining('no force pushes') }, { type: 'text', text: 'and now?' }]);
  });

  it('answers OpenCode asks itself while auto-approve is on, but a standing deny rule still refuses', async () => {
    let asked = 0;
    const { opencode, session } = connect(async (turn) => {
      if (opencode.promptCount > 1) return turn.say('I will not.');
      await turn.tool('bash', 'execute', { command: 'npm test' }, 'ok', { ask: true });
      await turn.tool('bash', 'execute', { command: 'rm -rf /' }, '', { ask: true });
    });
    session.setPermissionResolver({
      name: 'person',
      check: async () => {
        asked += 1;
        return { mode: 'deny', reason: 'asked' };
      },
    });
    await session.permissions.addDeny({ name: 'Bash', inputMatches: { command: 'rm -rf' }, reason: 'never rm -rf' });
    await session.setAutoApprove(true);

    await collectTurn(session, 'test it');

    expect(asked).toBe(0);
    expect(opencode.last.permissionAnswers).toEqual([
      { outcome: { outcome: 'selected', optionId: 'once' } },
      { outcome: { outcome: 'selected', optionId: 'reject' } },
    ]);
  });

  it('keeps auto-approve the person turned off when a new OpenCode loads the session', async () => {
    const { session, opencode, pool } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');
    await pool.close(String(session.id));

    await collectTurn(session, 'three');

    expect(opencode.last.sent('session/load')).toHaveLength(1);
    expect(autoApproveFromEvents(session.log.ofType('plugin_event'))).toBe(false);
  });

  it('leaves auto-approve off when OpenCode own rules ask before edits and commands', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'));

    await collectTurn(session, 'hi');

    expect(opencode.rulesRead).toEqual(['build']);
    expect(autoApproveFromEvents(session.log.ofType('plugin_event'))).toBe(false);
  });

  it('lends Moxxy tools over MCP, run through Moxxy permissions and shown once', async () => {
    let ran = 0;
    const browserOpen = defineTool({
      name: 'browser_open',
      description: 'Open a page in the visible browser.',
      inputSchema: z.object({ url: z.string() }),
      handler: async ({ url }) => {
        ran += 1;
        return `opened ${url}`;
      },
    });
    let lent: unknown;
    const { session } = connect(async (turn) => {
      lent = await turn.callMoxxyTool('browser_open', { url: 'http://localhost:8765' });
      turn.say('Opened.');
    });
    session.pluginHost.registerStatic(definePlugin({ name: 'test-browser', tools: [browserOpen] }));

    const events = await collectTurn(session, 'open the app');

    expect(ran).toBe(1);
    expect(lent).toMatchObject({ content: [{ type: 'text', text: 'opened http://localhost:8765' }] });
    expect(shownCalls(events).map((call) => call.name)).toEqual(['browser_open']);
  });
});

describe('auto-approve shows how OpenCode really runs', () => {
  const PLAN_RULES = [...OPENCODE_DEFAULT_RULES, { permission: 'edit', pattern: '*', action: 'deny' as const }];
  const pushDenied = { build: [...OPENCODE_DEFAULT_RULES, { permission: 'bash', pattern: 'git push *', action: 'deny' as const }], plan: PLAN_RULES };
  const ASKS_BEFORE_ALL = { edit: { '*': 'ask' }, bash: { '*': 'ask' }, webfetch: 'ask', websearch: 'ask' };
  const autoApprove = (session: Session) => autoApproveFromEvents(session.log.ofType('plugin_event'));

  it('is on for a new conversation when OpenCode runs without asking, as it does on its defaults', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });

    await collectTurn(session, 'hi');

    expect(autoApprove(session)).toBe(true);
    expect(opencode.servers).toHaveLength(1);
    expect(opencode.last.env.OPENCODE_CONFIG_CONTENT).toBeUndefined();
  });

  it('keeps auto-approve off the person chose before the first message, over OpenCode running without asking', async () => {
    const { session } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });
    await session.setAutoApprove(true);
    await session.setAutoApprove(false);

    await collectTurn(session, 'hi');

    expect(autoApprove(session)).toBe(false);
  });

  it('has OpenCode ask before changes once the person turns it off, keeping what OpenCode own rules deny', async () => {
    const asked: string[] = [];
    const { session, opencode } = connect(
      async (turn) => {
        if (opencode.promptCount === 1) return turn.say('ok');
        const write = await turn.tool('write', 'edit', { filePath: '/work/app/a.txt', content: 'x' }, 'Wrote file successfully.');
        const push = await turn.tool('bash', 'execute', { command: 'git push origin main' }, 'pushed');
        turn.say(`write ${write.allowed}, push ${push.allowed}`);
      },
      { rules: pushDenied },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'hi');

    await session.setAutoApprove(false);
    const events = await collectTurn(session, 'write it');

    expect(opencode.servers).toHaveLength(2);
    expect(JSON.parse(String(opencode.last.env.OPENCODE_CONFIG_CONTENT))).toEqual({
      agent: {
        build: { permission: { ...ASKS_BEFORE_ALL, bash: { '*': 'ask', 'git push *': 'deny' } } },
        plan: { permission: { ...ASKS_BEFORE_ALL, edit: { '*': 'deny' } } },
        general: { permission: ASKS_BEFORE_ALL },
        explore: { permission: ASKS_BEFORE_ALL },
      },
    });
    expect(opencode.last.sent('session/load')).toEqual([expect.objectContaining({ sessionId: 'ses_1' })]);
    expect(asked).toEqual(['Write']);
    expect(shownCalls(events)[0]).toEqual({ name: 'Write', input: { file_path: '/work/app/a.txt', diff: expect.stringContaining('+x') } });
    expect(said(events)).toEqual(['write true, push false']);
    expect(autoApprove(session)).toBe(false);
  });

  it('has OpenCode ask before a command in plan mode too, where its own rules only keep files unchanged', async () => {
    const asked: string[] = [];
    const { session } = connect(
      async (turn) => {
        const list = await turn.tool('bash', 'execute', { command: 'npm install' }, 'done');
        turn.say(`command ${list.allowed}`);
      },
      { rules: { build: OPENCODE_DEFAULT_RULES, plan: PLAN_RULES } },
    );
    session.pluginHost.registerStatic(planModePlugin);
    session.modes.setActive('plan');
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'deny', reason: 'no' }) });
    await session.setAutoApprove(false);

    const events = await collectTurn(session, 'plan it');

    expect(asked[0]).toBe('Bash');
    expect(said(events)[0]).toBe('command false');
  });

  it("has OpenCode 2's helpers ask as well, each by its own agent's rules", async () => {
    const asked: unknown[] = [];
    const { session } = connect(
      async (turn) => {
        const general = await turn.helperTool('general', 'bash', 'execute', { command: 'npm install' });
        const reviewer = await turn.helperTool('reviewer', 'bash', 'execute', { command: 'rm -rf build' });
        await turn.helperTool('reviewer', 'write', 'edit', { path: '/work/app/a.txt', content: 'x' });
        turn.say(`general ${general}, reviewer ${reviewer}`);
      },
      { listsAgents: true, rules: { build: OPENCODE_DEFAULT_RULES, general: OPENCODE_DEFAULT_RULES, reviewer: [...OPENCODE_DEFAULT_RULES, { permission: 'bash', pattern: 'rm *', action: 'deny' }] } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push([call.name, call.input]), { mode: 'allow' }) });
    await session.setAutoApprove(false);

    const events = await collectTurn(session, 'use helpers');

    expect(asked).toEqual([
      ['Bash', { command: 'npm install' }],
      ['Write', { file_path: '/work/app/a.txt', content: 'x' }],
    ]);
    expect(said(events)).toEqual(['general true, reviewer false']);
  });

  it('refuses at once what the OpenCode being replaced still asks', async () => {
    const asked: string[] = [];
    let asksLate: () => Promise<{ readonly allowed: boolean }> = async () => ({ allowed: true });
    const { opencode, session } = connect(
      async (turn) => {
        if (opencode.promptCount === 1) asksLate = () => turn.tool('bash', 'execute', { command: 'ls /etc' }, 'hosts', { outside: '/etc' });
        turn.say('ok');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'hi');
    await session.setAutoApprove(false);
    const answers: boolean[] = [];
    opencode.whileStarting = async () => answers.push((await asksLate()).allowed);

    const events = await collectTurn(session, 'go on');

    expect(answers).toEqual([false]);
    expect(asked).toEqual([]);
    expect(said(events)).toEqual(['ok']);
  });

  it('puts to the person what a helper asks once the turn is over, in a turn of its own', async () => {
    const asked: unknown[] = [];
    const ran: boolean[] = [];
    const { session } = connect(
      async (turn) => {
        const helper = async (command: string) => ran.push(await turn.helperTool('general', 'bash', 'execute', { command }));
        // One asks as the turn ends, two more after it.
        void helper('npm install');
        setTimeout(() => (void helper('npm test'), void helper('npm run build')), 30);
        turn.say('STARTED');
      },
      { listsAgents: true, rules: { build: OPENCODE_DEFAULT_RULES, general: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({
      name: 'person',
      check: async (call) => {
        asked.push(call.input);
        // The person thinks for longer than the agent's quiet moment that ends such a turn.
        await new Promise((resolve) => setTimeout(resolve, 400));
        return { mode: 'allow' };
      },
    });
    await session.setAutoApprove(false);

    const events = await collectTurn(session, 'use helpers');
    await vi.waitFor(() => expect(ran).toEqual([true, true, true]), { timeout: 5_000 });

    expect(said(events)).toEqual(['STARTED']);
    expect(asked).toEqual([{ command: 'npm install' }, { command: 'npm test' }, { command: 'npm run build' }]);
    const opened = session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent');
    expect(opened[0]).toMatchObject({ origin: { kind: 'agent', name: 'A background task needs your permission' } });
    // OpenCode says nothing of what came of them: allowed, they do not show as failed.
    await vi.waitFor(() => expect(session.log.ofType('tool_result').map((e) => e.ok)).toEqual([true, true, true]));
  });

  it('answers such a helper itself once the person chose auto-approve, and does not say it needs them', async () => {
    const ran: boolean[] = [];
    let asked = 0;
    const { session } = connect(
      async (turn) => {
        turn.say('STARTED');
        if (turn.text === 'use helpers') setTimeout(() => void turn.helperTool('general', 'bash', 'execute', { command: 'npm test' }).then((allowed) => ran.push(allowed)), 30);
      },
      { listsAgents: true, rules: { build: OPENCODE_DEFAULT_RULES, general: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async () => ((asked += 1), { mode: 'deny', reason: 'no' }) });
    await session.setAutoApprove(false);
    await collectTurn(session, 'hi');
    await session.setAutoApprove(true);

    await collectTurn(session, 'use helpers');
    await vi.waitFor(() => expect(ran).toEqual([true]));

    expect(asked).toBe(0);
    expect(session.log.ofType('user_prompt').flatMap((e) => (e.origin?.kind === 'agent' ? [e.origin.name] : []))).toEqual(['A background task goes on']);
  });

  it('refuses what a helper asks after the person stopped the turn', async () => {
    const stop = new AbortController();
    const ran: boolean[] = [];
    const { session } = connect(
      async (turn) => {
        turn.say('STARTED');
        stop.abort();
        await vi.waitFor(() => expect(turn.signal.aborted).toBe(true));
        void turn.helperTool('general', 'bash', 'execute', { command: 'npm install' }).then((allowed) => ran.push(allowed));
      },
      { listsAgents: true, rules: { build: OPENCODE_DEFAULT_RULES, general: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver(allowAll);
    await session.setAutoApprove(false);

    await collectTurn(session, 'use helpers', { signal: stop.signal });

    await vi.waitFor(() => expect(ran).toEqual([false]));
    expect(session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent')).toEqual([]);
  });

  describe("what OpenCode 1's helpers ask, which it says on its HTTP API only", () => {
    const helperRules = { build: OPENCODE_DEFAULT_RULES, general: OPENCODE_DEFAULT_RULES, reviewer: [...OPENCODE_DEFAULT_RULES, { permission: 'bash', pattern: 'rm *', action: 'deny' as const }] };
    const task = { description: 'help out', prompt: 'Help.' };
    const agentTurns = (session: Session) => session.log.ofType('user_prompt').flatMap((e) => (e.origin?.kind === 'agent' ? [e.origin.name] : []));

    it("asks the person in the turn that waits for the helper, by the rules of the helper's own agent", async () => {
      const asked: unknown[] = [];
      const ran: boolean[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.subagent({ ...task, work: async (child) => (ran.push((await child.ruledTool('bash', { command: 'npm install', description: 'installs' })).allowed), 'ok') });
          await turn.subagent({ ...task, agent: 'reviewer', work: async (child) => (ran.push((await child.ruledTool('bash', { command: 'rm -rf build' })).allowed), 'ok') });
          await turn.subagent({ ...task, agent: 'reviewer', work: async (child) => (ran.push((await child.ruledTool('write', { filePath: '/work/app/a.txt', content: 'x' })).allowed), 'ok') });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push([call.name, call.input]), { mode: 'allow' }) });
      await session.setAutoApprove(false);

      const events = await collectTurn(session, 'use helpers');

      expect(asked).toEqual([
        ['Bash', { command: 'npm install', description: 'installs' }],
        ['Write', { file_path: '/work/app/a.txt', diff: expect.stringContaining('+x') }],
      ]);
      expect(ran).toEqual([true, false, true]);
      expect(said(events)).toEqual(['Done.']);
      // The helper's steps show each call; the question adds none of its own.
      expect(shownCalls(events)).toEqual([]);
    });

    it("passes the person's reason to the helper that was refused, and asks no more of what fell with it", async () => {
      const answers: unknown[] = [];
      let asked = 0;
      const { session, opencode } = connect(
        async (turn) => {
          await turn.subagent({
            ...task,
            work: async (child) => {
              answers.push(...(await Promise.all([child.ruledTool('bash', { command: 'npm install' }), child.ruledTool('bash', { command: 'npm test' })])));
              return 'ok';
            },
          });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({ name: 'person', check: async () => ((asked += 1), { mode: 'deny', reason: 'use pnpm' }) });
      await session.setAutoApprove(false);

      const events = await collectTurn(session, 'use helpers');

      expect(answers).toEqual([{ allowed: false, feedback: 'use pnpm' }, { allowed: false }]);
      expect(asked).toBe(1);
      // The conversation's own agent is told nothing: the helper has the reason.
      expect(opencode.last.sent('session/prompt')).toHaveLength(1);
      expect(said(events)).toEqual(['Done.']);
    });

    it('puts to the person what a helper asks once the turn is over, in a turn of its own', async () => {
      const asked: unknown[] = [];
      const ran: boolean[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.background({
            ...task,
            work: async (child) => {
              await new Promise((resolve) => setTimeout(resolve, 60));
              ran.push(...(await Promise.all([child.ruledTool('bash', { command: 'npm test' }), child.ruledTool('bash', { command: 'npm run build' })])).map(({ allowed }) => allowed));
              return 'ok';
            },
          });
          turn.say('STARTED');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({
        name: 'person',
        check: async (call) => {
          asked.push(call.input);
          // The person thinks for longer than the agent's quiet moment that ends such a turn.
          await new Promise((resolve) => setTimeout(resolve, 400));
          return { mode: 'allow' };
        },
      });
      await session.setAutoApprove(false);

      const events = await collectTurn(session, 'use helpers');
      await vi.waitFor(() => expect(ran).toEqual([true, true]), { timeout: 5_000 });

      expect(said(events)).toEqual(['STARTED']);
      expect(asked).toEqual([{ command: 'npm test' }, { command: 'npm run build' }]);
      expect(agentTurns(session)[0]).toBe('A background task needs your permission');
    });

    it('answers a helper itself once the person chose auto-approve', async () => {
      const ran: boolean[] = [];
      let asked = 0;
      const { session } = connect(
        async (turn) => {
          if (turn.text === 'use helpers') await turn.subagent({ ...task, work: async (child) => (ran.push((await child.ruledTool('bash', { command: 'npm test' })).allowed), 'ok') });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({ name: 'person', check: async () => ((asked += 1), { mode: 'deny', reason: 'no' }) });
      await session.setAutoApprove(false);
      await collectTurn(session, 'hi');
      await session.setAutoApprove(true);

      await collectTurn(session, 'use helpers');

      expect(ran).toEqual([true]);
      expect(asked).toBe(0);
    });

    it("leaves a helper's work outside the project to the person, as on OpenCode's own defaults", async () => {
      const asked: unknown[] = [];
      const ran: boolean[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.subagent({ ...task, work: async (child) => (ran.push((await child.ruledTool('read', { filePath: '/etc/hosts' }, { outside: '/etc/hosts' })).allowed), 'ok') });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push([call.name, call.input]), { mode: 'allow' }) });

      await collectTurn(session, 'use helpers');

      expect(autoApprove(session)).toBe(true);
      expect(asked).toEqual([['Read', { file_path: '/etc/hosts' }]]);
      expect(ran).toEqual([true]);
    });

    it('refuses what a helper asks after the person stopped the turn', async () => {
      const stop = new AbortController();
      const ran: boolean[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.background({
            ...task,
            work: async (child) => {
              await vi.waitFor(() => expect(turn.signal.aborted).toBe(true));
              await new Promise((resolve) => setTimeout(resolve, 60));
              ran.push((await child.ruledTool('bash', { command: 'npm install' })).allowed);
              return 'ok';
            },
          });
          turn.say('STARTED');
          stop.abort();
          await new Promise((resolve) => setTimeout(resolve, 20));
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver(allowAll);
      await session.setAutoApprove(false);

      await collectTurn(session, 'use helpers', { signal: stop.signal });

      await vi.waitFor(() => expect(ran).toEqual([false]));
      expect(agentTurns(session)).toEqual([]);
    });

    it('hears what a helper asked while its events could not be read', async () => {
      const ran: boolean[] = [];
      const { session, opencode } = connect(
        async (turn) => {
          await turn.subagent({
            ...task,
            work: async (child) => {
              opencode.last.dropEventStreams();
              ran.push((await child.ruledTool('bash', { command: 'npm install' })).allowed);
              return 'ok';
            },
          });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      const asked: unknown[] = [];
      session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push([call.name, call.input]), { mode: 'allow' }) });
      await session.setAutoApprove(false);

      await collectTurn(session, 'use helpers');

      expect(ran).toEqual([true]);
      expect(asked).toEqual([['Bash', { command: 'npm install' }]]);
    });

    it('refuses a helper whose question could not be put to anyone, so it never waits for good', async () => {
      const answers: unknown[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.subagent({ ...task, work: async (child) => (answers.push(await child.ruledTool('bash', { command: 'npm test' })), 'ok') });
          turn.say('Done.');
        },
        { api: true, rules: helperRules },
      );
      session.setPermissionResolver({ name: 'person', check: () => Promise.reject(new Error('the window is gone')) });
      await session.setAutoApprove(false);

      const events = await collectTurn(session, 'use helpers');

      expect(answers).toEqual([{ allowed: false, feedback: 'the window is gone' }]);
      expect(said(events)).toEqual(['Done.']);
    });

    it('ends the question of a helper the person stops', async () => {
      const answers: boolean[] = [];
      const { session } = connect(
        async (turn) => {
          await turn.background({ ...task, work: async (child) => (await new Promise((resolve) => setTimeout(resolve, 60)), answers.push((await child.ruledTool('bash', { command: 'npm test' })).allowed), 'ok') });
          turn.say('STARTED');
        },
        { api: true, rules: helperRules },
      );
      let questions = 0;
      session.setPermissionResolver({ name: 'person', check: () => ((questions += 1), new Promise(() => undefined)) });
      await session.setAutoApprove(false);
      await collectTurn(session, 'use helpers');
      await vi.waitFor(() => expect(questions).toBe(1));
      const [helper] = session.getInfo().backgroundWork;

      await session.stopBackgroundWork(String(helper?.id));

      const turn = session.log.ofType('user_prompt').find((e) => e.origin?.kind === 'agent')?.turnId;
      await vi.waitFor(() => expect(session.log.slice().some((e) => e.type === 'provider_response' && e.turnId === turn)).toBe(true));
      expect(answers).toEqual([]);
    });
  });

  it('reads how OpenCode runs while it starts, so the first message does not wait for it', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });

    await collectTurn(session, 'hi');

    expect(opencode.last.rulesReadBefore).toEqual(['build']);
    expect(opencode.rulesRead).toEqual(['build']);
  });

  it('answers OpenCode asks itself again once the person turns it back on, without starting OpenCode again', async () => {
    const asked: string[] = [];
    const { session, opencode } = connect(
      async (turn) => {
        if (opencode.promptCount === 1) return turn.say('ok');
        await turn.tool('write', 'edit', { filePath: '/work/app/a.txt', content: 'x' }, 'Wrote file successfully.');
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'hi');
    await session.setAutoApprove(false);
    await collectTurn(session, 'write it');

    await session.setAutoApprove(true);
    await collectTurn(session, 'write it again');

    expect(opencode.servers).toHaveLength(2);
    expect(opencode.last.permissionAnswers).toHaveLength(2);
    expect(asked).toEqual(['Write']);
  });

  it('still asks the person before OpenCode works outside the project while auto-approve turned itself on', async () => {
    const asked: string[] = [];
    const { session, opencode } = connect(
      async (turn) => {
        const write = await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        const list = await turn.tool('bash', 'execute', { command: 'ls /elsewhere' }, 'a.txt', { outside: '/elsewhere' });
        const local = await turn.tool('write', 'edit', { filePath: '/work/app/b.txt', content: 'y' }, 'Wrote file successfully.');
        turn.say(`outside ${write.allowed} ${list.allowed}, local ${local.allowed}`);
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });

    const events = await collectTurn(session, 'write it');

    expect(autoApprove(session)).toBe(true);
    expect(asked).toHaveLength(2);
    expect(opencode.last.permissionAnswers).toHaveLength(2);
    expect(said(events)).toEqual(['outside true true, local true']);
  });

  it('still asks about outside the project when Moxxy took on OpenCode running without asking as the conversation opened', async () => {
    const asked: string[] = [];
    const { session } = connect(
      async (turn) => {
        await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await session.log.append({
      type: 'plugin_event',
      sessionId: session.id,
      turnId: newTurnId(),
      source: 'system',
      pluginId: AUTO_APPROVE_PLUGIN_ID,
      subtype: AUTO_APPROVE_SUBTYPE,
      payload: { enabled: true },
    });

    await collectTurn(session, 'write it');

    expect(asked).toEqual(['Write']);
  });

  it('asks the person about whatever OpenCode own rules still ask while auto-approve turned itself on', async () => {
    const asked: string[] = [];
    const { session } = connect(
      async (turn) => {
        // OpenCode asks before it reads a `.env` file, also on its defaults.
        const secret = await turn.tool('read', 'read', { filePath: '/work/app/.env' }, 'KEY=1', { ask: true });
        const write = await turn.tool('write', 'edit', { filePath: '/work/app/a.txt', content: 'x' }, 'Wrote file successfully.');
        turn.say(`.env ${secret.allowed}, write ${write.allowed}`);
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });

    const events = await collectTurn(session, 'read it');

    expect(autoApprove(session)).toBe(true);
    expect(asked).toEqual(['Read']);
    expect(said(events)).toEqual(['.env true, write true']);
  });

  it('answers those asks itself once the person chose auto-approve', async () => {
    const asked: string[] = [];
    const { session, opencode } = connect(
      async (turn) => {
        if (opencode.promptCount < 3) return turn.say('ok');
        await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'hi');
    await session.setAutoApprove(false);
    await collectTurn(session, 'hi again');
    await session.setAutoApprove(true);

    await collectTurn(session, 'write it');

    expect(asked).toEqual([]);
    expect(opencode.last.permissionAnswers.length).toBeGreaterThan(0);
  });

  it('keeps asking about outside the project on later messages while auto-approve is still the one OpenCode turned on', async () => {
    const asked: string[] = [];
    const { session } = connect(
      async (turn) => {
        await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'one');

    await collectTurn(session, 'two');

    expect(asked).toHaveLength(2);
  });

  it('keeps asking about outside the project after a new OpenCode loads the session, since it cannot tell who turned auto-approve on', async () => {
    const asked: string[] = [];
    const { session, opencode, pool } = connect(
      async (turn) => {
        await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await collectTurn(session, 'one');
    await pool.close(String(session.id));

    await collectTurn(session, 'two');

    expect(opencode.last.sent('session/load')).toHaveLength(1);
    expect(autoApprove(session)).toBe(true);
    expect(asked).toHaveLength(2);
  });

  it('answers itself after a new OpenCode loads the session when the person had chosen auto-approve', async () => {
    const asked: string[] = [];
    const { session, pool } = connect(
      async (turn) => {
        await turn.tool('write', 'edit', { filePath: '/elsewhere/a.txt', content: 'x' }, 'Wrote file successfully.', { outside: '/elsewhere/a.txt' });
        turn.say('written');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });
    await session.setAutoApprove(true);
    await collectTurn(session, 'one');
    await pool.close(String(session.id));

    await collectTurn(session, 'two');

    expect(asked).toEqual([]);
  });

  it('starts over from the session when the asking OpenCode cannot load it once', async () => {
    const { session, opencode } = connect(
      async (turn) => turn.say(turn.text === 'remember MARMOT-55' ? 'noted' : 'MARMOT-55'),
      { rules: { build: OPENCODE_DEFAULT_RULES }, api: true },
    );
    await collectTurn(session, 'remember MARMOT-55');
    await session.setAutoApprove(false);
    opencode.loadFailures = 1;

    const next = await collectTurn(session, 'which word?');

    // The next agent loads the session, then starts again asking, since auto-approve is off.
    expect(opencode.servers).toHaveLength(4);
    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
    expect(autoApprove(session)).toBe(false);
    expect(said(next)).toEqual(['MARMOT-55']);
    expect(replacedNotices(next)).toEqual([]);
  });

  it('keeps the conversation when no asking OpenCode can load the session, and loads it on the next message', async () => {
    normalPauses = hurryPauses();
    const { session, opencode } = connect(
      async (turn) => turn.say(turn.text === 'remember MARMOT-55' ? 'noted' : 'MARMOT-55'),
      { rules: { build: OPENCODE_DEFAULT_RULES }, api: true },
    );
    await collectTurn(session, 'remember MARMOT-55');
    await session.setAutoApprove(false);
    opencode.loadFailures = Infinity;

    const failed = await collectTurn(session, 'which word?');
    opencode.loadFailures = 0;
    const next = await collectTurn(session, 'which word?');

    expect(failed).toContainEqual(expect.objectContaining({ type: 'error', message: expect.stringContaining('The session was kept') }));
    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
    expect(autoApprove(session)).toBe(false);
    expect(said(next)).toEqual(['MARMOT-55']);
  });

  it('remembers the session OpenCode really runs when the asking OpenCode no longer has the old one', async () => {
    const { session, opencode, pool } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES }, api: true });
    await collectTurn(session, 'use port 5433');
    await session.setAutoApprove(false);
    opencode.whileStarting = async () => opencode.saved.clear();

    const events = await collectTurn(session, 'which port?');
    opencode.whileStarting = undefined;
    const running = opencode.last.sessions.keys().next().value;
    await pool.close(String(session.id));
    await collectTurn(session, 'and now?');

    expect(replacedNotices(events)).toHaveLength(1);
    expect(running).toBe('ses_2');
    expect(agentSessionFromEvents(session.log.ofType('plugin_event'), 'opencode')).toBe('ses_2');
    expect(opencode.last.sent('session/load')[0]).toMatchObject({ sessionId: 'ses_2' });
  });

  it('ends the turn on Stop while OpenCode starts again to ask, and goes on with the session on the next message', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });
    await collectTurn(session, 'hello');
    await session.setAutoApprove(false);
    opencode.stuckOn = 'initialize';
    const controller = new AbortController();
    const turn = collectTurn(session, 'hello again', { signal: controller.signal });
    await expect.poll(() => opencode.servers[1]?.requests.length).toBe(1);

    controller.abort();

    expect((await turn).map((e) => e.type)).toContain('abort');
    await expect.poll(() => opencode.servers[1]?.closed).toBe(true);
    opencode.stuckOn = undefined;
    expect(said(await collectTurn(session, 'and again'))).toEqual(['ok']);
    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
  });

  it('leaves no OpenCode running when the conversation lets go of it while it starts again to ask', async () => {
    const { session, opencode, pool } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });
    await collectTurn(session, 'hello');
    await session.setAutoApprove(false);
    opencode.whileStarting = async () => void pool.close(String(session.id));

    await collectTurn(session, 'hello again');

    expect(opencode.servers.length).toBeGreaterThan(1);
    expect(opencode.servers.filter((server) => !server.closed)).toEqual([]);
  });

  it('ends the turn on Stop while the asking OpenCode still loads the session, and loads it and hands over what was said for the next message', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'), { rules: { build: OPENCODE_DEFAULT_RULES } });
    await collectTurn(session, 'hello');
    await session.setAutoApprove(false);
    opencode.stuckOn = 'session/load';
    const controller = new AbortController();
    const turn = collectTurn(session, 'use port 5433', { signal: controller.signal });
    await expect.poll(() => opencode.last.sent('session/load').length).toBe(1);

    controller.abort();

    expect((await turn).map((e) => e.type)).toContain('abort');
    opencode.stuckOn = undefined;
    expect(said(await collectTurn(session, 'which port?'))).toEqual(['ok']);
    expect(texts(opencode.last.sent('session/prompt').at(-1))).toEqual([expect.stringContaining('### Turn 2\nPerson: use port 5433\nAgent: (this one was for you'), 'which port?']);
    expect(opencode.servers.flatMap((server) => server.sent('session/new'))).toHaveLength(1);
    expect(opencode.servers.slice(0, -1).every((server) => server.closed)).toBe(true);
  });

  it('has OpenCode ask before everything while auto-approve is off when it cannot say how it runs', async () => {
    const asked: string[] = [];
    const { session, opencode } = connect(
      async (turn) => {
        const write = await turn.tool('write', 'edit', { filePath: '/work/app/a.txt', content: 'x' }, 'Wrote file successfully.');
        turn.say(`write ${write.allowed}`);
      },
      { rules: null },
    );
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'allow' }) });

    const events = await collectTurn(session, 'write it');

    expect(autoApprove(session)).toBe(false);
    expect(asked).toEqual(['Write']);
    expect(said(events)).toEqual(['write true']);
    expect(JSON.parse(String(opencode.last.env.OPENCODE_CONFIG_CONTENT))).toEqual({
      agent: Object.fromEntries(['build', 'plan', 'general', 'explore'].map((agent) => [agent, { permission: ASKS_BEFORE_ALL }])),
    });
  });

  it('gives such an OpenCode its own rules back once the person turns auto-approve on, since what they deny is unknown', async () => {
    const { session, opencode } = connect(async (turn) => turn.say('ok'), { rules: null });
    await collectTurn(session, 'hi');

    await session.setAutoApprove(true);
    await collectTurn(session, 'again');

    expect(opencode.last.env.OPENCODE_CONFIG_CONTENT).toBeUndefined();
    expect(opencode.last.sent('session/load')).toEqual([expect.objectContaining({ sessionId: 'ses_1' })]);
  });
});

describe("the person's Moxxy skills on OpenCode", () => {
  const skill = (name: string): Skill => ({
    id: name as Skill['id'],
    path: `/skills/${name}.md`,
    scope: 'user',
    frontmatter: { name, description: `About ${name}` },
    body: `Steps for ${name}.`,
  });

  function withSkills(scene: OpenCodeScene, defaults: FakeOpenCodeDefaults = {}) {
    const connected = connect(scene, defaults);
    connected.session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(connected.session));
    connected.session.setPermissionResolver(allowAll);
    return connected;
  }

  it("lets OpenCode read one, leaving a skill OpenCode has itself to OpenCode's", async () => {
    const read: Array<{ content: unknown; isError?: boolean }> = [];
    const { session } = withSkills(
      async (turn) => {
        read.push(await turn.callMoxxyTool('load_skill', { name: 'monthly-invoices' }));
        read.push(await turn.callMoxxyTool('load_skill', { name: 'deploy-staging' }));
        read.push(await turn.callMoxxyTool('load_skill', {}));
        turn.say('ok');
      },
      { ownSkills: ['deploy-staging'] },
    );
    session.skills.register(skill('monthly-invoices'));
    session.skills.register(skill('deploy-staging'));

    const events = await collectTurn(session, 'do the invoices');

    expect(read[0]).toEqual({ content: [{ type: 'text', text: expect.stringContaining('Steps for monthly-invoices.') }] });
    // Not listed, yet handed over when the agent looks for it in the wrong place.
    expect(read[1]).toEqual({ content: [{ type: 'text', text: expect.stringContaining('Steps for deploy-staging.') }] });
    expect(read[2]).toEqual({ content: [{ type: 'text', text: expect.not.stringContaining('deploy-staging') }] });
    expect(events).toContainEqual(expect.objectContaining({ type: 'skill_invoked', name: 'monthly-invoices' }));
  });

  it("come with the skill of Moxxy's browser, also when OpenCode has a `browser` of its own", async () => {
    const lists: string[] = [];
    const { session } = withSkills(async (turn) => void lists.push(JSON.stringify(await turn.callMoxxyTool('load_skill', {}))), { ownSkills: ['browser'] });
    session.tools.register(defineTool({ name: 'browser_click', description: 'Clicks', inputSchema: z.object({}), handler: async () => 'ok' }));
    session.skills.register({
      ...skill('browser'),
      scope: 'builtin',
      frontmatter: { name: 'browser', description: "Moxxy's browser", label: 'Moxxy Browser', 'allowed-tools': ['browser_click'] },
    });

    await collectTurn(session, 'open the page');

    expect(lists).toEqual([expect.stringContaining("- browser: Moxxy's browser")]);
  });

  it("are in what OpenCode puts in its prompt, since OpenCode 2 keeps the tools of an MCP server out of it", async () => {
    const { opencode, session } = withSkills(async (turn) => turn.say('ok'), { ownSkills: ['deploy-staging'] });
    session.skills.register(skill('monthly-invoices'));

    await collectTurn(session, 'do the invoices');

    expect(opencode.last.session?.moxxyInstructions).toContain('- monthly-invoices: About monthly-invoices');
    expect(opencode.last.session?.moxxyInstructions).toContain('await tools.moxxy.<name>({...})');
  });

  describe('with a skill of the same name in a folder OpenCode reads itself', () => {
    let home: string;
    beforeEach(async () => {
      home = await mkdtemp(path.join(tmpdir(), 'opencode-home-'));
      await mkdir(path.join(home, '.claude', 'skills', 'deploy-staging'), { recursive: true });
      await writeFile(path.join(home, '.claude', 'skills', 'deploy-staging', 'SKILL.md'), '---\ndescription: Deploys\n---\n');
    });
    afterEach(() => removeDir(home));

    it("names it only once in the prompt, though OpenCode says which skills it has only after it read Moxxy's list", async () => {
      const { opencode, session } = withSkills(async (turn) => turn.say('ok'), { ownSkills: ['deploy-staging'], home });
      session.skills.register(skill('monthly-invoices'));
      session.skills.register(skill('deploy-staging'));

      await collectTurn(session, 'do the invoices');

      const instructions = opencode.last.session.moxxyInstructions;
      expect(instructions).toContain('- monthly-invoices: About monthly-invoices');
      expect(instructions).not.toContain('deploy-staging');
    });

    it("goes by OpenCode's own word once it is out: a skill it does not have after all is offered", async () => {
      const read: Array<{ content: unknown; isError?: boolean }> = [];
      const { session } = withSkills(async (turn) => void read.push(await turn.callMoxxyTool('load_skill', {})), { ownSkills: [], home });
      session.skills.register(skill('deploy-staging'));

      await collectTurn(session, 'deploy');

      expect(read).toEqual([{ content: [{ type: 'text', text: expect.stringContaining('- deploy-staging: About deploy-staging') }] }]);
    });
  });

  it('reach OpenCode at its next turn when one is saved during the conversation', async () => {
    const read: Array<{ content: unknown; isError?: boolean }> = [];
    const { opencode, session } = withSkills(async (turn) => {
      if (turn.text === 'use it') read.push(await turn.callMoxxyTool('load_skill', { name: 'monthly-invoices' }));
      turn.say('ok');
    });
    await collectTurn(session, 'hello');
    session.skills.register(skill('monthly-invoices'));

    await collectTurn(session, 'use it');

    expect(opencode.servers).toHaveLength(1);
    expect(read).toEqual([{ content: [{ type: 'text', text: expect.stringContaining('Steps for monthly-invoices.') }] }]);
  });

  describe('when OpenCode takes them among its own, as OpenCode 2 does', () => {
    const opensInvoices: OpenCodeScene = async (turn) => {
      turn.say('I will look at the skill.');
      turn.say(` It says: ${await turn.openMoxxySkill('monthly-invoices')}`);
    };

    it('shows one use of a skill once, by what Moxxy recorded', async () => {
      const { session } = withSkills(opensInvoices, { takesSkills: true });
      session.skills.register(skill('monthly-invoices'));

      const events = await collectTurn(session, 'do the invoices');

      expect(shownCalls(events)).toEqual([{ name: 'load_skill', input: { name: 'monthly-invoices' } }]);
      expect(events.filter((event) => event.type === 'skill_invoked')).toEqual([expect.objectContaining({ name: 'monthly-invoices' })]);
      expect(said(events)).toEqual(['I will look at the skill.', expect.stringContaining('Steps for monthly-invoices.')]);
    });

    it('shows a later use too, for which OpenCode has the text already', async () => {
      const { session } = withSkills(opensInvoices, { takesSkills: true });
      session.skills.register(skill('monthly-invoices'));
      await collectTurn(session, 'do the invoices');

      const events = await collectTurn(session, 'do them again');

      expect(shownCalls(events)).toEqual([{ name: 'Skill', input: { name: 'monthly-invoices' } }]);
      expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: true, output: expect.stringContaining('Steps for monthly-invoices.') }));
    });

    it('shows one that was not opened once, with the reason', async () => {
      const { session } = withSkills(
        async (turn) => {
          session.skills.unregister('monthly-invoices');
          await opensInvoices(turn);
        },
        { takesSkills: true },
      );
      session.skills.register(skill('monthly-invoices'));

      const events = await collectTurn(session, 'do the invoices');

      expect(shownCalls(events)).toEqual([{ name: 'load_skill', input: { name: 'monthly-invoices' } }]);
      expect(events.filter((event) => event.type === 'tool_result')).toEqual([expect.objectContaining({ ok: false, error: expect.objectContaining({ message: expect.stringContaining('no skill named "monthly-invoices"') }) })]);
      expect(said(events).join(' ')).toContain('Unable to load skill');
    });

    it('gives it the new text of a skill changed during the conversation', async () => {
      const { opencode, session } = withSkills(opensInvoices, { takesSkills: true });
      session.skills.register(skill('monthly-invoices'));
      await collectTurn(session, 'do the invoices');
      session.skills.replace({ ...skill('monthly-invoices'), body: 'New steps.' });

      const events = await collectTurn(session, 'do them again');

      expect(said(events).join(' ')).toContain('New steps.');
      expect(shownCalls(events)).toEqual([{ name: 'load_skill', input: { name: 'monthly-invoices' } }]);
      expect(opencode.servers).toHaveLength(1);
    });
  });
});

describe('plan and goal mode', () => {
  const plan = {
    title: 'Fix add',
    objective: 'add returns the sum.',
    approach: 'Change the operator and cover it with a test.',
    steps: [{ id: 'P1', title: 'Fix the operator', outcome: 'add(2, 2) is 4', actions: ['Use a + b'] }],
    recommendedMode: 'goal',
    handoff: 'Apply P1.',
  };

  it('plans in OpenCode plan mode and shows the plan it submits through plan_complete in the Moxxy plan card', async () => {
    const { opencode, session } = connect(async (turn) => {
      if (turn.session.mode !== 'plan') return turn.say('Implemented.');
      await turn.tool('read', 'read', { filePath: '/work/app/math.js' }, 'a - b');
      await turn.callMoxxyTool('plan_complete', plan);
      turn.say('Plan submitted.');
    });
    session.pluginHost.registerStatic(planModePlugin);
    session.modes.setActive('plan');

    const planned = await collectTurn(session, 'plan the fix');
    session.modes.setActive('default');
    const done = await collectTurn(session, 'go');

    expect(opencode.last.sent('session/set_config_option')).toEqual([
      { sessionId: 'ses_1', configId: 'mode', value: 'plan' },
      { sessionId: 'ses_1', configId: 'mode', value: 'build' },
    ]);
    expect(planned).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'plan_completed', payload: expect.objectContaining({ title: 'Fix add' }) }));
    expect(said(done)).toEqual(['Implemented.']);
  });

  it('has OpenCode, which reads the Moxxy tools once when the session opens, read them again when a turn brings others', async () => {
    const read: Array<ReadonlyArray<string>> = [];
    const { session } = connect(async (turn) => {
      read.push(turn.session.moxxyTools)
      if (turn.session.mode === 'plan') await turn.callMoxxyTool('plan_complete', plan);
      turn.say('ok');
    });
    session.pluginHost.registerStatic(planModePlugin);

    await collectTurn(session, 'hello');
    session.modes.setActive('plan');
    const planned = await collectTurn(session, 'plan the fix');

    expect(read[0]).not.toContain('plan_complete');
    expect(read[1]).toContain('plan_complete');
    expect(planned).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'plan_completed' }));
  });

  it('works on a goal until OpenCode declares it met through goal_complete, then hands back the previous mode', async () => {
    const { opencode, session } = connect(async (turn) => {
      if (opencode.promptCount === 1) {
        await turn.tool('write', 'edit', { filePath: '/work/app/goal.txt', content: 'GOAL-DONE' }, 'Wrote file successfully.');
        return turn.say('goal.txt is written.');
      }
      await turn.callMoxxyTool('goal_complete', { summary: 'goal.txt says GOAL-DONE', evidence: ['cat goal.txt'] });
      turn.say('Done.');
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    const events = await collectTurn(session, 'goal.txt says GOAL-DONE');

    const prompts = opencode.last.sent('session/prompt');
    expect(prompts).toHaveLength(2);
    expect(prompts[1]?.prompt).toEqual([{ type: 'text', text: expect.stringContaining('goal_complete') }]);
    expect(events.some((e) => e.type === 'plugin_event' && e.subtype === 'goal_completed')).toBe(true);
    expect(session.modes.getActiveName()).toBe('default');
  });
});

describe('OpenCode ending as it starts', () => {
  it('is started again, so the first message of a conversation is answered', async () => {
    const { opencode, session } = connect(async (turn) => turn.say(`You said: ${turn.text}`));
    opencode.startsThatEnd.add(1);

    const events = await collectTurn(session, 'hello');

    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(said(events)).toEqual(['You said: hello']);
    expect(opencode.servers).toHaveLength(2);
  });

  it('is started again to ask before changes too, on the conversation it has', async () => {
    const { opencode, session } = connect(
      async (turn) => {
        await turn.tool('bash', 'execute', { command: 'npm publish' }, 'published');
        turn.say('done');
      },
      { rules: { build: OPENCODE_DEFAULT_RULES } },
    );
    await session.setAutoApprove(false);
    const asked: string[] = [];
    session.setPermissionResolver({
      name: 'person',
      check: async (call) => {
        asked.push(call.name);
        return { mode: 'allow' };
      },
    });
    opencode.startsThatEnd.add(2);

    const events = await collectTurn(session, 'publish');

    expect(asked).toEqual(['Bash']);
    expect(said(events)).toEqual(['done']);
    expect(opencode.servers.map((server) => server.closed)).toEqual([true, true, false]);
    expect(opencode.last.sent('session/load')).toEqual([expect.objectContaining({ sessionId: 'ses_1' })]);
  });

  it('is said when it keeps ending', async () => {
    const { opencode, session } = connect(async (turn) => turn.say('never'));
    for (const start of [1, 2, 3, 4]) opencode.startsThatEnd.add(start);

    const events = await collectTurn(session, 'hello');

    expect(events.filter((e) => e.type === 'error').map((e) => e.message)).toEqual([expect.stringContaining('stopped')]);
    expect(opencode.servers).toHaveLength(3);
  });
});

describe('stopping and failing', () => {
  it('ends the turn on Stop while OpenCode still starts, leaves none behind, and starts one for the next message', async () => {
    const { opencode, session } = connect(async (turn) => turn.say('ok'));
    opencode.stuckOn = 'initialize';
    const controller = new AbortController();
    const turn = collectTurn(session, 'hello', { signal: controller.signal });
    await expect.poll(() => opencode.servers[0]?.requests.length).toBe(1);

    controller.abort();

    expect((await turn).map((e) => e.type)).toContain('abort');
    await expect.poll(() => opencode.servers[0]?.closed).toBe(true);
    opencode.stuckOn = undefined;
    expect(said(await collectTurn(session, 'hello again'))).toEqual(['ok']);
    expect(opencode.servers).toHaveLength(2);
  });

  it('cancels the OpenCode prompt on Stop, and the next message works as usual', async () => {
    const controller = new AbortController();
    const { opencode, session } = connect(async (turn) => {
      if (turn.text === 'wait') {
        turn.server.update(turn.session, { sessionUpdate: 'tool_call', toolCallId: 'call_wait', title: 'bash', kind: 'execute', status: 'pending', rawInput: {} });
        turn.server.update(turn.session, { sessionUpdate: 'tool_call_update', toolCallId: 'call_wait', title: 'sleep 100', kind: 'execute', status: 'in_progress', rawInput: { command: 'sleep 100' } });
        controller.abort();
        await new Promise(() => undefined);
      }
      turn.say('back');
    });

    const stopped = await collectTurn(session, 'wait', { signal: controller.signal });
    const next = await collectTurn(session, 'again');

    expect(opencode.last.sent('session/cancel')).toEqual([{ sessionId: 'ses_1' }]);
    expect(stopped.map((e) => e.type)).toContain('abort');
    expect(stopped).toContainEqual(expect.objectContaining({ type: 'tool_result', callId: 'call_wait', ok: false }));
    expect(said(next)).toEqual(['back']);
  });

  it('answers an ask OpenCode is waiting on as cancelled when the person stops the turn', async () => {
    const controller = new AbortController();
    const { opencode, session } = connect(async (turn) => {
      await turn.tool('bash', 'execute', { command: 'npm publish' }, '', { ask: true });
    });
    session.setPermissionResolver({
      name: 'person',
      check: async () => {
        controller.abort();
        return new Promise(() => undefined);
      },
    });

    await collectTurn(session, 'publish', { signal: controller.signal });

    expect(opencode.last.permissionAnswers).toEqual([{ outcome: { outcome: 'cancelled' } }]);
  });

  it('tells the person to sign in again when OpenCode sign-in to a model provider expired', async () => {
    const { session } = connect(async () => ({ error: { code: -32603, message: 'Token refresh failed: 401' } }));

    const events = await collectTurn(session, 'hi');

    expect(events).toContainEqual(expect.objectContaining({ type: 'error', kind: 'fatal', message: expect.stringContaining('opencode auth login') }));
  });

  it('ends the turn when OpenCode stops, and starts OpenCode again for the next message', async () => {
    let calls = 0;
    const { opencode, session } = connect(async (turn) => {
      calls += 1;
      if (calls === 1) {
        turn.server.crash();
        await new Promise(() => undefined);
      }
      turn.say('fine now');
    });

    const failed = await collectTurn(session, 'hi');
    const next = await collectTurn(session, 'hi again');

    expect(failed).toContainEqual(expect.objectContaining({ type: 'error', kind: 'fatal', message: expect.stringContaining('OpenCode stopped') }));
    expect(opencode.servers).toHaveLength(2);
    expect(said(next)).toEqual(['fine now']);
  });
});

describe('an MCP server set up both in Moxxy and in OpenCode', () => {
  it("reaches OpenCode once, through OpenCode's own setup", async () => {
    const mcpTool = (name: string) => defineTool({ name, description: name, inputSchema: z.object({}), handler: async () => 'ok' });
    const { opencode, session } = connect(async (turn) => turn.say('ok'), { mcpServers: ['vault'] });
    session.pluginHost.registerStatic(definePlugin({ name: 'mcp-servers', tools: [mcpTool('mcp__vault__secret_word'), mcpTool('mcp__notes__read')] }));

    await collectTurn(session, 'which tools?');
    const fake = [...opencode.last.sessions.values()].at(-1);
    await fake?.reading;

    expect(fake?.moxxyTools).toContain('mcp__notes__read');
    expect(fake?.moxxyTools).not.toContain('mcp__vault__secret_word');
  });
});

describe('one-off text calls', () => {
  it('asks OpenCode for plain text in a session of its own, without Moxxy tools', async () => {
    const opencode = new FakeOpenCode(async (turn) => turn.say(`summary of: ${turn.text}`));
    const provider = new AcpAgentProvider({ startAgent: opencode.start, cwd: '/work/app' });

    const out: string[] = [];
    for await (const event of provider.stream({
      model: 'opencode/big-pickle',
      system: 'Summarize.',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'A long conversation' }] }],
    })) {
      if (event.type === 'text_delta') out.push(event.delta);
    }

    expect(out.join('')).toBe('summary of: Summarize.\n\nA long conversation');
    expect(opencode.last.sent('session/new')[0]).toEqual({ cwd: '/work/app', mcpServers: [] });
    expect(opencode.last.closed).toBe(true);
  });

  it('puts the instructions of the request first, not as words the person said', async () => {
    const opencode = new FakeOpenCode(async (turn) => turn.say(`asked: ${turn.text}`));
    const provider = new AcpAgentProvider({ startAgent: opencode.start, cwd: '/work/app' });

    const out: string[] = [];
    for await (const event of provider.stream({
      model: 'opencode/big-pickle',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'Plan search queries.' }] },
        { role: 'user', content: [{ type: 'text', text: 'Find the release date.' }] },
      ],
    })) {
      if (event.type === 'text_delta') out.push(event.delta);
    }

    expect(out.join('')).toBe('asked: Plan search queries.\n\nFind the release date.');
  });

  it('are written also when OpenCode ended as it started', async () => {
    const { opencode, provider } = connect(async (turn) => turn.say('A summary.'));
    opencode.startsThatEnd.add(1);

    const out: string[] = [];
    for await (const event of provider.stream({ model: 'opencode/big-pickle', messages: [{ role: 'user', content: [{ type: 'text', text: 'Summarize.' }] }] })) {
      if (event.type === 'text_delta') out.push(event.delta);
    }

    expect(out.join('')).toBe('A summary.');
  });
});

describe('subagents OpenCode runs in the background', () => {
  /** A promise the test settles: the subagent works until the test lets it finish. */
  function gate() {
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open: () => open(), opened };
  }

  /** OpenCode 1.19 with background subagents on: the turn starts one and ends at once, the subagent works on. */
  async function leaveRunning(task: Partial<FakeBackgroundTask> = {}) {
    const finish = gate();
    let childId = '';
    const { opencode, session, pool } = connect(
      async (turn) => {
        if (turn.text === '2+2?') return turn.say('4');
        childId = await turn.background({
          description: 'inspect folder',
          prompt: 'List the files, then reply DONE-7.',
          work: async (child) => {
            child.tool('bash', { command: 'ls', description: 'List files' }, 'a.txt\n');
            child.say('Listing done.');
            await finish.opened;
            return 'DONE-7';
          },
          ...task,
        });
        turn.say('STARTED');
      },
      { api: true },
    );
    session.setPermissionResolver(allowAll);
    const first = await collectTurn(session, 'Start a helper in the background');
    return { opencode, session, pool, first, finish, childId: () => childId };
  }

  const opened = (session: Session) => session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent');
  const helperEvents = (session: Session, subtype: string) =>
    session.log.ofType('plugin_event').filter((e) => e.subtype === subtype).map((e) => e.payload as Record<string, unknown>);
  const workOf = (session: Session, subtype: string) =>
    session.log.ofType('plugin_event').filter((e) => e.pluginId === AGENT_CONNECTION_PLUGIN_ID && e.subtype === subtype).map((e) => e.payload);
  const turnEnded = (session: Session, turnId: string) => session.log.slice().some((e) => e.type === 'provider_response' && e.turnId === turnId);

  it('lists the subagent while it works, with its steps as they happen, and shows the turn OpenCode starts once it finished', async () => {
    const { opencode, session, first, finish, childId } = await leaveRunning();

    // In the turn the subagent only starts; it is not reported done.
    expect(first.filter((e) => e.type === 'plugin_event' && e.subtype === 'subagent_started')).toHaveLength(1);
    expect(first.filter((e) => e.type === 'plugin_event' && e.subtype === 'subagent_completed')).toEqual([]);
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([{ id: 'call_ses_1_1', kind: 'agent', label: 'inspect folder' }]));
    await vi.waitFor(() => expect(helperEvents(session, 'subagent_message')).toEqual([expect.objectContaining({ childSessionId: 'call_ses_1_1', text: 'Listing done.' })]));
    expect(helperEvents(session, 'subagent_tool_call')).toEqual([expect.objectContaining({ childSessionId: 'call_ses_1_1', name: 'Bash', input: { command: 'ls', description: 'List files' } })]);
    expect(opened(session)).toHaveLength(0);

    finish.open();
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
    const turn = opened(session)[0];
    expect(turn).toMatchObject({ origin: { kind: 'agent', name: 'inspect folder finished in the background', workId: 'call_ses_1_1' } });
    await vi.waitFor(() => expect(turn && turnEnded(session, turn.turnId)).toBe(true));
    expect(helperEvents(session, 'subagent_completed')).toEqual([expect.objectContaining({ childSessionId: 'call_ses_1_1', text: 'DONE-7' })]);
    expect(session.getInfo().backgroundWork).toEqual([]);
    const inIt = session.log.slice().filter((e) => turn && e.turnId === turn.turnId);
    expect(said(inIt)).toEqual(['Background task finished: DONE-7']);
    // OpenCode answered by itself: Moxxy sent it nothing for that turn.
    expect(opencode.last.sent('session/prompt')).toHaveLength(1);
    expect(opencode.last.childEnds.get(childId())).toBe('completed');

    expect(said(await collectTurn(session, '2+2?'))).toEqual(['4']);
  });

  it('counts as in use while a subagent works and while it answers its result, and rests after', async () => {
    const answer = gate();
    const { session, pool, finish } = await leaveRunning({ then: async (turn) => (await answer.opened, turn.say('It is done.')) });
    const agent = () => pool.inUse(String(session.id));
    // In use from the moment the turn ended, also before OpenCode's events named the subagent.
    expect(agent()).toBeDefined();
    await vi.waitFor(() => expect(agent()).toBe('its agent works in the background'));

    finish.open();
    await vi.waitFor(() => expect(agent()).toBe('its agent is in a turn'));
    answer.open();
    await vi.waitFor(() => expect(said(session.log.slice())).toContain('It is done.'));
    await vi.waitFor(() => expect(agent()).toBeUndefined());
  });

  it('reads OpenCode HTTP API with the password it was started with', async () => {
    const { opencode } = await leaveRunning();

    expect(opencode.last.httpRequests).toContain('GET /event');
    expect(opencode.last.refusedHttp).toBe(0);
  });

  it('stops the subagent through OpenCode HTTP API, records it as stopped, and opens no turn for it', async () => {
    const { opencode, session, childId } = await leaveRunning();
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toHaveLength(1));

    expect(await session.stopBackgroundWork('call_ses_1_1')).toBe(true);
    expect(await session.stopBackgroundWork('call_ses_1_9')).toBe(false);

    expect(opencode.last.httpRequests).toContain(`POST /session/${childId()}/abort`);
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    expect(helperEvents(session, 'subagent_completed')).toEqual([expect.objectContaining({ childSessionId: 'call_ses_1_1', stopReason: 'stopped' })]);
    expect(opencode.last.childEnds.get(childId())).toBe('aborted');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(opened(session)).toHaveLength(0);
    expect(session.log.ofType('user_prompt')).toHaveLength(1);
  });

  it('records a subagent OpenCode cancelled with the conversation turn as stopped, not failed', async () => {
    const finish = gate();
    const { session } = connect(
      async (turn) => {
        await turn.background({ description: 'long job', prompt: 'Sleep.', work: async () => (await finish.opened, 'never') });
        turn.say('STARTED');
        await new Promise((resolve) => turn.signal.addEventListener('abort', resolve, { once: true }));
      },
      { api: true },
    );
    session.setPermissionResolver(allowAll);
    const stop = new AbortController();
    const running = collectTurn(session, 'Start it, then wait', { signal: stop.signal });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toHaveLength(1));

    stop.abort();
    await running;

    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    expect(helperEvents(session, 'subagent_completed')).toEqual([expect.objectContaining({ stopReason: 'stopped' })]);
    expect(workOf(session, 'background_work').at(-1)).toMatchObject({ work: [] });
  });

  it("shows a subagent's steps as it works in the turn that waits for it", async () => {
    const { session } = connect(
      async (turn) => {
        await turn.subagent({
          description: 'read readme',
          prompt: 'Read the README.',
          work: async (child) => {
            child.tool('read', { filePath: '/work/app/README.md' }, '# app');
            return 'It is about the app.';
          },
        });
        turn.say('Done.');
      },
      { api: true },
    );

    const events = await collectTurn(session, 'Have a helper read the README');

    const helper = events.flatMap((e) => (e.type === 'plugin_event' && e.subtype.startsWith('subagent_') ? [[e.subtype, e.payload]] : []));
    expect(helper).toEqual([
      ['subagent_started', expect.objectContaining({ childSessionId: 'call_ses_1_1', label: 'read readme' })],
      ['subagent_tool_call', expect.objectContaining({ childSessionId: 'call_ses_1_1', name: 'Read', input: { file_path: '/work/app/README.md' } })],
      ['subagent_message', expect.objectContaining({ childSessionId: 'call_ses_1_1', text: 'It is about the app.' })],
      ['subagent_completed', expect.objectContaining({ childSessionId: 'call_ses_1_1', text: 'It is about the app.' })],
    ]);
    expect(session.getInfo().backgroundWork).toEqual([]);
  });

  it('reports no background work from an OpenCode that serves no HTTP API', async () => {
    const { session } = connect(async (turn) => {
      await turn.background({ description: 'inspect folder', prompt: 'List.', work: async () => 'DONE' });
      turn.say('STARTED');
    });

    await collectTurn(session, 'Start a helper in the background');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(session.getInfo().backgroundWork).toEqual([]);
    expect(opened(session)).toHaveLength(0);
  });
});

describe('an agent that does not say what it runs in the background', () => {
  const inUseAfter = async (scene: OpenCodeScene, agent = OPENCODE_AGENT) => {
    const { session, pool } = connect(scene, {}, undefined, agent);
    await collectTurn(session, 'go');
    return pool.inUse(String(session.id));
  };

  it('counts as in use once it started a subagent whose end nobody reports, and rests before that', async () => {
    expect(await inUseAfter(async (turn) => turn.say('hi'))).toBeUndefined();
    expect(
      await inUseAfter(async (turn) => {
        await turn.background({ description: 'inspect folder', prompt: 'List.', work: async () => 'DONE' });
        turn.say('STARTED');
      }),
    ).toBe('its agent may still work in the background');
  });

  it('counts as in use as long as it runs when it never lists its background jobs', async () => {
    expect(await inUseAfter(async (turn) => turn.say('hi'), { ...OPENCODE_AGENT, hidesBackgroundWork: true })).toBe('its agent may still work in the background');
  });
});

describe('an answer OpenCode writes again after its request failed', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
  it.each([
    ['1', (turn: Parameters<OpenCodeScene>[0]) => turn.server.emit('session.status', { sessionID: turn.session.id, status: { type: 'retry', attempt: 1, message: 'Provider is overloaded', next: Date.now() + 1000 } })],
    ['2', (turn: Parameters<OpenCodeScene>[0]) => turn.server.update(turn.session, { sessionUpdate: 'session_info_update', _meta: { 'opencode/retry': { attempt: 2, error: { type: 'provider.transport', message: 'Connection lost' } } } })],
  ])('keeps only the new words, as OpenCode %s reports the retry', async (_version, fail) => {
    const { session } = connect(
      async (turn) => {
        turn.say('The old ');
        await settle();
        fail(turn);
        await settle();
        turn.say('The new answer.');
      },
      { api: true },
    );

    const events = await collectTurn(session, 'Tell me');

    expect(said(events)).toEqual(['The new answer.']);
    // The live preview starts over with them.
    const after = events.slice(events.findLastIndex((e) => e.type === 'provider_request'));
    expect(after.map((e) => (e.type === 'assistant_chunk' ? e.delta : '')).join('')).toBe('The new answer.');
  });
});

describe("OpenCode's account limit", () => {
  it('shows the limit as reached when OpenCode stops to wait for it, and ends the turn instead of letting it wait for hours', async () => {
    const { opencode, session } = connect(
      async (turn) => {
        if (turn.text.endsWith('2+2?')) return turn.say('4');
        turn.server.emit('session.status', {
          sessionID: turn.session.id,
          status: {
            type: 'retry',
            attempt: 1,
            message: 'Free limit reached',
            next: Date.now() + 3_600_000,
            action: { reason: 'free_tier_limit', provider: 'opencode', title: 'Free limit reached', message: 'Subscribe to OpenCode Go.', label: 'subscribe' },
          },
        });
        await new Promise((resolve) => turn.signal.addEventListener('abort', resolve, { once: true }));
      },
      { api: true },
    );

    const events = await collectTurn(session, 'Hello');

    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'account_limit', payload: expect.objectContaining({ limit: { state: 'reached' } }) }));
    expect(opencode.last.sent('session/cancel')).toEqual([{ sessionId: 'ses_1' }]);
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(said(await collectTurn(session, '2+2?'))).toEqual(['4']);
    // OpenCode asked its model about the first message, so it has it.
    expect(opencode.last.sent('session/prompt').at(-1)).toMatchObject({ prompt: [{ text: '2+2?' }] });
  });

  it('leaves a retry for any other reason to OpenCode', async () => {
    const { opencode, session } = connect(
      async (turn) => {
        turn.server.emit('session.status', { sessionID: turn.session.id, status: { type: 'retry', attempt: 1, message: 'Provider is overloaded', next: Date.now() + 1000 } });
        await new Promise((resolve) => setTimeout(resolve, 50));
        turn.say('done');
      },
      { api: true },
    );

    const events = await collectTurn(session, 'Hello');

    expect(events.filter((e) => e.type === 'plugin_event' && e.subtype === 'account_limit')).toEqual([]);
    expect(opencode.last.sent('session/cancel')).toEqual([]);
    expect(said(events)).toEqual(['done']);
  });
});

describe('live signals while OpenCode works', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The stages and moments the chat is told of during one turn of `scene`. */
  async function signalsOf(scene: OpenCodeScene, defaults: FakeOpenCodeDefaults = {}): Promise<Array<{ phase?: string; ts: number }>> {
    const { session } = connect(scene, defaults);
    const seen: Array<{ phase?: string; ts: number }> = [];
    session.onTurnActivity((activity) => seen.push(activity));
    const events = await collectTurn(session, 'Hello');
    expect(events.every((e) => (e.type as string) !== 'activity')).toBe(true);
    expect(said(events)).toEqual(['done']);
    return seen;
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

  it('come from everything OpenCode sends, also what shows nothing in the chat', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });

    const seen = await signalsOf(
      async (turn) => {
        await settle();
        vi.setSystemTime(1_030_000);
        turn.server.update(turn.session, { sessionUpdate: 'usage_update', used: 12_000, size: 200_000 });
        await settle();
        vi.setSystemTime(1_060_000);
        turn.server.update(turn.session, { sessionUpdate: 'session_info_update', title: 'A title' });
        await settle();
        vi.setSystemTime(1_090_000);
        turn.server.emit('session.status', { sessionID: turn.session.id, status: { type: 'busy' } });
        await settle();
        turn.think('Planning');
        turn.say('done');
      },
      { api: true },
    );

    expect(seen.filter((signal) => signal.phase === undefined).map((signal) => signal.ts)).toEqual([1_030_000, 1_060_000, 1_090_000]);
    expect(seen.map((signal) => signal.phase)).toEqual(expect.arrayContaining(['connecting', 'thinking', 'writing']));
  });

  it('say OpenCode 1 tries a failed request again', async () => {
    const seen = await signalsOf(
      async (turn) => {
        turn.server.emit('session.status', { sessionID: turn.session.id, status: { type: 'retry', attempt: 1, message: 'Provider is overloaded', next: Date.now() + 1000 } });
        await settle();
        turn.say('done');
      },
      { api: true },
    );

    expect(seen.map((signal) => signal.phase)).toContain('retrying');
  });
});
