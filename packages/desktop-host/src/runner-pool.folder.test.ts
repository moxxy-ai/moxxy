/** The folder a chat works in: the pool, supervisors and chat processes are real. */
import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatProcesses, chatIds } from './chat-process.test-support';
import { RunnerPool } from './runner-pool';

const [chat] = chatIds('chat');
let chats: ChatProcesses;
let pool: RunnerPool;

async function openIn(folder: string): Promise<void> {
  await pool.getOrCreate(chat, folder);
  await vi.waitFor(() => expect(pool.get(chat)?.snapshot().phase.phase).toBe('connected'), { timeout: 15_000 });
}

beforeEach(() => {
  chats = new ChatProcesses();
  pool = new RunnerPool({ spareDelayMs: 60_000 });
});

afterEach(async () => {
  await pool.stopAll();
  await chats.dispose();
});

it('a chat keeps its process, and what runs in it, when its folder is given by another name', async () => {
  const folder = path.join(chats.dir, 'project');
  const link = path.join(chats.dir, 'link');
  mkdirSync(folder);
  symlinkSync(folder, link, 'junction');

  await openIn(link);
  await openIn(folder);
  await openIn(link);

  expect(chats.history(chat)).toEqual(['started']);
});

it('a chat that moves to another folder starts there', async () => {
  const [first, second] = ['first', 'second'].map((name) => path.join(chats.dir, name)) as [string, string];
  mkdirSync(first);
  mkdirSync(second);

  await openIn(first);
  const before = chats.pids(chat).process;
  await openIn(second);

  await vi.waitFor(() => expect(chats.pids(chat).process).not.toBe(before), { timeout: 15_000 });
  expect(pool.get(chat)?.remote()?.getInfo().cwd).toBe(second);
});
