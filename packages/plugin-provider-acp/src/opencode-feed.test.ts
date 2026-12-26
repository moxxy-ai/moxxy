/**
 * Moxxy's plugin inside OpenCode 2 and the listener it reports to: the real
 * plugin file, run here against a stand-in for OpenCode's plugin API, over a
 * real connection.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, openSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_WORK_OUTPUT_LIMIT } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import type { OpenCodeEvent } from './opencode-api.js';
import { openCodeFeed } from './opencode-feed.js';
import { writeOpenCodePlugin, withOpenCodePlugin } from './opencode-plugin.js';
import { FakePluginHost } from './fake-opencode.testkit.js';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'moxxy-opencode-feed-'));
  cleanups.push(() => removeDirSync(dir));
  return dir;
}

/** A listening Moxxy and an OpenCode that loaded its plugin. */
async function plugged(app = 'acp') {
  const opened = await openCodeFeed({ pluginHome: folder(), tokenWithinMs: 200 });
  cleanups.push(() => opened.close());
  const heard: OpenCodeEvent[] = [];
  const gone = vi.fn();
  opened.feed.watch((event) => heard.push(event), { onDisconnected: gone });
  const host = new FakePluginHost(app);
  await host.load(opened.plugin);
  cleanups.push(() => host.unload());
  return { ...opened, host, heard, gone };
}

const shell = (id: string, more: Record<string, unknown> = {}) => ({
  info: { id, status: 'running', command: 'npm run dev', cwd: '/work', shell: '/bin/zsh', file: '/nowhere.out', pid: 0, metadata: { sessionID: 'ses_1', callID: 'call_1' }, ...more },
});

describe('what OpenCode 2 does, through the plugin', () => {
  it('reaches Moxxy as it happens, without what tools read or answered', async () => {
    const { feed, host, heard } = await plugged();
    await vi.waitFor(() => expect(feed.connected).toBe(true));

    host.emit('session.text.delta', { sessionID: 'ses_1', delta: 'wo' });
    host.emit('session.tool.called', { sessionID: 'ses_1', id: 'call_1', input: { command: 'npm run dev' } });
    host.emit('session.tool.progress', { sessionID: 'ses_1', id: 'call_2', metadata: { sessionID: 'ses_child', output: 'half of a page' } });
    host.emit('session.tool.success', { sessionID: 'ses_1', id: 'call_1', metadata: { status: 'running', shellID: 'sh_1', diff: '+ a line of a file' }, content: [{ type: 'text', text: 'Command moved to the background' }] });
    host.emit('session.inbox.enqueued', { sessionID: 'ses_1', item: { type: 'user', payload: { text: 'hello' } } });
    host.emit('session.inbox.enqueued', { sessionID: 'ses_1', item: { type: 'synthetic', payload: { text: 'ready\n'.repeat(500), metadata: { source: 'shell', shellID: 'sh_1', state: 'completed' } } } });
    host.emit('session.execution.failed', { sessionID: 'ses_1', error: { type: 'provider', message: 'rate limited' } });

    await vi.waitFor(() => expect(heard).toHaveLength(5));
    expect(heard).toEqual([
      { type: 'session.tool.called', properties: { sessionID: 'ses_1', id: 'call_1', input: { command: 'npm run dev' } } },
      { type: 'session.tool.progress', properties: { sessionID: 'ses_1', id: 'call_2', metadata: { sessionID: 'ses_child' } } },
      { type: 'session.tool.success', properties: { sessionID: 'ses_1', id: 'call_1', metadata: { status: 'running', shellID: 'sh_1' } } },
      { type: 'session.inbox.enqueued', properties: { sessionID: 'ses_1', metadata: { source: 'shell', shellID: 'sh_1', state: 'completed' } } },
      { type: 'session.execution.failed', properties: { sessionID: 'ses_1', error: { type: 'provider', message: 'rate limited' } } },
    ]);
  });

  it('goes on after an event it cannot read', async () => {
    const { host, heard } = await plugged();

    host.emit('shell.created', {});
    host.emit('session.execution.started', { sessionID: 'ses_1' });

    await vi.waitFor(() => expect(heard.map((event) => event.type)).toEqual(['session.execution.started']));
  });

  it('is told only by the OpenCode Moxxy started, not by another one that inherited its settings', async () => {
    const { feed, host } = await plugged('cli');

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(feed.connected).toBe(false);
    expect(host.subscriptions).toBe(0);
  });

  it('is not taken from anyone without the token of this start', async () => {
    const { feed, plugin, heard } = await plugged('cli');
    const socket = connect(Number(plugin.options.port), '127.0.0.1');
    const closed = new Promise((resolve) => socket.once('close', resolve));
    socket.on('error', () => undefined);

    socket.write(`${JSON.stringify({ token: 'guess' })}\n${JSON.stringify({ event: { type: 'session.execution.started', properties: {} } })}\n`);

    await closed;
    expect(feed.connected).toBe(false);
    expect(heard).toEqual([]);
  });

  it('lets go of a connection that sends much, or nothing, without the token', async () => {
    const { plugin } = await plugged('cli');
    const strangers = [connect(Number(plugin.options.port), '127.0.0.1'), connect(Number(plugin.options.port), '127.0.0.1')] as const;
    const closed = strangers.map((socket) => new Promise((resolve) => socket.on('error', () => undefined).once('close', () => resolve('closed'))));

    strangers[0].write('x'.repeat(4096));
    expect(await closed[0]).toBe('closed');
    expect(strangers[1].destroyed).toBe(false);
    expect(await closed[1]).toBe('closed');
  });

  it('says when the plugin is gone, and answers nothing from then on', async () => {
    const { feed, host, gone } = await plugged();
    await vi.waitFor(() => expect(feed.connected).toBe(true));

    host.unload();

    await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1));
    expect(feed.connected).toBe(false);
    expect(await feed.output('sh_1')).toBeNull();
    expect(await feed.stop('ses_1')).toBe(false);
  });
});

describe('what a command of OpenCode 2 prints', () => {
  it('is read while it runs, and comes with its end', async () => {
    const { feed, host, heard } = await plugged();
    const file = join(folder(), 'sh_1.out');
    writeFileSync(file, 'compiling\n');
    host.emit('shell.created', shell('sh_1', { file }));
    await vi.waitFor(() => expect(heard).toEqual([{ type: 'shell.created', properties: { id: 'sh_1', command: 'npm run dev', sessionID: 'ses_1' } }]));

    expect(await feed.output('sh_1')).toBe('compiling\n');
    writeFileSync(file, 'compiling\n\u001b[32mready\u001b[0m\n');
    expect(await feed.output('sh_1')).toBe('compiling\nready\n');
    expect(await feed.output('sh_9')).toBeNull();

    host.emit('shell.exited', { id: 'sh_1', status: 'exited', exit: 0 });
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    expect(heard[1]?.properties).toMatchObject({ id: 'sh_1', status: 'exited', exit: 0, output: 'compiling\n\u001b[32mready\u001b[0m\n', cut: false });
    expect(await feed.output('sh_1')).toBeNull();
  });

  it('is its end when it is long', async () => {
    const { feed, host } = await plugged();
    const file = join(folder(), 'sh_1.out');
    writeFileSync(file, Array.from({ length: 5000 }, (_, i) => `line ${i}\n`).join(''));
    host.emit('shell.created', shell('sh_1', { file }));
    await vi.waitFor(async () => expect(await feed.output('sh_1')).not.toBeNull());

    const output = await feed.output('sh_1');
    expect(output?.length).toBeLessThanOrEqual(AGENT_WORK_OUTPUT_LIMIT);
    expect(output).toMatch(/^line \d+\n[^]*line 4999\n$/);
  });
});

describe('stopping what OpenCode 2 runs', () => {
  it('interrupts a subagent, and says when it was not working', async () => {
    const { feed, host } = await plugged();
    host.working.add('ses_child');
    await vi.waitFor(() => expect(feed.connected).toBe(true));

    expect(await feed.stop('ses_child')).toBe(true);
    expect(await feed.stop('ses_child')).toBe(false);
    expect(host.interrupted).toEqual(['ses_child', 'ses_child']);
  });

  /** A real command with a process of its own under it, started as OpenCode starts one: at the head of its own group. */
  async function realCommand(sessionID: string) {
    const file = join(folder(), 'out');
    const nested = `require('node:child_process').spawn(process.execPath, ['-e', 'console.log(process.pid); setInterval(() => {}, 1000)'], { stdio: 'inherit' }); setInterval(() => {}, 1000);`;
    const child = spawn(process.execPath, ['-e', nested], { detached: process.platform !== 'win32', stdio: ['ignore', openSync(file, 'w'), 'ignore'] });
    const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    cleanups.push(() => void child.kill('SIGKILL'));
    return { ended, info: shell('sh_1', { file, pid: child.pid, metadata: { sessionID, callID: 'call_1', background: true } }) };
  }
  const gone = (pid: number) => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  };

  it('ends a command with everything it started', async () => {
    const { feed, host } = await plugged();
    const { ended, info } = await realCommand('ses_1');
    host.emit('shell.created', info);
    const nested = await vi.waitFor(async () => {
      const pid = Number(await feed.output('sh_1'));
      expect(pid).toBeGreaterThan(0);
      return pid;
    }, 5000);

    expect(await feed.stop('sh_1')).toBe(true);
    await ended;
    await vi.waitFor(() => expect(gone(nested)).toBe(true), 5000);
    expect(await feed.stop('sh_9')).toBe(false);
  });

  it('keeps a stopped subagent from going on with a result that comes late, until it gets another task', async () => {
    const { feed, host } = await plugged();
    const given = (type: string) => host.emit('session.inbox.enqueued', { sessionID: 'ses_child', item: { type, payload: { text: 'go on' } } });
    const starts = () => {
      host.working.add('ses_child');
      host.emit('session.execution.started', { sessionID: 'ses_child' });
    };
    await vi.waitFor(() => expect(feed.connected).toBe(true));
    starts();
    expect(await feed.stop('ses_child')).toBe(true);

    given('synthetic');
    starts();
    await vi.waitFor(() => expect(host.working.has('ses_child')).toBe(false));

    given('user');
    starts();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(host.working.has('ses_child')).toBe(true);
  });

  it('stops the subagents of a stopped one, at any depth, and no others', async () => {
    const { feed, host, heard } = await plugged();
    const under = { ses_child: 'ses_1', ses_other: 'ses_1', ses_nested: 'ses_child', ses_deep: 'ses_nested' };
    for (const [sessionID, parentID] of Object.entries(under)) host.emit('session.created', { sessionID, parentID });
    for (const session of ['ses_other', 'ses_deep']) host.working.add(session);
    await vi.waitFor(() => expect(heard).toHaveLength(4));

    expect(await feed.stop('ses_child')).toBe(true);
    expect([...host.working]).toEqual(['ses_other']);
  });

  it("ends a stopped subagent's commands with it", async () => {
    const { feed, host } = await plugged();
    const { ended, info } = await realCommand('ses_child');
    host.emit('shell.created', info);
    await vi.waitFor(async () => expect(await feed.output('sh_1')).not.toBeNull(), 5000);

    expect(await feed.stop('ses_child')).toBe(true);
    await ended;
  });
});

describe("the plugin in OpenCode's settings", () => {
  it('is one folder per version of it, written once and put right when changed', async () => {
    const home = folder();
    const first = await writeOpenCodePlugin(home);
    const again = await writeOpenCodePlugin(home);
    expect(again).toBe(first);
    expect((await import(pathToFileURL(join(first, 'index.js')).href)).default.id).toBe('moxxy');

    writeFileSync(join(first, 'index.js'), 'broken');
    await writeOpenCodePlugin(home);
    expect((await import(`${pathToFileURL(join(first, 'index.js')).href}?again`)).default.id).toBe('moxxy');
  });

  it("goes after the person's own plugins, for this OpenCode only", () => {
    const plugin = { package: '/moxxy/plugin', options: { port: 1, token: 't', outputLimit: 8 } };

    expect(JSON.parse(withOpenCodePlugin(undefined, plugin))).toEqual({ plugins: [plugin] });
    expect(JSON.parse(withOpenCodePlugin('{"model":"a/b","plugins":["own"]}', plugin))).toEqual({ model: 'a/b', plugins: ['own', plugin] });
    expect(JSON.parse(withOpenCodePlugin('not json', plugin))).toEqual({ plugins: [plugin] });
  });
});
