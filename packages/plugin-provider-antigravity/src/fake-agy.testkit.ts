/**
 * A stand-in for the `agy` program, the external boundary of this connection:
 * a real executable in a temporary home, shaped after agy 1.6.4. `agy acp`
 * saves every chat it opens as `conversations/<id>.db` and `brain/<id>/`, and
 * holds the file until it ends, asked to or because its input did. `agy
 * conversations clean` removes the file and leaves the folder. A command it
 * leaves running prints to a file, which the chat's transcript names.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';

export interface FakeAgyOptions {
  /** A chat opens with no models to choose from. */
  readonly noModels?: boolean;
  /** agy puts a file of its own in the folder of a chat it opens. */
  readonly savesFile?: boolean;
  /** How long `agy conversations clean` takes. */
  readonly cleanTakesMs?: number;
  /** agy answers "not found" for every chat it is asked to load, as when it may not read its own folder. */
  readonly loadsNothing?: boolean;
  /** Nobody is signed in, so no chat opens. */
  readonly needsSignIn?: boolean;
  /** The commands every message makes it start at once and leave running. It says how each ends, and a word of its own unless it was ended. */
  readonly starts?: ReadonlyArray<string>;
  /** The commands that end with an error. */
  readonly failing?: 'conversations' | 'logout';
}

export interface FakeAgy {
  /** The ids agy still has a chat of, and those it still has a folder of. */
  saved(): { readonly chats: string[]; readonly folders: string[] };
  /** Saves a chat of the person's own. */
  saveOwnChat(id: string): void;
  /** Deletes a saved chat, as the person can. */
  deleteChat(id: string): void;
  /** Whether `agy logout` ran. */
  signedOut(): boolean;
  remove(): void;
}

const program = (options: FakeAgyOptions) => `
const fs = require('node:fs');
const path = require('node:path');
const options = ${JSON.stringify(options)};
const data = path.join(process.env.HOME, '.gemini', 'antigravity-cli');
const chat = (id) => path.join(data, 'conversations', id + '.db');
const args = process.argv.slice(2);
const command = args.find((arg) => ['acp', 'conversations', 'logout'].includes(arg));
if (options.failing === command) process.exit(1);
if (command === 'logout') fs.writeFileSync(path.join(data, 'signed-out'), '');
if (command === 'conversations') {
  const [, action, yes, ...ids] = args;
  if (action !== 'clean' || yes !== '--yes' || ids.length === 0) process.exit(2);
  setTimeout(() => {
    for (const id of ids) {
      if (fs.existsSync(chat(id) + '-wal')) process.exit(1);
      fs.rmSync(chat(id));
    }
  }, options.cleanTakesMs ?? 0);
}
if (command === 'acp') {
  const models = { id: 'model', category: 'model', currentValue: 'gemini-pro', options: [{ value: 'gemini-pro' }, { value: 'gemini-flash' }] };
  const mode = { id: 'mode', category: 'mode', currentValue: 'default', options: [{ value: 'default' }, { value: 'plan' }] };
  const choices = options.noModels ? [] : [models, mode];
  let open;
  let ending;
  let steps = 0;
  const running = new Set();
  const update = (fields) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: open, update: fields } }) + '\\n');
  const says = (text) => {
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'step-' + ++steps, content: { type: 'text', text } });
    update({ sessionUpdate: 'usage_update', used: 9000, size: 1048576 });
  };
  const leaveRunning = (line) => {
    const step = ++steps;
    const work = path.join(data, 'brain', open, '.system_generated');
    for (const name of ['logs', 'tasks']) fs.mkdirSync(path.join(work, name), { recursive: true });
    const log = path.join(work, 'tasks', 'task-' + step + '.log');
    const call = { toolCallId: 'call_' + step, name: 'run_command', title: line, kind: 'execute', rawInput: { CommandLine: line, IsDaemon: true, WaitMsBeforeAsync: 500 } };
    update({ sessionUpdate: 'tool_call', ...call, status: 'in_progress' });
    const child = require('node:child_process').spawn('/bin/sh', ['-c', line], { detached: true, stdio: ['ignore', fs.openSync(log, 'w'), 'inherit'] });
    running.add(child);
    const content = 'Created At: now\\nTool is running as a background task with task id: ' + open + '/task-' + step + '\\nTask Description: ' + line + '\\nTask logs are available at: file://' + log + '\\nLog output:\\n';
    fs.appendFileSync(path.join(work, 'logs', 'transcript.jsonl'), JSON.stringify({ step_index: step, source: 'MODEL', type: 'GENERIC', status: 'RUNNING', created_at: new Date().toISOString(), content }) + '\\n');
    child.on('exit', (code) => {
      running.delete(child);
      if (ending) return;
      const how = code === null ? 'Command was terminated by signal or canceled.' : 'Duration: 1s\\nCommand exited with code ' + code + '.';
      const output = how + '\\n\\nCommand output:\\n' + fs.readFileSync(log, 'utf8');
      update({ sessionUpdate: 'tool_call_update', ...call, status: code === null ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: output } }], rawOutput: { output, exit_code: code ?? -1 } });
      if (code !== null) setTimeout(() => says('It ended.'), 50);
    });
  };
  const end = () => {
    ending ??= setTimeout(() => {
      for (const child of running) process.kill(-child.pid, 'SIGKILL');
      if (open) fs.rmSync(chat(open) + '-wal');
      process.exit(0);
    }, 50);
  };
  process.on('SIGTERM', end);
  require('node:readline').createInterface({ input: process.stdin }).on('close', end).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    const answer = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
    if (method === 'initialize') answer({ protocolVersion: 1, authMethods: [{ id: 'oauth-personal' }] });
    if (options.needsSignIn && (method === 'session/new' || method === 'session/load')) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: 'Authentication required' } }) + '\\n');
      return;
    }
    if (method === 'session/new') {
      open = require('node:crypto').randomUUID();
      fs.writeFileSync(chat(open), 'empty');
      fs.writeFileSync(chat(open) + '-wal', '');
      for (const name of ['scratch', '.user_uploaded']) fs.mkdirSync(path.join(data, 'brain', open, name), { recursive: true });
      if (options.savesFile) fs.writeFileSync(path.join(data, 'brain', open, 'scratch', 'note.txt'), 'kept');
      answer({ sessionId: open, configOptions: choices });
    }
    if (method === 'session/load') {
      if (options.loadsNothing || !fs.existsSync(chat(params.sessionId))) {
        const error = { code: -32002, message: 'Resource not found: ' + params.sessionId };
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error }) + '\\n');
        return;
      }
      open = params.sessionId;
      fs.writeFileSync(chat(open) + '-wal', '');
      answer({ configOptions: choices });
    }
    if (method === 'session/set_config_option') answer({ configOptions: choices });
    if (method === 'session/prompt') {
      for (const line of options.starts ?? []) leaveRunning(line);
      if (options.starts) says('STARTED');
      answer({ stopReason: 'end_turn' });
    }
  });
}
`;

export function installFakeAgy(options: FakeAgyOptions = {}): FakeAgy {
  const saved = { HOME: process.env.HOME, AGY_EXECUTABLE: process.env.AGY_EXECUTABLE };
  const home = mkdtempSync(join(tmpdir(), 'moxxy-fake-agy-'));
  const data = join(home, '.gemini', 'antigravity-cli');
  for (const name of ['conversations', 'brain']) mkdirSync(join(data, name), { recursive: true });
  const file = join(home, 'agy');
  writeFileSync(file, `#!${process.execPath}\n${program(options)}`);
  chmodSync(file, 0o755);
  process.env.HOME = home;
  process.env.AGY_EXECUTABLE = file;
  return {
    saved: () => ({
      chats: readdirSync(join(data, 'conversations')).filter((name) => name.endsWith('.db')).map((name) => name.slice(0, -3)),
      folders: readdirSync(join(data, 'brain')),
    }),
    saveOwnChat(id) {
      writeFileSync(join(data, 'conversations', `${id}.db`), 'messages');
      mkdirSync(join(data, 'brain', id, 'scratch'), { recursive: true });
    },
    deleteChat: (id) => unlinkSync(join(data, 'conversations', `${id}.db`)),
    signedOut: () => existsSync(join(data, 'signed-out')),
    remove() {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      removeDirSync(home);
    },
  };
}
