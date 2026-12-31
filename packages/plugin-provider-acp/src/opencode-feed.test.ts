/**
 * Moxxy's plugin inside OpenCode 2 and the listener it reports to: the real
 * plugin file, run here against a stand-in for OpenCode's plugin API, over a
 * real connection.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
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
async function plugged(app?: string, version?: string) {
  const opened = await openCodeFeed({ pluginHome: folder(), tokenWithinMs: 200 });
  cleanups.push(() => opened.close());
  const heard: OpenCodeEvent[] = [];
  const gone = vi.fn();
  opened.feed.watch((event) => heard.push(event), { onDisconnected: gone });
  const host = new FakePluginHost(app, version);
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

  /**
   * A real program with another one under it, started as OpenCode starts a command: at the head of its own group.
   * A `stubborn` one goes on when asked to end.
   */
  function program(file: string, stubborn = false) {
    const nested = `${stubborn ? "process.on('SIGTERM', () => {}); " : ''}require('node:child_process').spawn(process.execPath, ['-e', 'console.log(process.pid); setInterval(() => {}, 1000)'], { stdio: 'inherit' }); setInterval(() => {}, 1000);`;
    const child = spawn(process.execPath, ['-e', nested], { detached: process.platform !== 'win32', stdio: ['ignore', openSync(file, 'w'), 'ignore'] });
    const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const pid = Number(child.pid);
    cleanups.push(() => {
      if (process.platform === 'win32') return void spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // It has ended by itself.
      }
    });
    return { ended, pid };
  }
  function realCommand(sessionID: string, id = 'sh_1', stubborn = false) {
    const file = join(folder(), 'out');
    const started = Date.now();
    const { ended, pid } = program(file, stubborn);
    return { ended, pid, info: shell(id, { file, pid, time: { started }, metadata: { sessionID, callID: 'call_1', background: true } }).info };
  }
  /** The same, from an OpenCode that does not say which process it is. */
  function unnamedCommand(sessionID: string, id?: string, stubborn?: boolean) {
    const command = realCommand(sessionID, id, stubborn);
    return { ...command, info: { ...command.info, pid: undefined } };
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
    const { ended } = await host.command(() => realCommand('ses_1'));
    const nested = await vi.waitFor(async () => {
      const pid = Number(await feed.output('sh_1'));
      expect(pid).toBeGreaterThan(0);
      return pid;
    }, 5000);

    expect(await feed.stop('sh_1')).toBe(true);
    await ended;
    host.emit('shell.exited', { id: 'sh_1', status: 'killed' });
    await vi.waitFor(() => expect(gone(nested)).toBe(true), 5000);
    expect(await feed.stop('sh_9')).toBe(false);
  });

  describe.skipIf(process.platform === 'win32')('on Windows, with stand-ins for its programs', () => {
    /** OpenCode that does not name a command's process; `finds` is what Windows does to list the processes. */
    const stopped = async (finds: string) => {
      const windows = folder();
      const program = (name: string, script: string) => writeFileSync(`${windows}\\System32\\${name}`, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      const [processes, ended] = [join(folder(), 'processes'), join(folder(), 'ended')];
      program('WindowsPowerShell\\v1.0\\powershell.exe', `${finds}\ncat ${processes}`);
      program('taskkill.exe', `echo "$@" > ${ended}`);
      cleanups.push(() => void vi.unstubAllEnvs(), () => Object.defineProperty(process, 'platform', { value: platform }));
      const { platform } = process;
      vi.stubEnv('SystemRoot', windows);
      const opened = await openCodeFeed({ pluginHome: folder(), tokenWithinMs: 200 });
      cleanups.push(() => opened.close());
      const host = new FakePluginHost('acp', '2.1.4');
      Object.defineProperty(process, 'platform', { value: 'win32' });
      await host.load(opened.plugin);
      cleanups.push(() => host.unload());
      const started = Date.now();
      writeFileSync(processes, `4711 ${started}\n`);
      host.emit('shell.created', shell('sh_1', { file: join(windows, 'out'), pid: undefined, time: { started } }));
      writeFileSync(join(windows, 'out'), 'ready\n');
      await vi.waitFor(async () => expect(await opened.feed.output('sh_1')).toBe('ready\n'));

      expect(await opened.feed.stop('sh_1')).toBe(true);
      await vi.waitFor(() => expect(readFileSync(ended, 'utf8')).toBe('/PID 4711 /T /F\n'));
    };

    it('finds and ends a command with the programs of Windows itself, not with ones called so in a project', async () => {
      await stopped('');
    });

    it('waits for a computer that has just started, whose first PowerShell takes long', async () => {
      await stopped('sleep 7');
    }, 20_000);
  });

  it('ends nothing here for a command that runs on another computer', async () => {
    const { feed, host, heard } = await plugged();
    const here = program(join(folder(), 'here'));
    host.emit('shell.created', shell('sh_1', { file: 'gpu:/home/me/sh_1.out', pid: here.pid, time: { started: Date.now() } }));
    await vi.waitFor(() => expect(heard).toHaveLength(1));

    expect(await feed.stop('sh_1')).toBe(false);
    expect(gone(here.pid)).toBe(false);
  });

  describe('when OpenCode does not say which process a command is', () => {
    const older = () => plugged('acp', '2.1.4');
    /** `ps` tells a start to the second, so commands of one second are the hard ones to tell apart. */
    const startOfASecond = async () => {
      // A busy computer wakes late: only the first fifth of a second leaves time to start two.
      do await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000)));
      while (Date.now() % 1000 > 200);
    };
    /** Linux may tell a start up to two seconds early: what began before that is no command of now. */
    const pastDoubt = () => new Promise((resolve) => setTimeout(resolve, 2100));

    it('ends the command with everything it started, and nothing else OpenCode runs', async () => {
      const { feed, host } = await older();
      const other = program(join(folder(), 'other'));
      await pastDoubt();
      const { ended } = await host.command(() => unnamedCommand('ses_1'));
      const nested = await vi.waitFor(async () => {
        const pid = Number(await feed.output('sh_1'));
        expect(pid).toBeGreaterThan(0);
        return pid;
      }, 5000);

      expect(await feed.stop('sh_1')).toBe(true);
      await ended;
      await vi.waitFor(() => expect(gone(nested)).toBe(true), 5000);
      expect(gone(other.pid)).toBe(false);
    }, 40_000);

    it('tells commands started at once apart, also when they are the same', async () => {
      const { feed, host, heard } = await older();
      await startOfASecond();
      const [first, second, third] = await Promise.all(['sh_1', 'sh_2', 'sh_3'].map((id) => host.command(() => unnamedCommand('ses_1', id))));
      await vi.waitFor(() => expect(heard).toHaveLength(3));

      expect(await feed.stop('sh_2')).toBe(true);
      await second?.ended;
      expect([first, third].map((command) => gone(Number(command?.pid)))).toEqual([false, false]);
      host.emit('shell.exited', { id: 'sh_2', status: 'exited' });
      await vi.waitFor(() => expect(heard).toHaveLength(4));

      expect(await feed.stop('sh_1')).toBe(true);
      await first?.ended;
      expect(gone(Number(third?.pid))).toBe(false);
    }, 40_000);

    it('starts the next command when one never began', async () => {
      const { feed, host } = await older();
      await vi.waitFor(() => expect(feed.connected).toBe(true));
      await host.command(() => ({ info: {} }));

      const { ended } = await host.command(() => unnamedCommand('ses_1'));

      expect(await feed.stop('sh_1')).toBe(true);
      await ended;
    }, 40_000);

    it('ends neither of two when it cannot tell which is which', async () => {
      const { feed, host, heard } = await older();
      await startOfASecond();
      const pair = [unnamedCommand('ses_1', 'sh_1'), unnamedCommand('ses_1', 'sh_2')];
      // Within one millisecond the second would read as asked for once the first had begun.
      await new Promise((resolve) => setTimeout(resolve, 5));
      for (const { info } of pair) host.emit('shell.created', { info });
      await vi.waitFor(() => expect(heard).toHaveLength(2));

      expect(await feed.stop('sh_2')).toBe(false);
      expect(pair.map(({ pid }) => gone(pid))).toEqual([false, false]);
    }, 40_000);

    it('ends nothing when OpenCode started something else at that moment', async () => {
      const { feed, host, heard } = await older();
      await startOfASecond();
      const [command, other] = [unnamedCommand('ses_1'), program(join(folder(), 'other'))];
      host.emit('shell.created', { info: command.info });
      await vi.waitFor(() => expect(heard).toHaveLength(1));

      expect(await feed.stop('sh_1')).toBe(false);
      expect([command.pid, other.pid].map(gone)).toEqual([false, false]);
    }, 40_000);

    it('ends a command that goes on when asked to, also when Stop came twice', async () => {
      const { feed, host, heard } = await older();
      const { ended } = await host.command(() => unnamedCommand('ses_1', 'sh_1', true));
      await vi.waitFor(async () => expect(await feed.output('sh_1')).toMatch(/\d/), 5000);
      expect(heard).toHaveLength(1);

      expect(await Promise.all([feed.stop('sh_1'), feed.stop('sh_1')])).toEqual([true, true]);
      await ended;
    }, 40_000);

    it('tells commands apart again once OpenCode stops saying which is which', async () => {
      const { feed, host, heard } = await plugged('acp', '2.4.3');
      await host.command(() => realCommand('ses_1', 'sh_1'));
      await host.command(() => unnamedCommand('ses_1', 'sh_2'));
      await vi.waitFor(() => expect(heard).toHaveLength(2));
      await startOfASecond();
      const [third, fourth] = await Promise.all(['sh_3', 'sh_4'].map((id) => host.command(() => unnamedCommand('ses_1', id))));
      await vi.waitFor(() => expect(heard).toHaveLength(4));

      expect(await feed.stop('sh_4')).toBe(true);
      await fourth?.ended;
      expect(gone(Number(third?.pid))).toBe(false);
    }, 40_000);

    it("ends a stopped subagent's background command while the one it waited for is still ending", async () => {
      const { feed, host, heard } = await older();
      await startOfASecond();
      const { ended } = await host.command(() => unnamedCommand('ses_child', 'sh_1'));
      await host.command(() => unnamedCommand('ses_child', 'sh_2', true));
      await vi.waitFor(() => expect(heard).toHaveLength(2));
      host.working.add('ses_child');
      host.onInterrupt = () => host.emit('shell.exited', { id: 'sh_2', status: 'killed' });

      expect(await feed.stop('ses_child')).toBe(true);
      await ended;
    }, 40_000);

    it("ends a stopped subagent's commands with it", async () => {
      const { feed, host, heard } = await older();
      const { ended } = await host.command(() => unnamedCommand('ses_child'));
      await vi.waitFor(() => expect(heard).toHaveLength(1));

      expect(await feed.stop('ses_child')).toBe(true);
      await ended;
    }, 40_000);
  });

  it.each([
    ['2.6.7', 'always says'],
    ['2.4.3', 'said'],
  ])('lets commands start at once in OpenCode %s, which %s which process each is', async (version) => {
    const { host, heard } = await plugged('acp', version);
    if (version === '2.4.3') {
      await host.command(() => realCommand('ses_1'));
      await vi.waitFor(() => expect(heard).toHaveLength(1));
    }

    const before = performance.now();
    await Promise.all(['a', 'b', 'c'].map(() => host.command(() => ({ info: {} }))));
    expect(performance.now() - before).toBeLessThan(400);
  });

  it('lets commands start at once when nobody listens any more', async () => {
    const { host, close } = await plugged('acp', '2.1.4');
    await vi.waitFor(() => expect(host.subscriptions).toBe(1));
    close();
    await new Promise((resolve) => setTimeout(resolve, 50));

    const before = performance.now();
    await Promise.all(['a', 'b', 'c'].map(() => host.command(() => ({ info: {} }))));
    expect(performance.now() - before).toBeLessThan(400);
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
    const { ended } = await host.command(() => realCommand('ses_child'));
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
