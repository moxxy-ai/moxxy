import { execFile } from 'node:child_process';
import { readFile, readlink, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { readOutputEnd } from '@moxxy/agent-connection-kit';
import { windowsPowerShell, windowsTaskkill } from '@moxxy/sdk/server';
import type { CommandAccess, LeftCommand } from '@moxxy/plugin-provider-acp';

/** A process agy started itself. */
export interface CommandProcess {
  readonly pid: number;
  /** When it began, in ms. */
  readonly startedAt: number;
  /** What it runs. */
  readonly args: string;
}

const WINDOWS = process.platform === 'win32';
/** `ps` tells a start by the second, on Linux at times by the one before. */
const CLOCK_MS = 2_000;
const LOOK_FOR_MS = 6_000;
/** How long a command has to end when asked to. */
const FORCE_AFTER_MS = 2_000;
const SESSION = /^[\w-]+$/;

/**
 * The commands an `agy acp` left running. ACP neither shows what they print nor
 * stops one of them. agy runs each as a process of its own, at the head of a
 * group, and prints it to a file that the transcript of the chat names
 * (antigravity.google/docs/hooks, `transcriptPath`). `brain`: where agy keeps
 * the folder of each chat.
 */
export function commandAccess(agyPid: number | undefined, brain: string): CommandAccess {
  /** Found once, a file stays the command's. */
  const logs = new WeakMap<LeftCommand, string>();
  const logOf = async (command: LeftCommand, all: ReadonlyArray<LeftCommand>): Promise<string | undefined> => {
    const known = logs.get(command);
    if (known !== undefined || !SESSION.test(command.session)) return known;
    const folder = join(brain, command.session, '.system_generated');
    const name = findLog(await readFile(join(folder, 'logs', 'transcript.jsonl'), 'utf8'), command, all);
    if (name === undefined) return undefined;
    const log = join(folder, 'tasks', name);
    logs.set(command, log);
    return log;
  };
  return {
    async output(command, all) {
      try {
        const log = await logOf(command, all);
        return log === undefined ? null : await readOutputEnd(log);
      } catch {
        return null;
      }
    },
    async stop(command, all) {
      if (agyPid === undefined) return false;
      const others = all.filter((one) => one !== command && !one.ended);
      const found = await findProcess(await startedBy(agyPid), command, others, folderOf);
      return found !== undefined && endCommand(found.pid);
    },
  };
}

/**
 * The name of the file the command prints to: that of its last start before
 * agy went on without it. The same line started more than once by then has a
 * file for each, in the same order.
 */
export function findLog(transcript: string, command: LeftCommand, all: ReadonlyArray<LeftCommand>): string | undefined {
  const twins = all.filter((one) => one.session === command.session && one.until === command.until && one.command === command.command);
  return transcript.split('\n').flatMap((line) => startOf(line, command) ?? []).at(twins.indexOf(command) - twins.length);
}

function startOf(line: string, { command, until }: LeftCommand): string | undefined {
  if (!line.includes('"RUNNING"')) return undefined;
  let step: { status?: unknown; created_at?: unknown; content?: unknown };
  try {
    step = JSON.parse(line) as typeof step;
  } catch {
    return undefined;
  }
  if (step.status !== 'RUNNING' || typeof step.content !== 'string' || !(Date.parse(String(step.created_at)) <= until)) return undefined;
  const told = /^Tool is running as a background task with task id: [^/\s]+\/(task-\d+)\nTask Description: ([\s\S]*?)\nTask logs are available at: /m.exec(step.content);
  return told?.[2]?.trim() === command.trim() ? `${told[1]}.log` : undefined;
}

/**
 * The process of a command among those agy started: one that began when the
 * command did and runs the same. Where another command (`others`) can be
 * the one it runs just as well, the folder it works in decides (`folderOf`).
 * Nobody when it is still not certain.
 */
export async function findProcess(
  processes: ReadonlyArray<CommandProcess>,
  command: LeftCommand,
  others: ReadonlyArray<LeftCommand>,
  folderOf: (pid: number) => Promise<string | undefined>,
): Promise<CommandProcess | undefined> {
  const wanted = lineOf(command);
  const beside = others.map(lineOf);
  const fits = processes.flatMap((process) => {
    if (process.startedAt < command.since - CLOCK_MS || process.startedAt > command.until + CLOCK_MS) return [];
    const runs = wordsOf(process.args);
    const shared = sharedWords(runs, wanted);
    const rivals = beside.filter((other) => sharedWords(runs, other) >= shared);
    return shared > 0 && rivals.every((other) => sharedWords(runs, other) === shared) ? [{ process, rivals }] : [];
  });
  const certain = fits.filter(({ rivals }) => rivals.length === 0);
  if (certain.length === 1) return certain[0]?.process;
  const folder = await realFolder(wanted.folder);
  const there: CommandProcess[] = [];
  for (const { process, rivals } of fits) {
    if ((await folderOf(process.pid)) !== folder) continue;
    if ((await Promise.all(rivals.map((other) => realFolder(other.folder)))).includes(folder)) continue;
    there.push(process);
  }
  return there.length === 1 ? there[0] : undefined;
}

/** What makes a shell run the text after it: the whole of it is in sight. */
const RUNS_TEXT = /^(?:-\w*c|-command|\/c)$/i;

/** What a shell puts something else in place of. */
const EXPANDED = /[$`~*]/;

/** What stands before the program of a command and is not in sight once it runs. */
const SETUP = /^(?:exec|nohup|env|[A-Za-z_]\w*=[^]*)$/;

interface CommandLine {
  /** All of it. */
  readonly whole: ReadonlyArray<string>;
  /** Its last command, which the shell gives way to. */
  readonly last: ReadonlyArray<string>;
  /** Where that runs. */
  readonly folder: string;
}

function lineOf({ command, folder }: LeftCommand): CommandLine {
  const commands = commandsOf(command);
  const last = commands.pop() ?? [];
  const program = last.findIndex((word) => !SETUP.test(word));
  let where = folder;
  for (const [name, to = ''] of commands) {
    if (name !== 'cd') continue;
    const there = to.replace(/^~(?=$|\/)/, homedir());
    where = isAbsolute(there) ? there : `${where}/${there}`;
  }
  return { whole: wordsOf(command), last: wordsOf(last.slice(Math.max(program, 0)).join(' ')), folder: resolve(where) };
}

/** The commands of a line, each as its words, the way a shell reads them; what goes to a file or comes from one is left out. */
function commandsOf(line: string): string[][] {
  const commands: string[][] = [];
  let command: string[] = [];
  let word: string | undefined;
  let quote: string | undefined;
  let file = false;
  const endWord = () => {
    if (word === undefined) return;
    if (!file) command.push(word);
    file = false;
    word = undefined;
  };
  for (let i = 0; i < line.length; i += 1) {
    const letter = line[i] ?? '';
    if (letter === '\\' && quote !== "'") word = (word ?? '') + (line[(i += 1)] ?? '');
    else if (letter === quote) quote = undefined;
    else if (quote === undefined && (letter === '"' || letter === "'")) [quote, word] = [letter, word ?? ''];
    else if (quote !== undefined || !/[\s;&|<>]/.test(letter)) word = (word ?? '') + letter;
    else if (letter === '<' || letter === '>') {
      // `2>`: the number is no word of the command.
      if (word !== undefined && /^\d+$/.test(word)) word = undefined;
      endWord();
      file = true;
      while (/[<>&]/.test(line[i + 1] ?? '')) i += 1;
    } else {
      endWord();
      if (letter === '\n' || (/[;&|]/.test(letter) && line[i + 1] !== '>')) {
        file = false;
        if (command.length > 0) commands.push(command);
        command = [];
      }
    }
  }
  endWord();
  return command.length > 0 ? [...commands, command] : commands;
}

/** The words of a command line without its quotes, which the shell takes away, and without what `ps` writes in its own way: line breaks, and letters beyond ASCII. */
const wordsOf = (line: string): string[] => line.replace(/\\[0-7]{3}|[^\x21-\x7e]|\?/g, ' ').replace(/["'\\]/g, '').split(/ +/).filter(Boolean);

/**
 * How many words at the end of what a process runs are those of a command
 * line: of all of it, or of its last command once the shell gave way to that.
 * Some programs show under another name (`npx vite` as `npm exec vite`).
 */
function sharedWords(runs: ReadonlyArray<string>, { whole, last }: CommandLine): number {
  if (endsWith(runs, whole)) return whole.length;
  if (runs.slice(0, runs.length - last.length).some((word) => RUNS_TEXT.test(word))) return 0;
  if (endsWith(runs, last)) return last.length;
  return endsWith(runs, last.slice(1)) ? last.length - 1 : 0;
}

function endsWith(runs: ReadonlyArray<string>, words: ReadonlyArray<string>): boolean {
  const start = runs.length - words.length;
  return start >= 0 && words.length > 0 && words.every((word, i) => (i === 0 ? basename(word) === basename(runs[start] ?? '') : word === runs[start + i] || EXPANDED.test(word)));
}

const realFolder = (folder: string): Promise<string> => realpath(folder).catch(() => folder);

/** The folder a process works in. Windows does not tell; there a process shows its whole line. */
async function folderOf(pid: number): Promise<string | undefined> {
  if (WINDOWS) return undefined;
  if (process.platform === 'linux') return readlink(`/proc/${pid}/cwd`).catch(() => undefined);
  return /^n(.*)$/m.exec(await printedBy('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { LC_ALL: 'en_US.UTF-8' }))?.[1];
}

/** The processes this agy started itself. */
async function startedBy(parent: number): Promise<CommandProcess[]> {
  const { program, args } = listOfProcesses(parent, WINDOWS);
  const printed = await printedBy(program, args, { LC_ALL: 'C', TZ: 'UTC' });
  return WINDOWS ? windowsProcesses(printed) : unixProcesses(printed, parent);
}

/** What asks the system for them; elsewhere than on Windows it lists every process, and `unixProcesses` picks. */
export function listOfProcesses(parent: number, windows: boolean): { readonly program: string; readonly args: ReadonlyArray<string> } {
  if (!windows) return { program: 'ps', args: ['-axww', '-o', 'pid=,ppid=,pgid=,lstart=,args='] };
  // [wmisearcher] is part of PowerShell itself; a module's cmdlet first looks through every module on the disk.
  const look = `([wmisearcher]"SELECT ProcessId, CreationDate, CommandLine FROM Win32_Process WHERE ParentProcessId=${parent}").Get() | ForEach-Object { "$($_.ProcessId) $(([DateTimeOffset][Management.ManagementDateTimeConverter]::ToDateTime($_.CreationDate)).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s+', ' ')" }`;
  return { program: windowsPowerShell(), args: ['-NoProfile', '-NonInteractive', '-Command', look] };
}

/** What a program of the system printed; nothing when it failed or did not start. */
function printedBy(program: string, args: ReadonlyArray<string>, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise<string>((resolve) => {
    execFile(program, args, { env: { ...process.env, ...env }, timeout: LOOK_FOR_MS, maxBuffer: Infinity, windowsHide: true }, (error, printed) => resolve(error ? '' : printed));
  }).catch(() => '');
}

/** Only those at the head of a group of their own, as agy's commands are. */
function unixProcesses(printed: string, parent: number): CommandProcess[] {
  return printed.split('\n').flatMap((line) => {
    const [, pid, ppid, pgid, started, args] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s(.*)$/.exec(line) ?? [];
    return Number(ppid) === parent && pid === pgid ? [{ pid: Number(pid), startedAt: Date.parse(`${started} UTC`), args: args ?? '' }] : [];
  });
}

export function windowsProcesses(printed: string): CommandProcess[] {
  return printed.split('\n').flatMap((line) => {
    const [, pid, started, args] = /^(\d+) (\d+) ?(.*)$/.exec(line.trimEnd()) ?? [];
    return pid === undefined ? [] : [{ pid: Number(pid), startedAt: Number(started), args: args ?? '' }];
  });
}

/** Ends a command and what it started, by force when it does not listen. False when it is gone, or does not end. */
async function endCommand(pid: number): Promise<boolean> {
  if (WINDOWS) {
    const { program, args } = endingOnWindows(pid);
    return new Promise((resolve) => execFile(program, args, { windowsHide: true }, (error) => resolve(error === null)));
  }
  if (!signalGroup(pid, 'SIGTERM')) return false;
  setTimeout(() => signalGroup(pid, 'SIGKILL'), FORCE_AFTER_MS).unref();
  return true;
}

export function endingOnWindows(pid: number): { readonly program: string; readonly args: ReadonlyArray<string> } {
  return { program: windowsTaskkill(), args: ['/PID', String(pid), '/T', '/F'] };
}

function signalGroup(leader: number, signal: NodeJS.Signals): boolean {
  try {
    return process.kill(-leader, signal);
  } catch {
    return false;
  }
}
