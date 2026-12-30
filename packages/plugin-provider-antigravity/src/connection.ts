import { once } from 'node:events';
import { rmdirSync } from 'node:fs';
import { mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnExecutableTarget } from '@moxxy/sdk/server';
import { ANTIGRAVITY_CLI, agentCliTargetAt, findAgentCli, JsonRpcError, JsonRpcLineClient, stopAgentProcess } from '@moxxy/agent-connection-kit';
import type { StartAcpAgent } from '@moxxy/plugin-provider-acp';
import { z } from 'zod/v3';
import { commandAccess } from './command-access.js';
import { googleEnvironment } from './login.js';

export function startCli(args: string[], cwd: string, env = googleEnvironment()) {
  const found = findAgentCli(ANTIGRAVITY_CLI);
  if (!found) throw new Error('Install Google Antigravity CLI (agy) to connect your Google account.');
  const child = spawnExecutableTarget(agentCliTargetAt(ANTIGRAVITY_CLI, found), args, {
    cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  const { stdin, stdout, stderr } = child;
  if (!stdin || !stdout || !stderr) {
    stopAgentProcess(child);
    throw new Error('Antigravity started without its stdio.');
  }
  stdin.on('error', () => undefined);
  const closed = once(child, 'close').then(([code]) => code === 0, () => false);
  return { pid: child.pid, readable: stdout, writable: stdin, stderr, closed, close: () => { stdin.end(); stopAgentProcess(child); } };
}

// The CLI can otherwise allow writes in the workspace without consulting Moxxy.
// Scope these settings to this invocation, including the refusal of extra credits.
export function agentArguments(): string[] {
  const settings = { useG1Credits: false, permissions: { ask: ['write_file(*)', 'command(*)'] } };
  return ['--settings', JSON.stringify(settings), 'acp'];
}

// agy may write below its temp root without a permission request, even with write_file(*) in ask.
export function agentEnvironment(scratch: string): NodeJS.ProcessEnv {
  return { ...googleEnvironment(), TMPDIR: scratch, TMP: scratch, TEMP: scratch };
}

export const startAgent: StartAcpAgent = async ({ cwd }) => {
  const scratch = await mkdtemp(join(tmpdir(), 'moxxy-agy-session-'));
  const cleanup = () => rm(scratch, { force: true, recursive: true, maxRetries: 3 }).catch(() => undefined);
  try {
    const child = startCli(agentArguments(), cwd, agentEnvironment(scratch));
    void child.closed.then(cleanup);
    return {
      ...child,
      commands: commandAccess(child.pid, chatFolders()),
      close() {
        child.close();
        // A runner can exit before the child's close event. Only remove an empty directory here.
        try {
          rmdirSync(scratch);
        } catch {
          // A busy or nonempty directory is cleaned up when the child exits.
        }
      },
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

// Even a model-list probe can make agent files in the working directory.
export async function outsideWorkspace<T>(run: (cwd: string) => Promise<T>): Promise<T> {
  const cwd = await mkdtemp(join(tmpdir(), 'moxxy-agy-'));
  try {
    return await run(cwd);
  } finally {
    await rm(cwd, { force: true, recursive: true, maxRetries: 3 });
  }
}

/** Runs an agy command to its end. False when it failed or took longer than 15 seconds. */
export function runCli(args: string[]): Promise<boolean> {
  return outsideWorkspace(async (cwd) => {
    const child = startCli(args, cwd);
    child.writable.end();
    child.readable.resume();
    child.stderr.resume();
    const timer = setTimeout(child.close, 15000);
    try {
      return await child.closed;
    } finally {
      clearTimeout(timer);
    }
  });
}

/** Where agy keeps everything of its own. */
const agyFolder = () => join(homedir(), '.gemini', 'antigravity-cli');

/** Where agy keeps a folder for each chat. */
const chatFolders = () => join(agyFolder(), 'brain');

/** Where agy saves its chats, one file each. */
export const chatsFolder = () => join(agyFolder(), 'conversations');

const chatId = z.string().uuid();
const removals = new Set<Promise<void>>();

// agy saves every chat it opens, also one opened only to read the models. Nobody waits for the removal,
// which starts once agy has ended: Windows does not delete an open file.
function removeSavedChat(sessionId: unknown, agentEnded: Promise<boolean>): void {
  const id = chatId.safeParse(sessionId);
  if (!id.success) return;
  const removal = agentEnded
    .then(async () => {
      if (await runCli(['conversations', 'clean', '--yes', id.data])) await removeEmptyChatFolder(id.data);
    })
    .catch(() => undefined)
    .finally(() => removals.delete(removal));
  removals.add(removal);
}

// `agy conversations clean` leaves this folder behind. rmdir refuses a folder that holds a file.
async function removeEmptyChatFolder(id: string): Promise<void> {
  const folder = join(chatFolders(), id);
  for (const name of await readdir(folder)) await rmdir(join(folder, name));
  await rmdir(folder);
}

/** Resolves once the chats of finished account checks are removed. */
export async function savedChatsRemoved(): Promise<void> {
  await Promise.all(removals);
}

const choice = z.object({ value: z.string().min(1) });
const modelOption = z.object({
  id: z.string(), category: z.string().optional(), currentValue: z.string().min(1),
  options: z.array(z.union([choice, z.object({ options: z.array(choice) })])),
});

export function modelChoices(session: { configOptions?: unknown[] }) {
  for (const raw of session.configOptions ?? []) {
    const option = modelOption.safeParse(raw);
    if (!option.success) continue;
    const { id, category, currentValue, options } = option.data;
    if (category !== 'model' && id !== 'model') continue;
    const ids = options.flatMap((item) => 'value' in item ? [item.value] : item.options.map((o) => o.value));
    if (ids.includes(currentValue)) return { defaultModel: currentValue, models: [...new Set([currentValue, ...ids])] };
  }
  throw new Error('Antigravity returned no usable models for this Google account.');
}

export class SignInRequired extends Error {
  constructor() { super('Sign in with Google in Moxxy or run agy acp --login.'); }
}

export function discover() {
  return outsideWorkspace(async (cwd) => {
    const connection = startCli(agentArguments(), cwd);
    connection.stderr.resume();
    const client = new JsonRpcLineClient({ ...connection, jsonrpc: true });
    const signal = AbortSignal.timeout(15000);
    let sessionId: unknown;
    try {
      const init = await client.request<{ protocolVersion: number; authMethods?: { id: string }[] }>(
        'initialize', { protocolVersion: 1, clientCapabilities: {} }, signal);
      if (init.protocolVersion !== 1 || !init.authMethods?.some(({ id }) => id === 'oauth-personal')) {
        throw new Error('Update Antigravity CLI to use Google sign-in over ACP.');
      }
      const session = await client.request<{ sessionId?: string; configOptions?: unknown[] }>('session/new', { cwd, mcpServers: [] }, signal);
      ({ sessionId } = session);
      if (!sessionId) throw new Error('Antigravity started no session.');
      return modelChoices(session);
    } catch (error) {
      if (error instanceof JsonRpcError && error.code === -32000) throw new SignInRequired();
      if (signal.aborted) throw new Error('Antigravity took too long to check the Google account.', { cause: error });
      throw error;
    } finally {
      connection.close();
      removeSavedChat(sessionId, connection.closed);
    }
  });
}
