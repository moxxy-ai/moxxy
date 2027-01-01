/**
 * Moxxy's plugin for OpenCode 2 (opencode.ai/docs/build/plugins). OpenCode 2's
 * `opencode acp` runs a private server with no API to connect to, and says over
 * ACP only that a subagent or a command works on in the background. A plugin
 * inside that server hears all of it: this one tells Moxxy what they do and
 * how they end, reads what a command prints, and stops them.
 *
 * It is given to the OpenCode Moxxy starts through its inline config, so the
 * person's own OpenCode settings stay as they are.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { moxxyPath, writeFileAtomic } from '@moxxy/sdk/server';

/** An entry of OpenCode 2's `plugins`: the plugin's folder and what it is told. */
export interface OpenCodePlugin {
  readonly package: string;
  readonly options: { readonly port: number; readonly token: string; readonly outputLimit: number };
}

/**
 * The plugin as OpenCode runs it, a file of its own with nothing to install.
 * One JSON message a line goes each way: `{ token }` first, then `{ event }`
 * and `{ answer, value }` to Moxxy, `{ ask, stop }` and `{ ask, output }` back.
 * An event keeps the shape OpenCode gives it, less what tools read or answered.
 */
const PLUGIN = String.raw`import { execFile, spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { connect } from 'node:net';
import { isAbsolute } from 'node:path';

const WHOLE = new Set([
  'session.created',
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.tool.input.started',
  'session.tool.called',
  'session.text.ended',
]);
const FORCE_AFTER_MS = 3000;
/** On a Windows that has just started and is busy, the first PowerShell needs more than six seconds for the list of processes. */
const LOOK_FOR_MS = 14000;
const BEGIN_WITHIN_MS = 500;
const WINDOWS = process.platform === 'win32';
/** Programs of Windows by their whole path: for a bare name Windows takes a file called so in the folder of the project first. */
const SYSTEM32 = (process.env.SystemRoot || 'C:\\Windows') + '\\System32\\';
/** Windows tells a start by a clock that ticks every 16 ms, and the clock of Node can be as much behind it. */
const TICK_MS = WINDOWS ? 16 : 0;
/** A process started when the system says, or up to this much later: "ps" says the second, on Linux at times the one before. */
const START_WITHIN_MS = TICK_MS || (process.platform === 'darwin' ? 1000 : 2000);

/** The processes this OpenCode started itself, in order. Outside Windows only those at the head of a group of their own, as its commands are. */
const ownProcesses = () =>
  new Promise((resolve) => {
    // [wmisearcher] is part of PowerShell itself: for a module's cmdlet it first looks through every module on the disk, which can take longer than LOOK_FOR_MS.
    const [file, args] = WINDOWS
      ? [SYSTEM32 + 'WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '([wmisearcher]"SELECT ProcessId, CreationDate FROM Win32_Process WHERE ProcessId<>$PID AND ParentProcessId=' + process.pid + '").Get() | ForEach-Object { "$($_.ProcessId) $(([DateTimeOffset][Management.ManagementDateTimeConverter]::ToDateTime($_.CreationDate)).ToUnixTimeMilliseconds())" }']]
      : ['ps', ['-axo', 'pid=,ppid=,pgid=,lstart=']];
    execFile(file, args, { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: LOOK_FOR_MS, maxBuffer: Infinity, windowsHide: true }, (error, printed) => {
      if (error) return resolve([]);
      const own = [];
      for (const line of printed.split('\n')) {
        const [pid, ...rest] = line.trim().split(/\s+/);
        if (WINDOWS) own.push({ pid: Number(pid), started: Number(rest[0]) });
        else if (Number(rest[0]) === process.pid && rest[1] === pid) own.push({ pid: Number(pid), started: Date.parse(rest.slice(2).join(' ') + ' UTC') });
      }
      return resolve(own.sort((a, b) => a.started - b.started || a.pid - b.pid));
    });
  });

const versionOf = (text) => text.split('.').reduce((sum, part) => sum * 1000 + parseInt(part, 10), 0);

export default {
  id: 'moxxy',
  setup(ctx) {
    // Another OpenCode started from this one inherits its settings; only the one Moxxy talks to reports.
    if (ctx.app && ctx.app.name !== 'acp') return undefined;
    const { port, token, outputLimit } = ctx.options;
    const over = new AbortController();
    const shells = new Map();
    /** The session each subagent works for. */
    const parents = new Map();
    /** Stopped subagents. OpenCode would wake one with the result of what it waited for. */
    const stopped = new Set();
    /** OpenCode says which process a command is: always from 2.4.4 on, most times from 2.3.0 on. */
    let named = versionOf(ctx.app?.version ?? '0') >= versionOf('2.4.4');
    let last = Promise.resolve();
    let began = () => undefined;
    /** Where OpenCode does not, a command starts once the one before it began: their order then tells them apart. */
    const inTurn = () => {
      if (named || over.signal.aborted) return undefined;
      const before = last;
      last = before.then(
        () =>
          new Promise((resolve) => {
            began = () => setTimeout(resolve, 2 * TICK_MS);
            setTimeout(resolve, BEGIN_WITHIN_MS);
          }),
      );
      return before;
    };
    ctx.shell.hook('create.before', inTurn).catch(() => undefined);
    const socket = connect(port, '127.0.0.1');
    const send = (message) => socket.write(JSON.stringify(message) + '\n');

    const outputOf = async (file) => {
      const handle = await open(file, 'r');
      try {
        const { size } = await handle.stat();
        const length = Math.min(size, outputLimit);
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
        return { output: buffer.toString('utf8', 0, bytesRead), cut: size > length };
      } finally {
        await handle.close();
      }
    };

    const told = async (type, data) => {
      if (type === 'session.created') parents.set(data.sessionID, data.parentID);
      if (type === 'session.inbox.enqueued' && data.item.type === 'user') stopped.delete(data.sessionID);
      if (type === 'session.execution.started' && stopped.has(data.sessionID)) void interrupt(data.sessionID);
      if (WHOLE.has(type)) return data;
      if (type === 'session.tool.progress' || type === 'session.tool.success') {
        const { sessionID, shellID, status } = data.metadata ?? {};
        return { sessionID: data.sessionID, id: data.id, metadata: { sessionID, shellID, status } };
      }
      if (type === 'session.inbox.enqueued' && data.item.type === 'synthetic') return { sessionID: data.sessionID, metadata: data.item.payload.metadata };
      if (type === 'shell.created') {
        const { id, command, file, pid, metadata, time } = data.info;
        // A command on another computer keeps its file there ("gpu:/…"), and its number means nothing here.
        const here = isAbsolute(file);
        shells.set(id, { file, here, pid: here ? pid : undefined, sessionID: metadata.sessionID, asked: time?.started, told: Date.now() });
        named = Boolean(pid);
        began();
        return { id, command, sessionID: metadata.sessionID };
      }
      if (type === 'shell.exited') {
        const shell = shells.get(data.id);
        shells.delete(data.id);
        const printed = shell && (await outputOf(shell.file).catch(() => undefined));
        return { id: data.id, status: data.status, exit: data.exit, ...printed };
      }
      return undefined;
    };

    const listen = async () => {
      for await (const { type, data } of ctx.event.subscribe({ signal: over.signal })) {
        const properties = await told(type, data).catch(() => undefined);
        if (properties) send({ event: { type, properties } });
      }
    };

    // OpenCode starts a command at the head of a process group of its own.
    const end = (pid, signal) => {
      if (process.platform === 'win32') {
        spawn(SYSTEM32 + 'taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined);
        return true;
      }
      try {
        return process.kill(-pid, signal);
      } catch {
        return false;
      }
    };
    /**
     * Finds the processes of the commands OpenCode does not name: a command's is the one OpenCode started between
     * asking for it and telling of it. Of commands that began close to one another, the order says which is which;
     * a command stays without one when that leaves a doubt.
     */
    const findProcesses = async () => {
      const unnamed = () => [...shells.values()].filter(({ here, pid }) => here && !pid);
      if (!unnamed().length) return;
      const own = await ownProcesses();
      const known = new Set([...shells.values()].map(({ pid }) => pid));
      const left = unnamed().sort((a, b) => a.asked - b.asked);
      const fits = (run, command) => run.started <= command.told + TICK_MS && run.started + START_WITHIN_MS > command.asked;
      const atOnce = (one, other) => one !== other && one.asked < other.told + TICK_MS && other.asked < one.told + TICK_MS;
      const processOf = (shell) => {
        let commands = [shell];
        let runs = [];
        for (let before = 0; commands.length !== before; ) {
          before = commands.length;
          runs = own.filter((run) => !known.has(run.pid) && commands.some((command) => fits(run, command)));
          commands = left.filter((command) => runs.some((run) => fits(run, command)));
        }
        return runs.length !== commands.length || commands.some((other) => atOnce(shell, other)) ? undefined : runs[commands.indexOf(shell)]?.pid;
      };
      const found = left.map(processOf);
      left.forEach((shell, at) => {
        shell.pid = found[at];
      });
    };
    const endShell = (id) => {
      const { pid } = shells.get(id);
      if (!pid || !end(pid, 'SIGTERM')) return false;
      setTimeout(() => shells.has(id) && end(pid, 'SIGKILL'), FORCE_AFTER_MS);
      return true;
    };
    const interrupt = (id) => ctx.session.interrupt({ sessionID: id }).then(({ interrupted }) => interrupted, () => false);
    const endSession = async (id) => {
      stopped.add(id);
      const interrupted = await interrupt(id);
      await findProcesses();
      const ended = [interrupted, ...[...shells].filter(([, shell]) => shell.sessionID === id).map(([shell]) => endShell(shell))];
      for (const [child, parent] of parents) if (parent === id) ended.push(await endSession(child));
      return ended.includes(true);
    };
    const stop = async (id) => {
      // Before an interrupt: it ends the commands a subagent waits for, whose processes then go on a moment unnamed.
      await findProcesses();
      if (shells.has(id)) return endShell(id);
      const ended = await endSession(id);
      if (!ended) stopped.delete(id);
      return ended;
    };

    const answer = async (line) => {
      const asked = JSON.parse(line);
      const value = await (asked.stop ? stop(asked.stop) : shells.has(asked.output) ? outputOf(shells.get(asked.output).file) : Promise.resolve(null)).catch(() => null);
      send({ answer: asked.ask, value });
    };
    let partial = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      const lines = (partial + chunk).split('\n');
      partial = lines.pop();
      for (const line of lines) void answer(line);
    });
    // Moxxy is gone, or never was there: nobody to tell.
    socket.on('error', () => undefined);
    socket.on('close', () => over.abort());

    send({ token });
    listen().catch(() => undefined).finally(() => socket.end());
    return () => {
      over.abort();
      socket.destroy();
    };
  },
};
`;

/** Puts the plugin where OpenCode reads it, a folder for each version of it, and says which. */
export async function writeOpenCodePlugin(home: string = moxxyPath('cache', 'opencode-plugin')): Promise<string> {
  const folder = join(home, createHash('sha256').update(PLUGIN).digest('hex').slice(0, 12));
  const file = join(folder, 'index.js');
  if ((await readFile(file, 'utf8').catch(() => undefined)) !== PLUGIN) await writeFileAtomic(file, PLUGIN);
  return folder;
}

/** The inline config (`OPENCODE_CONFIG_CONTENT`) with Moxxy's plugin after the person's own. */
export function withOpenCodePlugin(inline: string | undefined, plugin: OpenCodePlugin): string {
  let config: { readonly plugins?: unknown } = {};
  try {
    const parsed: unknown = inline ? JSON.parse(inline) : {};
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) config = parsed;
  } catch {
    // OpenCode skips inline config it cannot read; so does Moxxy.
  }
  return JSON.stringify({ ...config, plugins: [...(Array.isArray(config.plugins) ? (config.plugins as unknown[]) : []), plugin] });
}
