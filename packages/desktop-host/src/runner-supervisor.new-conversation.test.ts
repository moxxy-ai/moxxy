import { mkdtempSync, realpathSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defaultSessionsDir, restoreSessionEvents } from '@moxxy/core';
import { removeDir } from '@moxxy/vitest-preset/fs';

import { DeskStore } from './desks';
import { RunnerSupervisor } from './runner-supervisor';

const originalHome = process.env.MOXXY_HOME;
let tmp: string;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'new-conversation-')));
  process.env.MOXXY_HOME = tmp;
});

afterEach(async () => {
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  await removeDir(tmp);
});

/** No process runs here: this is how the chat is listed until the new one is there. */
it('leaves the chat open, in its project and under its name, while a new conversation starts', async () => {
  const desks = new DeskStore();
  const { id: project } = await desks.create({ name: 'Site', cwd: tmp });
  const { session } = await desks.createSession(project, 'Launch plan');
  const prompt = { id: 'e1', seq: 0, ts: 1, sessionId: session.id, turnId: 't1', source: 'user', type: 'user_prompt', text: 'hello' };
  await appendFile(path.join(defaultSessionsDir(), `${session.id}.jsonl`), `${JSON.stringify(prompt)}\n`);

  await new RunnerSupervisor(path.join(tmp, 'serve.sock'), session.id).resetSession();

  expect(await restoreSessionEvents(session.id)).toEqual([]);
  const { sessions, activeSessionId } = await desks.listSessions(project);
  expect(activeSessionId).toBe(session.id);
  expect(sessions.find((s) => s.id === session.id)?.name).toBe('Launch plan');
});
